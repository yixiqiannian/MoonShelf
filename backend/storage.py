"""Private single-user store. There are no bootstrap credentials in the code."""
import hashlib
import hmac
import os
import re
import secrets
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path

from cryptography.fernet import Fernet
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[1]
load_dotenv(ROOT / '.env')
DATA = Path(os.getenv("MOONSHELF_DATA", ROOT / "data")).resolve()
PUBLIC = os.getenv("PUBLIC_URL", "http://127.0.0.1:" + os.getenv("FRONTEND_PORT", "6173")).rstrip("/")
DAYS = min(180, max(1, int(os.getenv("SESSION_DAYS", "60"))))

# Local folders the owner creates per platform (bili/baidu/feishu/wechat/web/personal).
# They are only names; items keep their folder list in entries.folder (newline separated).
FOLDER_SOURCE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,31}$")
FOLDER_NAME_MAX = 2048

# Applied on every startup. Every statement must stay idempotent so old databases
# are upgraded in place (CREATE TABLE IF NOT EXISTS never touches existing data).
MIGRATIONS = (
    """CREATE TABLE IF NOT EXISTS local_folders(
      source TEXT NOT NULL,
      name TEXT NOT NULL,
      PRIMARY KEY(source,name))""",
)

@contextmanager
def db():
    con = sqlite3.connect(DATA / "shelf.sqlite", timeout=10)
    con.row_factory = sqlite3.Row
    try:
        with con:
            yield con
    finally:
        con.close()

def migrate(con):
    """Apply schema migrations in order. Idempotent, so repeated init and old databases are safe."""
    for statement in MIGRATIONS:
        con.execute(statement)

def setup():
    DATA.mkdir(exist_ok=True, mode=0o700, parents=True)
    with db() as con:
        con.executescript("""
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
        """)
        migrate(con)
        if not (DATA / "vault.key").exists():
            if con.execute("SELECT 1 FROM oauth LIMIT 1").fetchone():
                raise RuntimeError("丢失 data/vault.key，请从备份恢复后启动")
            with os.fdopen(os.open(DATA/"vault.key", os.O_WRONLY|os.O_CREAT|os.O_EXCL, 0o600), "wb") as f:
                f.write(Fernet.generate_key())
    if os.name != "nt":
        (DATA / "shelf.sqlite").chmod(0o600)

def vault():
    return Fernet((DATA / "vault.key").read_bytes())

def now():
    return int(time.time())

def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()

def password(value, salt):
    return hashlib.scrypt(value.encode(), salt=salt, n=2**15, r=8, p=3, maxmem=96*1024*1024)

def folder_source(value):
    """Validate a source key used for local folders (bili/baidu/feishu/wechat/web/personal)."""
    if not isinstance(value, str):
        raise ValueError("目录来源必须是文本")
    source = value.strip()
    if not FOLDER_SOURCE.fullmatch(source):
        raise ValueError("目录来源格式不正确")
    return source

def folder_name(value):
    """Trim a folder name. Newlines and control characters are rejected because
    entries.folder stores several folders separated by newlines."""
    if not isinstance(value, str):
        raise ValueError("目录名称必须是文本")
    name = value.strip()
    if not name or len(name) > FOLDER_NAME_MAX:
        raise ValueError("目录名称长度应为 1 到 2048 字")
    if any(ord(ch) < 32 or ord(ch) == 127 for ch in name):
        raise ValueError("目录名称不能包含控制字符")
    return name

def add_folder(source, name):
    """Idempotently save one local folder for a platform. Returns {'source','name'}."""
    source, name = folder_source(source), folder_name(name)
    with db() as con:
        con.execute("INSERT OR IGNORE INTO local_folders(source,name) VALUES(?,?)", (source, name))
    return {"source": source, "name": name}

def list_folders(source=None):
    """Selectable folders as deduplicated [{source,name}], sorted by source then name.

    Combines owner-created local_folders with folders already present on active
    entries (entries.folder is newline separated), so folders from earlier
    imports remain selectable for their platform. The same name under different
    sources is kept as two entries.
    """
    if source is not None:
        source = folder_source(source)
    with db() as con:
        local = con.execute("SELECT source,name FROM local_folders").fetchall()
        existing = con.execute("SELECT source,folder FROM entries WHERE trash=0").fetchall()
    seen = set()
    result = []
    def remember(src, name):
        if not isinstance(src, str) or not isinstance(name, str):
            return
        name = name.strip()
        if not src or not name:
            return
        if source is not None and src != source:
            return
        key = (src, name)
        if key in seen:
            return
        seen.add(key)
        result.append({"source": src, "name": name})
    for row in local:
        remember(row["source"], row["name"])
    for row in existing:
        if not isinstance(row["folder"], str):
            continue
        for part in row["folder"].split("\n"):
            remember(row["source"], part)
    result.sort(key=lambda item: (item["source"], item["name"]))
    return result

def configure(name, value):
    name = name.strip()
    if not (1 <= len(name) <= 60 and 10 <= len(value) <= 256):
        raise ValueError("用户名 1 到 60 字，密码 10 到 256 位")
    salt = secrets.token_bytes(16)
    with db() as con:
        con.execute("INSERT OR REPLACE INTO owner VALUES(1,?,?,?)", (name, salt, password(value, salt)))
        con.execute("DELETE FROM sessions")
        con.execute("DELETE FROM states")

def authenticate(name, value, remember):
    with db() as con:
        owner = con.execute("SELECT * FROM owner").fetchone()
        if not owner:
            return None
        ok = hmac.compare_digest(password(value, owner["salt"]), owner["pw"])
        if not ok or name.strip() != owner["name"]:
            return None
        token = secrets.token_urlsafe(32)
        life = DAYS*86400 if remember else 12*3600
        con.execute("DELETE FROM sessions WHERE expires<=?", (now(),))
        con.execute("INSERT INTO sessions VALUES(?,?)", (digest(token), now()+life))
        return token, life

if __name__ == "__main__":
    from getpass import getpass
    import sys
    setup()
    with db() as conn:
        exists = conn.execute("SELECT name FROM owner").fetchone()
    if not exists or "--reset" in sys.argv:
        name = input("单人账号 [admin] ").strip() or "admin"
        first = getpass("登录密码（至少 10 位，不回显） ")
        if first != getpass("再次输入密码 "):
            raise SystemExit("输入不一致，未更改")
        configure(name, first)
        print("账号设置成功。原有登录会话已注销。")
    else:
        print("已配置单人账号。")
