"""Storage-layer tests for local folders (local_folders table + folder helpers).

Run with: python -m unittest discover -s tests -v
Every test uses a throwaway DATA directory; the real data/ folder is never opened.
"""
import sqlite3
import tempfile
import unittest
from pathlib import Path

from backend import storage

# Schema shipped before local_folders existed. Used to simulate an existing install.
LEGACY_SCHEMA = """
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS owner(id INTEGER PRIMARY KEY CHECK (id=1), name TEXT, salt BLOB, pw BLOB);
CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, expires INTEGER);
CREATE TABLE IF NOT EXISTS oauth(provider TEXT PRIMARY KEY, secret BLOB, expires INTEGER);
CREATE TABLE IF NOT EXISTS states(id TEXT PRIMARY KEY, provider TEXT, sid TEXT, expires INTEGER);
CREATE TABLE IF NOT EXISTS entries(
  id INTEGER PRIMARY KEY, uid TEXT NOT NULL UNIQUE, source TEXT NOT NULL,
  url TEXT NOT NULL, title TEXT NOT NULL, author TEXT DEFAULT '', folder TEXT DEFAULT '',
  tags TEXT DEFAULT '', note TEXT DEFAULT '', body TEXT DEFAULT '', cover TEXT DEFAULT '',
  star INTEGER DEFAULT 0, later INTEGER DEFAULT 0, trash INTEGER DEFAULT 0,
  created INTEGER NOT NULL, updated INTEGER NOT NULL, visited INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS feeds(id INTEGER PRIMARY KEY, kind TEXT, target TEXT, recursive INTEGER,
  last_run INTEGER DEFAULT 0, UNIQUE(kind,target,recursive));
"""


class FolderStorageCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.original = storage.DATA
        self.addCleanup(setattr, storage, "DATA", self.original)
        storage.DATA = Path(self.tmp.name) / "data"

    def add_entry(self, con, uid, source, folder, trash=0):
        con.execute(
            """INSERT INTO entries(uid,source,url,title,folder,trash,created,updated)
               VALUES(?,?,?,?,?,?,?,?)""",
            (uid, source, "https://example.com/" + uid, "标题", folder, trash, 1, 1),
        )

    def make_legacy_db(self):
        storage.DATA.mkdir(mode=0o700, parents=True)
        con = sqlite3.connect(storage.DATA / "shelf.sqlite")
        try:
            con.executescript(LEGACY_SCHEMA)
            with con:
                con.execute("INSERT INTO owner VALUES(1,'旧用户',x'00',x'01')")
                con.execute("INSERT INTO sessions VALUES('sid-1',9999999999)")
                con.execute(
                    """INSERT INTO entries(uid,source,url,title,folder,tags,note,body,cover,star,later,trash,created,updated,visited)
                       VALUES('bili:BV1','bili','https://www.bilibili.com/video/BV1/','旧视频',
                              '旧目录
旧目录二','技术,收藏','读到这里','旧正文','',1,0,0,100,200,300)"""
                )
                con.execute("INSERT INTO entries(uid,source,url,title,folder,trash,created,updated) "
                            "VALUES('baidu:1','baidu','https://pan.baidu.com/s/1','旧文件','/学习/资料',0,101,201)")
                con.execute("INSERT INTO feeds(id,kind,target,recursive,last_run) VALUES(1,'bili','https://space.bilibili.com/1',1,500)")
            return con
        finally:
            con.close()

    def snapshot(self, con):
        return {
            "owner": [tuple(r) for r in con.execute("SELECT * FROM owner ORDER BY id")],
            "sessions": [tuple(r) for r in con.execute("SELECT * FROM sessions ORDER BY id")],
            "entries": [tuple(r) for r in con.execute("SELECT * FROM entries ORDER BY id")],
            "feeds": [tuple(r) for r in con.execute("SELECT * FROM feeds ORDER BY id")],
        }


class MigrationTests(FolderStorageCase):
    def test_schema_matches_contract(self):
        storage.setup()
        con = sqlite3.connect(storage.DATA / "shelf.sqlite")
        con.row_factory = sqlite3.Row
        try:
            info = con.execute("PRAGMA table_info(local_folders)").fetchall()
            self.assertEqual(
                [(r["name"], r["type"], r["notnull"], r["pk"]) for r in info],
                [("source", "TEXT", 1, 1), ("name", "TEXT", 1, 2)],
            )
            # Composite primary key is enforced by a unique pk index, no extra index needed.
            indexes = con.execute("PRAGMA index_list(local_folders)").fetchall()
            self.assertEqual([r["origin"] for r in indexes], ["pk"])
            sql = con.execute(
                "SELECT sql FROM sqlite_master WHERE type='table' AND name='local_folders'"
            ).fetchone()["sql"]
            # SQLite strips IF NOT EXISTS when storing the schema, so verify the DDL body.
            self.assertRegex(sql, r"^CREATE TABLE local_folders\s*\(")
            self.assertIn("source TEXT NOT NULL", sql)
            self.assertIn("name TEXT NOT NULL", sql)
            self.assertIn("PRIMARY KEY(source,name)", sql)
        finally:
            con.close()

    def test_repeated_setup_and_migrate_is_idempotent(self):
        storage.setup()
        storage.add_folder("personal", "稍后读")
        storage.add_folder("bili", "教程")

        storage.setup()
        storage.setup()
        with storage.db() as con:
            before = con.execute("SELECT COUNT(*) FROM local_folders").fetchone()[0]
            # Calling the migration directly on the same connection must stay a no-op.
            con.execute("BEGIN")
            storage.migrate(con)
            storage.migrate(con)
            storage.migrate(con)
            after = con.execute("SELECT COUNT(*) FROM local_folders").fetchone()[0]
        self.assertEqual(before, 2)
        self.assertEqual(after, 2)

        storage.setup()
        self.assertEqual(
            [(f["source"], f["name"]) for f in storage.list_folders()],
            [("bili", "教程"), ("personal", "稍后读")],
        )

    def test_old_database_is_preserved_on_upgrade(self):
        self.make_legacy_db()
        con = sqlite3.connect(storage.DATA / "shelf.sqlite")
        con.row_factory = sqlite3.Row
        try:
            before = self.snapshot(con)
            self.assertIsNone(con.execute(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name='local_folders'"
            ).fetchone())
        finally:
            con.close()

        storage.setup()

        con = sqlite3.connect(storage.DATA / "shelf.sqlite")
        con.row_factory = sqlite3.Row
        try:
            after = self.snapshot(con)
            self.assertTrue(con.execute(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name='local_folders'"
            ).fetchone())
            self.assertEqual(con.execute("SELECT COUNT(*) FROM local_folders").fetchone()[0], 0)
            legacy_folders = [r["folder"] for r in con.execute("SELECT folder FROM entries ORDER BY id")]
        finally:
            con.close()
        # Every legacy row and column is byte-for-byte unchanged.
        self.assertEqual(before, after)
        self.assertEqual(legacy_folders, ["旧目录\n旧目录二", "/学习/资料"])
        self.assertEqual(after["owner"][0][1], "旧用户")
        self.assertEqual(after["feeds"][0][2], "https://space.bilibili.com/1")

        # Folders already stored on legacy entries stay selectable without a backfill.
        self.assertEqual(
            storage.list_folders(),
            [
                {"source": "baidu", "name": "/学习/资料"},
                {"source": "bili", "name": "旧目录"},
                {"source": "bili", "name": "旧目录二"},
            ],
        )

        # A second and third startup over the upgraded database changes nothing.
        storage.add_folder("bili", "后来新建")
        storage.setup()
        storage.setup()
        con = sqlite3.connect(storage.DATA / "shelf.sqlite")
        con.row_factory = sqlite3.Row
        try:
            self.assertEqual(self.snapshot(con), before)
        finally:
            con.close()
        self.assertEqual(len(storage.list_folders()), 4)

    def test_primary_key_and_not_null_are_enforced_by_sqlite(self):
        storage.setup()
        with storage.db() as con:
            con.execute("INSERT INTO local_folders(source,name) VALUES(?,?)", ("bili", "教程"))
        with self.assertRaises(sqlite3.IntegrityError):
            with storage.db() as con:
                con.execute("INSERT INTO local_folders(source,name) VALUES(?,?)", ("bili", "教程"))
        for row in ((None, "匿名"), ("bili", None)):
            with self.subTest(row=row):
                with self.assertRaises(sqlite3.IntegrityError):
                    with storage.db() as con:
                        con.execute("INSERT INTO local_folders(source,name) VALUES(?,?)", row)
        # Same folder name under two platforms is allowed by the composite key.
        storage.add_folder("baidu", "教程")
        with storage.db() as con:
            self.assertEqual(con.execute("SELECT COUNT(*) FROM local_folders").fetchone()[0], 2)

    def test_setup_does_not_touch_existing_entries_or_unique_constraints(self):
        storage.setup()
        with storage.db() as con:
            self.add_entry(con, "web:1", "web", "原目录\n新目录")
        with self.assertRaises(sqlite3.IntegrityError):
            with storage.db() as con:
                self.add_entry(con, "web:1", "web", "重复 uid")
        with storage.db() as con:
            row = con.execute("SELECT folder,tags,note,body FROM entries WHERE uid='web:1'").fetchone()
        self.assertEqual(tuple(row), ("原目录\n新目录", "", "", ""))


class FolderHelperTests(FolderStorageCase):
    def setUp(self):
        super().setUp()
        storage.setup()

    def test_add_folder_trims_and_is_idempotent(self):
        self.assertEqual(storage.add_folder(" personal ", "  人生收藏  "),
                         {"source": "personal", "name": "人生收藏"})
        self.assertEqual(storage.add_folder("personal", "人生收藏"),
                         {"source": "personal", "name": "人生收藏"})
        self.assertEqual(storage.add_folder("bili", "人生收藏"),
                         {"source": "bili", "name": "人生收藏"})
        with storage.db() as con:
            rows = [tuple(r) for r in con.execute(
                "SELECT source,name FROM local_folders ORDER BY source,name")]
        self.assertEqual(rows, [("bili", "人生收藏"), ("personal", "人生收藏")])

    def test_add_folder_rejects_invalid_values(self):
        bad = [
            ("", "读书"), ("   ", "读书"), ("Personal", "读书"), ("a b", "读书"),
            ("b" * 33, "读书"), (None, "读书"), (1, "读书"),
            ("bili", ""), ("bili", "   "), ("bili", "a\nb"), ("bili", "a\rb"),
            ("bili", "a\x00b"), ("bili", "a\tb"), ("bili", None), ("bili", 3),
            ("bili", "x" * (storage.FOLDER_NAME_MAX + 1)),
        ]
        for source, name in bad:
            with self.subTest(source=source, name=name):
                with self.assertRaises(ValueError):
                    storage.add_folder(source, name)
        with storage.db() as con:
            self.assertEqual(con.execute("SELECT COUNT(*) FROM local_folders").fetchone()[0], 0)

        # Limits are inclusive.
        self.assertEqual(storage.add_folder("b", "x" * storage.FOLDER_NAME_MAX)["name"],
                         "x" * storage.FOLDER_NAME_MAX)
        self.assertEqual(storage.add_folder("a" * 32, "边界")["source"], "a" * 32)

    def test_list_folders_merges_local_and_existing_entries_with_dedup(self):
        with storage.db() as con:
            self.add_entry(con, "bili:1", "bili", "教程\n精选\n\n  ")
            self.add_entry(con, "bili:2", "bili", "教程")
            self.add_entry(con, "bili:3", "bili", "  精选\n新目录\r\n旧目录  ")
            self.add_entry(con, "baidu:1", "baidu", "教程\n/学习/深度")
            self.add_entry(con, "personal:1", "personal", "稍后读")
            self.add_entry(con, "web:1", "web", "")
            self.add_entry(con, "bili:trash", "bili", "回收站目录", trash=1)
            self.add_entry(con, "baidu:trash", "baidu", "已删", trash=1)
        storage.add_folder("bili", "精选")      # already on an entry
        storage.add_folder("bili", "自己建的")
        storage.add_folder("personal", "稍后读")  # already on an entry
        storage.add_folder("wechat", "未读长文")
        with storage.db() as con:
            con.execute("INSERT INTO local_folders(source,name) VALUES('feishu',' 带空格 ')")  # raw legacy row

        names = lambda source: sorted(f["name"] for f in storage.list_folders(source))
        self.assertEqual(names("bili"), sorted(["教程", "精选", "新目录", "旧目录", "自己建的"]))
        self.assertEqual(names("baidu"), sorted(["教程", "/学习/深度"]))
        self.assertEqual(names("personal"), ["稍后读"])
        self.assertEqual(names("wechat"), ["未读长文"])
        self.assertEqual(names("feishu"), ["带空格"])
        self.assertEqual(names("web"), [])
        self.assertEqual(names("unknown"), [])

        # No duplicates at all: local_folders row + entry folder + repeated entry folders collapse.
        all_folders = storage.list_folders()
        keys = [(f["source"], f["name"]) for f in all_folders]
        self.assertEqual(len(keys), len(set(keys)))
        self.assertEqual(set(keys), {
            ("bili", "教程"), ("bili", "精选"), ("bili", "新目录"), ("bili", "旧目录"),
            ("bili", "自己建的"), ("baidu", "教程"), ("baidu", "/学习/深度"),
            ("personal", "稍后读"), ("wechat", "未读长文"), ("feishu", "带空格"),
        })
        # Sorted by source then name, exact contract shape.
        self.assertEqual(all_folders, sorted(all_folders, key=lambda f: (f["source"], f["name"])))
        for folder in all_folders:
            self.assertEqual(set(folder), {"source", "name"})
            self.assertIsInstance(folder["source"], str)
            self.assertIsInstance(folder["name"], str)
        # Trashed entries contribute nothing.
        self.assertNotIn(("bili", "回收站目录"), set(keys))
        self.assertNotIn(("baidu", "已删"), set(keys))

        # Trashed row becomes visible again once restored; local_folders is not modified by reads.
        with storage.db() as con:
            con.execute("UPDATE entries SET trash=0 WHERE uid='bili:trash'")
            local_before = con.execute("SELECT COUNT(*) FROM local_folders").fetchone()[0]
        self.assertIn("回收站目录", names("bili"))
        storage.list_folders()
        storage.list_folders("bili")
        with storage.db() as con:
            local_after = con.execute("SELECT COUNT(*) FROM local_folders").fetchone()[0]
        self.assertEqual(local_before, local_after)

    def test_same_name_different_sources_kept_separate(self):
        storage.add_folder("bili", "一起收藏")
        storage.add_folder("baidu", "一起收藏")
        storage.add_folder("feishu", "一起收藏")
        with storage.db() as con:
            self.add_entry(con, "wechat:1", "wechat", "一起收藏")
            self.add_entry(con, "personal:1", "personal", "一起收藏")
        pairs = [(f["source"], f["name"]) for f in storage.list_folders() if f["name"] == "一起收藏"]
        self.assertEqual(pairs, [
            ("baidu", "一起收藏"), ("bili", "一起收藏"), ("feishu", "一起收藏"),
            ("personal", "一起收藏"), ("wechat", "一起收藏"),
        ])
        self.assertEqual(storage.list_folders("baidu"), [{"source": "baidu", "name": "一起收藏"}])
        self.assertEqual(storage.list_folders("personal"), [{"source": "personal", "name": "一起收藏"}])

    def test_personal_source_selector_includes_created_and_existing(self):
        storage.add_folder("personal", "个人收藏")
        with storage.db() as con:
            self.add_entry(con, "personal:1", "personal", "个人收藏\n稍后读")
        self.assertEqual(
            storage.list_folders("personal"),
            [{"source": "personal", "name": "个人收藏"}, {"source": "personal", "name": "稍后读"}],
        )

    def test_empty_database_lists_nothing(self):
        self.assertEqual(storage.list_folders(), [])
        self.assertEqual(storage.list_folders("personal"), [])
        self.assertEqual(storage.list_folders("bili"), [])

    def test_list_folders_source_validation(self):
        for bad in ("", "  ", "Bili", "a b", None, 3):
            if bad is None:
                continue  # None means "all sources"
            with self.subTest(bad=bad):
                with self.assertRaises(ValueError):
                    storage.list_folders(bad)
        with self.assertRaises(ValueError):
            storage.folder_source(None)
        with self.assertRaises(ValueError):
            storage.folder_name(None)

    def test_data_lives_in_isolated_temp_dir(self):
        self.assertNotEqual(storage.DATA, self.original)
        self.assertTrue((storage.DATA / "shelf.sqlite").exists())
        self.assertTrue((storage.DATA / "vault.key").exists())
        storage.add_folder("personal", "隔离")
        with storage.db() as con:
            self.assertEqual(con.execute("SELECT COUNT(*) FROM local_folders").fetchone()[0], 1)


if __name__ == "__main__":
    unittest.main()
