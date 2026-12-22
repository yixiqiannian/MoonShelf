"""Normalize imported data. No untrusted network locations are fetched here."""
import re
from urllib.parse import parse_qs, urlsplit, urlencode, urlunsplit

from fastapi import HTTPException
from pydantic import BaseModel, Field
from .storage import db, now, digest

def fail(message, status=400):
    raise HTTPException(status, message)

def weburl(raw):
    raw = raw.strip()
    try:
        loc = urlsplit(raw)
        if (loc.scheme not in ("http", "https") or not loc.hostname or loc.username is not None
                or "\\" in raw or any(ord(ch)<32 for ch in raw) or len(raw)>4096):
            fail("只接受有效的 HTTP(S) 链接")
        _ = loc.port
        return loc
    except ValueError:
        fail("链接格式不正确")

def domain(host, base):
    return host == base or host.endswith("."+base)

def classify(host):
    if domain(host,"bilibili.com") or domain(host,"b23.tv"):
        return "bili"
    if host in ("pan.baidu.com","yun.baidu.com"):
        return "baidu"
    if domain(host,"feishu.cn") or domain(host,"larksuite.com"):
        return "feishu"
    if host == "mp.weixin.qq.com":
        return "wechat"
    return "web"

class Entry(BaseModel):
    title: str = Field("", max_length=500)
    url: str = Field("", max_length=4096)
    author: str = Field("", max_length=180)
    folder: str = Field("", max_length=2048)
    tags: str = Field("", max_length=512)
    note: str = Field("", max_length=20000)
    body: str = Field("", max_length=500000)
    cover: str = Field("", max_length=2048)
    source: str = ""
    star: bool = False
    later: bool = False
    file_id: str = Field("",max_length=100)
    path: str = Field("",max_length=2048)

    def normalized(self):
        item = self.model_dump(exclude={"file_id","path"})
        for k,v in item.items():
            if isinstance(v,str):
                item[k] = v.replace("\x00","").strip()
        url = item["url"]
        if not url and item["source"]=="feishu" and item["body"]:
            item["cover"]=""
            item["title"] = item["title"] or item["body"].splitlines()[0][:80]
            return "message:"+digest(item["body"]),item
        loc = weburl(url)
        host = loc.hostname
        source = classify(host)
        item["source"] = source
        identity = urlunsplit((loc.scheme,loc.netloc.lower(),loc.path,loc.query,loc.fragment))
        if source=="bili":
            bv = re.search(r"/video/(BV[0-9A-Za-z]{10})(?:/|$)",loc.path)
            if bv:
                identity = "bili:"+bv[1]
                part = parse_qs(loc.query).get("p",[""])[0]
                if part.isascii() and part.isdecimal() and len(part)<8 and int(part)>1:
                    identity += ":p"+part
                item["url"] = "https://www.bilibili.com/video/"+bv[1]+("/?p="+part if part.isdigit() and len(part)<8 else "/")
            item["body"] = ""
        if source=="baidu":
            item["body"] = ""
            if self.file_id and self.file_id.isdecimal():
                identity = "pan-id:"+self.file_id
            elif self.path:
                identity = "pan-path:"+self.path
        if source=="wechat" and loc.path.startswith("/s"):
            q = parse_qs(loc.query)
            if all(k in q for k in ("__biz","mid","idx")):
                identity = "wechat:"+urlencode({k:q[k][0] for k in ("__biz","mid","idx")})
            elif loc.path.startswith("/s/"):
                identity = "wechat:"+loc.path
        if source=="feishu" and re.match(r"^/(wiki|docx|docs|sheets|base)/[\w-]+/?$",loc.path):
            identity = "feishu:"+loc.path.rstrip("/")
        item["title"] = item["title"] or url[:500]
        if item["cover"]:
            cover=weburl(item["cover"])
            if cover.scheme!="https" or not any(domain(cover.hostname,base) for base in
                                                ("hdslb.com","qpic.cn","biliimg.com")):
                item["cover"]=""
        return identity,item

class Batch(BaseModel):
    items: list[Entry] = Field(min_length=1,max_length=5000)
    feed: dict | None = None

def merge(old, new, separator):
    return separator.join(dict.fromkeys(x.strip() for x in (old+separator+new).split(separator) if x.strip()))

def save(batch):
    counts = dict(added=0,updated=0,skipped=0,archived=0)
    with db() as con:
        con.execute("BEGIN IMMEDIATE")
        for entry in batch.items:
            key, item = entry.normalized()
            row = con.execute("SELECT * FROM entries WHERE uid=?", (key,)).fetchone()
            if row is None:
                con.execute("""INSERT INTO entries(uid,title,url,source,author,folder,tags,note,body,cover,star,later,created,updated)
                   VALUES(:uid,:title,:url,:source,:author,:folder,:tags,:note,:body,:cover,:star,:later,:time,:time)""",
                            dict(item,uid=key,time=now()))
                counts["added"] += 1
            elif row["trash"]:
                counts["archived"]+=1
            else:
                updated = dict(row)
                # Preserve user edits, multiple locations and the last successful snapshot.
                for f in ("body","cover","author","note"):
                    if item[f] and (f in ("body","cover") or not row[f]):
                        updated[f]=item[f]
                if row["title"] == row["url"][:500] or not row["title"]:
                    updated["title"]=item["title"]
                if item["source"]=="baidu" and entry.file_id:
                    updated["url"]=item["url"]
                    updated["folder"]=item["folder"]
                else:
                    updated["folder"]=merge(row["folder"],item["folder"],"\n")
                updated["tags"]=merge(row["tags"],item["tags"],",")
                if len(updated["tags"])>512 or len(updated["folder"])>2048:
                    fail("合并后标签或目录过长，请减少标签或分开整理")
                if updated==dict(row):
                    counts["skipped"]+=1
                else:
                    updated["updated"]=now()
                    con.execute("""UPDATE entries SET title=:title,url=:url,body=:body,cover=:cover,author=:author,
                                 folder=:folder,tags=:tags,note=:note,updated=:updated WHERE id=:id""",updated)
                    counts["updated"]+=1
        if batch.feed:
            kind, target = batch.feed.get('kind'),batch.feed.get('target')
            if kind not in ("feishu","baidu","bili") or not isinstance(target,str) or len(target)>4096:
                fail("无法保存数据源")
            con.execute("""INSERT INTO feeds(kind,target,recursive,last_run) VALUES(?,?,?,?)
                           ON CONFLICT(kind,target,recursive) DO UPDATE SET last_run=excluded.last_run""",
                        (kind,target,bool(batch.feed.get("recursive")),now()))
    return counts

def listing():
    with db() as con:
        return [dict(r) for r in con.execute("""SELECT id,url,source,title,author,cover,folder,tags,note,
            length(body) AS body_length,star,later,trash,created,updated,visited FROM entries ORDER BY id DESC""")]

def detail(i):
    with db() as con:
        row=con.execute("SELECT * FROM entries WHERE id=?",(i,)).fetchone()
        if row is None:
            fail("找不到这条收藏",404)
        return dict(row)

def change(i, payload):
    allowed = {"title","author","folder","tags","note","body","star","later","trash","visited"}
    if not payload or not set(payload)<=allowed:
        fail("编辑字段无效")
    old = detail(i)
    from pydantic import ValidationError
    try:
        obj = Entry.model_validate({**old,**payload})
    except ValidationError:
        fail("字段超长或内容无效")
    if not obj.title.strip():
        fail("标题不能为空")
    patch = {k:getattr(obj,k) for k in payload if k not in ("trash","visited")}
    if "trash" in payload:
        patch["trash"] = int(bool(payload["trash"]))
    if "visited" in payload:
        patch["visited"] = now()
    else:
        patch["updated"] = now()
    if old["source"] in ("bili","baidu") and "body" in patch:
        patch["body"] = ""
    with db() as con:
        sql = ",".join(k+"=?" for k in patch)
        con.execute("UPDATE entries SET "+sql+" WHERE id=?", (*patch.values(),i))
    return {"ok":True}
