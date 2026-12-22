"""Private single-user store. There are no bootstrap credentials in the code."""
import hashlib
import hmac
import os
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

@contextmanager
def db():
    con = sqlite3.connect(DATA / "shelf.sqlite", timeout=10)
    con.row_factory = sqlite3.Row
    try:
        with con:
            yield con
    finally:
        con.close()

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
