"""API tests for personal bookmarks, local folders and folder-aware library flows.

Run with: python -m unittest discover -s tests -v
Every test uses a throwaway DATA directory; the real data/ folder is never opened.
"""
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from backend import main, storage

HEAD = {"X-MoonShelf": "1"}


class Bookmarks(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.original = storage.DATA
        storage.DATA = Path(cls.tmp.name)
        cls.client = TestClient(main.app, headers=HEAD)
        cls.client.__enter__()
        storage.configure("owner", "test-123456-phrase")

    @classmethod
    def tearDownClass(cls):
        cls.client.__exit__(None, None, None)
        storage.DATA = cls.original
        cls.tmp.cleanup()

    def setUp(self):
        self.c = self.client
        self.c.cookies.clear()
        with storage.db() as con:
            for table in ("entries", "feeds", "states", "oauth", "sessions", "local_folders"):
                con.execute("DELETE FROM " + table)
        login = self.c.post("/api/login", json={"username": "owner", "password": "test-123456-phrase", "remember": True})
        self.assertEqual(login.status_code, 200)

    def save(self, items, **extra):
        return self.c.post("/api/import", json={"items": items, **extra})

    def test_personal_bookmark_saves_arbitrary_http_links_without_fetch(self):
        url = "https://example.com/docs/read?article=42&lang=zh#section-2"
        # Saving a personal link must never touch the network (no httpx, no platform readers).
        with patch("backend.readers.scan", side_effect=AssertionError("save must not fetch")), \
                patch("backend.readers.article", side_effect=AssertionError("save must not fetch")), \
                patch("httpx.Client", side_effect=AssertionError("save must not fetch")):
            result = self.save([{"url": url, "source": "personal", "tags": "阅读", "note": "个人笔记"}], fetch=False)
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json()["added"], 1)
        entries = self.c.get("/api/entries").json()
        self.assertEqual(len(entries), 1)
        item = entries[0]
        self.assertEqual(item["source"], "personal")
        self.assertEqual(item["url"], url)            # query and fragment preserved
        self.assertEqual(item["title"], url)          # default title is the URL
        self.assertEqual(item["folder"], "")
        self.assertEqual(item["tags"], "阅读")
        detail = self.c.get(f"/api/entries/{item['id']}").json()
        self.assertEqual(detail["note"], "个人笔记")
        self.assertEqual(detail["body"], "")          # nothing fetched or invented
        self.assertEqual(detail["cover"], "")
        self.assertEqual(detail["folders"], [])       # no local folders chosen yet
        self.assertNotIn("fetch", detail)

        # Explicit title is kept; platform-looking hosts stay personal with the exact URL.
        bili = "https://www.bilibili.com/video/BV1xx411c7mD/?p=3&t=90"
        self.assertEqual(self.save([{"url": bili, "source": "personal", "title": "B 站个人收藏"}], fetch=False).json()["added"], 1)
        saved = [x for x in self.c.get("/api/entries").json() if x["source"] == "personal" and x["url"] == bili]
        self.assertEqual(len(saved), 1)
        self.assertEqual(saved[0]["title"], "B 站个人收藏")

        # Duplicate URL updates/skips instead of adding a second copy.
        again = self.save([{"url": url, "source": "personal", "note": "补充笔记"}], fetch=False).json()
        self.assertEqual(again["added"], 0)
        self.assertEqual(self.c.get("/api/entries").json().__len__(), 2)

        # Query differences remain distinct bookmarks.
        self.save([{"url": "https://example.com/page?id=1", "source": "personal"}])
        self.save([{"url": "https://example.com/page?id=2", "source": "personal"}])
        self.assertEqual(len(self.c.get("/api/entries").json()), 4)

        # Links saved without source keep the existing classification path.
        self.save([{"url": "https://example.org/plain?q=1", "title": "网页"}])
        web = [x for x in self.c.get("/api/entries").json() if x["url"] == "https://example.org/plain?q=1"]
        self.assertEqual(web[0]["source"], "web")

    def test_personal_bookmark_rejects_invalid_urls_and_schemes(self):
        bad = [
            "javascript:alert(1)",
            "data:text/html,hello",
            "file:///etc/passwd",
            "ftp://example.com/a",
            "example.com/no-scheme",
            "",
            "https://",
            "https://user:secret@example.com/x",
            "https://example.com\\evil",
            "https://example.com/a\x01b",
            "https://example.com:99999/x",
            "https://example.com/" + "a" * 5000,
        ]
        for url in bad:
            with self.subTest(url=url[:60]):
                result = self.save([{"url": url, "source": "personal"}], fetch=False)
                self.assertIn(result.status_code, (400, 422))
        self.assertEqual(self.c.get("/api/entries").json(), [])

        # A valid link in the same batch as an invalid one must not be partially saved.
        result = self.save([{"url": "https://example.com/ok", "source": "personal"},
                            {"url": "javascript:alert(1)", "source": "personal"}])
        self.assertEqual(result.status_code, 400)
        self.assertEqual(self.c.get("/api/entries").json(), [])

    def test_item_folders_merge_with_original_folders_and_dedup(self):
        # Personal item: `folders` is the local folder array; trims, drops blanks and dedups.
        result = self.save([{
            "url": "https://example.com/note?id=1", "source": "personal", "title": "笔记",
            "folders": [" 灵感收集 ", "灵感收集", "", "   "],
        }], fetch=False)
        self.assertEqual(result.json()["added"], 1)
        item = self.c.get("/api/entries").json()[0]
        self.assertEqual(item["folder"], "")
        self.assertEqual(item["folders"], ["灵感收集"])
        detail = self.c.get(f"/api/entries/{item['id']}").json()
        self.assertEqual(detail["folder"], "")
        self.assertEqual(detail["folders"], ["灵感收集"])

        # Platform import keeps the original folder in `folder` and the local picks in `folders`.
        video = "https://www.bilibili.com/video/BV1xx411c7mD/"
        self.assertEqual(self.save([{"url": video, "folder": "收藏夹A", "folders": ["学习", " 学习 ", "收藏夹B"]}]).json()["added"], 1)
        bili = [x for x in self.c.get("/api/entries").json() if x["source"] == "bili"][0]
        self.assertEqual(bili["folder"], "收藏夹A")
        self.assertEqual(bili["folders"], ["学习", "收藏夹B"])
        # Reimporting merges local folders (dedup) and keeps the original folder.
        self.assertEqual(self.save([{"url": video, "folders": ["学习", "新选目录"]}]).json()["updated"], 1)
        bili = [x for x in self.c.get("/api/entries").json() if x["source"] == "bili"][0]
        self.assertEqual(bili["folder"], "收藏夹A")
        self.assertEqual(bili["folders"], ["学习", "收藏夹B", "新选目录"])

        # Edit replaces the local folder selection (unchecking removes it) and keeps original folders.
        target = item["id"]
        self.assertEqual(self.c.patch(f"/api/entries/{target}", json={"folders": [" 编辑新增 ", "编辑新增"]}).status_code, 200)
        detail = self.c.get(f"/api/entries/{target}").json()
        self.assertEqual(detail["folder"], "")
        self.assertEqual(detail["folders"], ["编辑新增"])
        self.assertEqual(self.c.patch(f"/api/entries/{target}", json={"folders": []}).status_code, 200)
        self.assertEqual(self.c.get(f"/api/entries/{target}").json()["folders"], [])

        self.assertEqual(self.c.patch(f"/api/entries/{bili['id']}", json={"folder": "收藏夹A", "folders": ["新选目录"]}).status_code, 200)
        detail = self.c.get(f"/api/entries/{bili['id']}").json()
        self.assertEqual(detail["folder"], "收藏夹A")
        self.assertEqual(detail["folders"], ["新选目录"])
        # Editing the original folder text keeps the chosen local folders (legacy folder-only edit too).
        self.assertEqual(self.c.patch(f"/api/entries/{bili['id']}", json={"folder": "收藏夹A/子目录", "folders": ["新选目录"]}).status_code, 200)
        detail = self.c.get(f"/api/entries/{bili['id']}").json()
        self.assertEqual(detail["folder"], "收藏夹A/子目录")
        self.assertEqual(detail["folders"], ["新选目录"])
        self.assertEqual(self.c.patch(f"/api/entries/{bili['id']}", json={"folder": "只改原目录"}).status_code, 200)
        detail = self.c.get(f"/api/entries/{bili['id']}").json()
        self.assertEqual(detail["folder"], "只改原目录")
        self.assertEqual(detail["folders"], ["新选目录"])
        # Same name in folder and folders is stored once and counts as a local folder (dedup).
        self.assertEqual(self.save([{"url": "https://www.bilibili.com/video/BV1xx411c7mE/", "folder": "同名目录", "folders": ["同名目录"]}]).json()["added"], 1)
        same = [x for x in self.c.get("/api/entries").json() if "BV1xx411c7mE" in x["url"]][0]
        self.assertEqual(same["folder"], "")
        self.assertEqual(same["folders"], ["同名目录"])

        # Invalid local folder payloads are rejected and leave the stored entry untouched.
        before = self.c.get(f"/api/entries/{bili['id']}").json()
        invalid = [
            {"folders": "不是数组"},
            {"folders": [123]},
            {"folders": ["a\nb"]},
            {"folders": ["a\tb"]},
            {"folders": ["a\rb"]},
            {"folders": ["x" * 2049]},
            {"folders": ["目录%d" % n for n in range(101)]},
            {"folders": ["y" * 1500], "folder": "z" * 1500},
        ]
        for payload in invalid:
            with self.subTest(payload=str(payload)[:60]):
                response = self.c.patch(f"/api/entries/{bili['id']}", json=payload)
                self.assertIn(response.status_code, (400, 422))
        self.assertEqual(self.c.get(f"/api/entries/{bili['id']}").json()["folder"], before["folder"])
        self.assertEqual(self.c.get(f"/api/entries/{bili['id']}").json()["folders"], before["folders"])

        # Same validation applies on import; a bad item rejects the whole batch.
        count = len(self.c.get("/api/entries").json())
        for payload in invalid:
            with self.subTest(batch=str(payload)[:60]):
                response = self.save([{"url": "https://example.com/bad-folders", "source": "personal", **payload}])
                self.assertIn(response.status_code, (400, 422))
        self.assertEqual(len(self.c.get("/api/entries").json()), count)

    def test_folders_endpoint_requires_auth_validates_and_lists_existing(self):
        self.assertEqual(self.c.get("/api/folders").json(), {"folders": []})

        # Trims and is idempotent; returns the trimmed pair.
        created = self.c.post("/api/folders", json={"source": " personal ", "name": "  学习资料  "})
        self.assertEqual(created.status_code, 200)
        self.assertEqual(created.json(), {"source": "personal", "name": "学习资料"})
        repeated = self.c.post("/api/folders", json={"source": "personal", "name": "学习资料"})
        self.assertEqual(repeated.status_code, 200)
        self.assertEqual(repeated.json(), {"source": "personal", "name": "学习资料"})
        # Same folder name under another source is kept separately.
        self.assertEqual(self.c.post("/api/folders", json={"source": "bili", "name": "学习资料"}).json(),
                         {"source": "bili", "name": "学习资料"})

        # Existing folders from saved items (original + local) show up per source.
        self.save([{"url": "https://example.com/a", "source": "personal", "title": "A", "folder": "目录A"}], fetch=False)
        self.save([{"url": "https://www.bilibili.com/video/BV1xx411c7mD/", "folder": "收藏夹B", "folders": ["本地目录"]}])
        bili_item = [x for x in self.c.get("/api/entries").json() if x["source"] == "bili"][0]
        self.assertEqual(bili_item["folder"], "收藏夹B")
        self.assertEqual(bili_item["folders"], ["本地目录"])
        self.save([{"url": "https://example.com/gone", "source": "personal", "title": "G", "folder": "回收站目录"}], fetch=False)
        gone = [x for x in self.c.get("/api/entries").json() if x["url"] == "https://example.com/gone"][0]
        self.assertEqual(self.c.patch(f"/api/entries/{gone['id']}", json={"trash": True}).status_code, 200)

        self.assertEqual(self.c.get("/api/folders").json(), {"folders": [
            {"source": "bili", "name": "学习资料"},
            {"source": "bili", "name": "收藏夹B"},
            {"source": "bili", "name": "本地目录"},
            {"source": "personal", "name": "学习资料"},
            {"source": "personal", "name": "目录A"},
        ]})
        self.assertEqual(self.c.get("/api/folders", params={"source": "personal"}).json(), {"folders": [
            {"source": "personal", "name": "学习资料"},
            {"source": "personal", "name": "目录A"},
        ]})
        # Restoring the trashed entry makes its folder selectable again.
        self.c.patch(f"/api/entries/{gone['id']}", json={"trash": False})
        self.assertIn({"source": "personal", "name": "回收站目录"}, self.c.get("/api/folders").json()["folders"])

        # Invalid payloads are rejected without touching the table.
        bad = [
            {"source": "Personal", "name": "x"},
            {"source": "a b", "name": "x"},
            {"source": "", "name": "x"},
            {"source": "personal", "name": "   "},
            {"source": "personal", "name": "a\nb"},
            {"source": "personal", "name": "a\tb"},
            {"source": "b" * 33, "name": "x"},
            {"source": "personal", "name": "x" * 2049},
            {"source": "personal"},
            {"name": "缺少来源"},
            {"source": "personal", "name": 3},
        ]
        for payload in bad:
            with self.subTest(payload=str(payload)[:60]):
                response = self.c.post("/api/folders", json=payload)
                self.assertIn(response.status_code, (400, 422))
        self.assertEqual(self.c.get("/api/folders").json(), {"folders": [
            {"source": "bili", "name": "学习资料"},
            {"source": "bili", "name": "收藏夹B"},
            {"source": "bili", "name": "本地目录"},
            {"source": "personal", "name": "回收站目录"},
            {"source": "personal", "name": "学习资料"},
            {"source": "personal", "name": "目录A"},
        ]})

        # Auth is required for both reads and writes.
        self.c.cookies.clear()
        self.assertEqual(self.c.get("/api/folders").status_code, 401)
        self.assertEqual(self.c.post("/api/folders", json={"source": "personal", "name": "匿名"}).status_code, 401)

    def test_personal_export_reimport_edit_search_trash(self):
        url = "https://example.org/blog/post?id=123&ref=abc#top"
        self.assertEqual(self.save([{
            "url": url, "source": "personal", "title": "我的书签", "tags": "技术,阅读",
            "note": "稍后细读", "folders": ["稍后读", "收藏夹"],
        }], fetch=False).json()["added"], 1)
        entry = self.c.get("/api/entries").json()[0]
        target = entry["id"]
        self.assertEqual(entry["source"], "personal")
        self.assertEqual(entry["folder"], "")
        self.assertEqual(entry["folders"], ["稍后读", "收藏夹"])

        # Search matches title, url/query, note, tags, folder and host; blank returns nothing.
        for term in ("书签", "id=123", "ref=abc", "稍后细读", "技术", "稍后读", "example.org"):
            with self.subTest(term=term):
                self.assertEqual(self.c.get("/api/search", params={"q": term}).json(), [target])
        self.assertEqual(self.c.get("/api/search", params={"q": "   "}).json(), [])
        self.assertEqual(self.c.get("/api/search", params={"q": "不存在的词"}).json(), [])

        # Edit keeps URL/query intact and replaces the local folder selection.
        edited = self.c.patch(f"/api/entries/{target}", json={
            "title": "改过的标题", "folders": ["新目录", "稍后读"], "tags": "技术",
            "note": "新笔记", "body": "补充正文", "star": True, "later": True,
        })
        self.assertEqual(edited.status_code, 200)
        detail = self.c.get(f"/api/entries/{target}").json()
        self.assertEqual(detail["title"], "改过的标题")
        self.assertEqual(detail["url"], url)
        self.assertEqual(detail["folder"], "")
        self.assertEqual(detail["folders"], ["新目录", "稍后读"])
        self.assertEqual(detail["tags"], "技术")
        self.assertEqual(detail["note"], "新笔记")
        self.assertEqual(detail["body"], "补充正文")   # personal body is editable
        self.assertEqual(detail["star"], 1)
        self.assertEqual(detail["later"], 1)

        # Export includes the exact URL and folder split, without helper-only fields.
        exported = self.c.get("/api/export").json()
        self.assertEqual(len(exported), 1)
        row = exported[0]
        self.assertEqual(row["url"], url)
        self.assertEqual(row["source"], "personal")
        self.assertEqual(row["title"], "改过的标题")
        self.assertEqual(row["folder"], "")
        self.assertEqual(row["folders"], ["新目录", "稍后读"])
        self.assertEqual(row["tags"], "技术")
        self.assertEqual(row["note"], "新笔记")
        self.assertEqual(row["body"], "补充正文")
        self.assertNotIn("uid", row)
        self.assertNotIn("fetch", row)

        # Trash: cannot purge until trashed, hidden from export and search, then restored/purged.
        self.assertEqual(self.c.delete(f"/api/entries/{target}").status_code, 400)
        self.assertEqual(self.c.patch(f"/api/entries/{target}", json={"trash": True}).status_code, 200)
        self.assertEqual(self.c.get("/api/export").json(), [])
        self.assertEqual(self.c.get("/api/search", params={"q": "改过的标题"}).json(), [])
        self.assertEqual(self.c.get("/api/entries").json()[0]["trash"], 1)
        self.assertTrue(self.c.delete(f"/api/entries/{target}").json()["ok"])
        self.assertEqual(self.c.get("/api/entries").json(), [])

        # Reimport the exported row restores every field; a second import is a no-op.
        self.assertEqual(self.save([row], fetch=False).json()["added"], 1)
        again = self.c.get("/api/entries").json()[0]
        self.assertEqual(again["url"], url)
        self.assertEqual(again["source"], "personal")
        self.assertEqual(again["title"], "改过的标题")
        self.assertEqual(again["folder"], "")
        self.assertEqual(again["folders"], ["新目录", "稍后读"])
        self.assertEqual(again["tags"], "技术")
        self.assertEqual(again["note"], "新笔记")
        self.assertEqual(again["star"], 1)
        self.assertEqual(again["later"], 1)
        self.assertEqual(self.save([row], fetch=False).json()["skipped"], 1)
        self.assertEqual(len(self.c.get("/api/entries").json()), 1)
        self.assertEqual(self.c.get("/api/search", params={"q": "新笔记"}).json(), [again["id"]])

    def test_personal_roundtrip_keeps_source_and_query_for_platform_urls(self):
        url = "https://www.bilibili.com/video/BV1xx411c7mD/?p=3&t=90"
        self.assertEqual(self.save([{"url": url, "source": "personal"}], fetch=False).json()["added"], 1)
        row = self.c.get("/api/export").json()[0]
        self.assertEqual(row["source"], "personal")
        self.assertEqual(row["url"], url)
        self.assertEqual(row["title"], url)
        self.assertEqual(row["folder"], "")
        self.assertEqual(row["folders"], [])
        # Wipe and reimport through the same save flow: must not be reclassified as bili.
        self.c.patch(f"/api/entries/{row['id']}", json={"trash": True})
        self.c.delete(f"/api/entries/{row['id']}")
        self.assertEqual(self.save([row], fetch=False).json()["added"], 1)
        item = self.c.get("/api/entries").json()[0]
        self.assertEqual(item["source"], "personal")
        self.assertEqual(item["url"], url)
        self.assertEqual(item["folder"], "")
        self.assertEqual(item["folders"], [])


if __name__ == "__main__":
    unittest.main()
