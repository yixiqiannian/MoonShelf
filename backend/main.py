from collections import deque
from contextlib import asynccontextmanager
from threading import Lock
from urllib.parse import urlsplit
import hashlib
import hmac
import json
import os
import re

from fastapi import FastAPI, Depends, Request, Response, HTTPException, BackgroundTasks
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, RedirectResponse, PlainTextResponse, StreamingResponse
from lxml import etree
from pydantic import BaseModel, Field, ValidationError
from starlette.concurrency import run_in_threadpool

from . import storage, catalog, readers, oauth
from .storage import db, digest, now, PUBLIC, DAYS
from .catalog import fail, Entry, Batch

@asynccontextmanager
async def lifecycle(_):
    storage.setup()
    yield

app=FastAPI(docs_url=None,redoc_url=None,openapi_url=None,lifespan=lifecycle)
COOKIE="moonshelf"
attempts=deque()
auth_lock=Lock()
secure=PUBLIC.startswith("https://")
if not secure and urlsplit(PUBLIC).hostname not in ("localhost","127.0.0.1","::1"):
    raise RuntimeError("外网请配置 HTTPS PUBLIC_URL，并使用反向代理")

@app.middleware("http")
async def guards(request:Request,call_next):
    hook=request.url.path=="/api/wechat/inbox"
    if request.method not in ("GET","HEAD") and not hook:
        if request.headers.get("origin",PUBLIC)!=PUBLIC or request.headers.get("x-moonshelf")!="1":
            return JSONResponse({"detail":"请从配置的 PUBLIC_URL 打开收藏库"},403)
    if request.method in ("POST","PATCH","PUT"):
        length=request.headers.get("content-length","")
        if not length.isdigit() or len(length)>10 or int(length)>(65536 if hook else 24*1024*1024):
            return JSONResponse({"detail":"请求过大，请分批提交"},413)
    r=await call_next(request)
    r.headers["Cache-Control"]="no-store"
    r.headers["X-Content-Type-Options"]="nosniff"
    r.headers["Referrer-Policy"]="no-referrer"
    r.headers["X-Frame-Options"]="DENY"
    return r

@app.exception_handler(RequestValidationError)
async def invalid(_,err):
    return JSONResponse({"detail":"数据格式不正确或字段超长，请检查输入"},422)

@app.exception_handler(ValidationError)
async def invalid_source(_,err):
    return JSONResponse({"detail":"来源返回了不支持的字段，请改用手动导入"},422)

def session(request: Request):
    sid=digest(request.cookies.get(COOKIE,""))
    with db() as con:
        if not con.execute("SELECT 1 FROM sessions WHERE id=? AND expires>?",(sid,now())).fetchone():
            fail("请先登录",401)
    return sid

class Login(BaseModel):
    username:str=Field(min_length=1,max_length=60)
    password:str=Field(min_length=1,max_length=256)
    remember:bool=True

@app.get("/api/health")
def health():
    return {"ok":True}

@app.post("/api/login")
def login(form:Login,response:Response):
    with auth_lock:
        while attempts and attempts[0]<now()-120:
            attempts.popleft()
        if len(attempts)>=8:
            fail("短时间内尝试次数过多，请稍后再试",429)
        result=storage.authenticate(form.username,form.password,form.remember)
        if not result:
            attempts.append(now())
            fail("账号或密码不正确",401)
        attempts.clear()
    response.set_cookie(COOKIE,result[0],httponly=True,secure=secure,samesite="lax",
                        max_age=result[1] if form.remember else None,path="/")
    return {"ok":True}

@app.get("/api/me")
def me(request:Request):
    with db() as con:
        user=con.execute("SELECT name FROM owner").fetchone()
    try:
        session(request)
        name=user[0]
    except HTTPException:
        name=None
    return {"name":name,"configured":bool(user),"days":DAYS}

@app.post("/api/logout")
def logout(response:Response,sid=Depends(session)):
    with db() as con:
        con.execute("DELETE FROM sessions WHERE id=?",(sid,))
        con.execute("DELETE FROM states WHERE sid=?",(sid,))
    response.delete_cookie(COOKIE,path="/")
    return {"ok":True}

@app.get("/api/entries")
def items(sid=Depends(session)):
    return catalog.listing()

@app.get("/api/search")
def search(q:str,sid=Depends(session)):
    return catalog.search(q)

class Folder(BaseModel):
    source: str = ""
    name: str = ""

@app.get("/api/folders")
def folders(source:str|None=None,sid=Depends(session)):
    return catalog.list_folders(source)

@app.post("/api/folders")
def create_folder(form:Folder,sid=Depends(session)):
    return catalog.save_folder(form.source,form.name)

@app.get("/api/entries/{i}")
def detail(i:int,sid=Depends(session)):
    return catalog.detail(i)

@app.patch("/api/entries/{i}")
def edit(i:int,patch:dict,sid=Depends(session)):
    return catalog.change(i,patch)

@app.delete("/api/entries/{i}")
def remove(i:int,sid=Depends(session)):
    with db() as con:
        if not con.execute("DELETE FROM entries WHERE id=? AND trash=1",(i,)).rowcount:
            fail("只能彻底删除回收站中的收藏")
    return {"ok":True}

@app.get("/api/export")
def export(sid=Depends(session)):
    def stream():
        with db() as con:
            local=catalog.folder_index(con)
            yield "["
            for n,row in enumerate(con.execute("SELECT * FROM entries WHERE trash=0 ORDER BY id")):
                item=catalog.shape_folder(dict(row),local)
                if item["uid"].startswith("pan-id:"):
                    item["file_id"]=item["uid"][7:]
                if item["uid"].startswith("pan-path:"):
                    item["path"]=item["uid"][9:]
                item.pop("uid")
                yield ("," if n else "")+json.dumps(item,ensure_ascii=False)
            yield "]"
    return StreamingResponse(stream(),media_type="application/json",headers={"Content-Disposition":'attachment; filename="MoonShelf.json"'})

@app.post("/api/import")
def ingest(batch:Batch,sid=Depends(session)):
    return catalog.save(batch)

@app.post("/api/scan")
def scan(params:readers.Scan,sid=Depends(session)):
    return readers.scan(params)

@app.get("/api/sources")
def sources(sid=Depends(session)):
    with db() as con:
        feeds=[dict(r) for r in con.execute("SELECT * FROM feeds ORDER BY last_run DESC")]
    return {"oauth":oauth.status(),"feeds":feeds,"wechat":bool(os.getenv("WECHAT_TOKEN") and os.getenv("WECHAT_OPENID"))}

@app.delete("/api/feeds/{i}")
def forget(i:int,sid=Depends(session)):
    with db() as con:
        con.execute("DELETE FROM feeds WHERE id=?",(i,))
    return {"ok":True}

@app.post("/api/oauth/{provider}/start")
def begin(provider:str,sid=Depends(session)):
    return {"url":oauth.start(provider,sid)}

@app.get("/api/oauth/{provider}/callback")
def callback(provider:str,state:str="",code:str="",sid=Depends(session)):
    try:
        oauth.finish(provider,sid,state,code)
        msg="ok"
    except HTTPException:
        msg="failed"
    return RedirectResponse(PUBLIC+"/?auth="+msg+"#sources",303)

@app.delete("/api/oauth/{provider}")
def revoke(provider:str,sid=Depends(session)):
    return oauth.disconnect(provider)

def verify_wechat(signature,timestamp,nonce):
    token=os.getenv("WECHAT_TOKEN","")
    if not token or not timestamp.isdecimal() or len(timestamp)>12 or abs(int(timestamp)-now())>300 or not nonce:
        fail("未启用或签名已过期",403)
    check=hashlib.sha1("".join(sorted((token,timestamp,nonce))).encode()).hexdigest()
    if not hmac.compare_digest(signature.encode(),check.encode()):
        fail("签名无效",403)

@app.get("/api/wechat/inbox",response_class=PlainTextResponse)
def verify(signature:str,timestamp:str,nonce:str,echostr:str):
    verify_wechat(signature,timestamp,nonce)
    return echostr[:1024]

def enrich_inbox(urls):
    """Run after the callback response. Fill absent text without replacing a manual snapshot."""
    for url in urls:
        try:
            item=Entry(**readers.scan(readers.Scan(kind="wechat",target=url))["items"][0])
            uid,fields=item.normalized()
            with db() as con:
                con.execute("""UPDATE entries SET body=?, author=CASE WHEN author='' THEN ? ELSE author END,
                    title=CASE WHEN title=substr(url,1,500) AND ?<>'' THEN ? ELSE title END,
                    cover=CASE WHEN cover='' THEN ? ELSE cover END, updated=?
                    WHERE uid=? AND body='' AND trash=0""",
                     (fields["body"],fields["author"],fields["title"],fields["title"],fields["cover"],now(),uid))
        except (HTTPException,ValidationError,ValueError,ImportError):
            # The link is already stored. The owner can retry from the detail view.
            continue

@app.post("/api/wechat/inbox",response_class=PlainTextResponse)
async def receive(request:Request,signature:str,timestamp:str,nonce:str,background:BackgroundTasks):
    verify_wechat(signature,timestamp,nonce)
    owner=os.getenv("WECHAT_OPENID","")
    if not owner:
        fail("未设置接收人",403)
    try:
        xml=etree.fromstring(await request.body(),etree.XMLParser(resolve_entities=False,no_network=True,load_dtd=False))
    except etree.XMLSyntaxError:
        fail("消息格式无效")
    if xml.findtext("FromUserName")!=owner or xml.findtext("MsgType") not in ("link","text"):
        return "success"
    text=xml.findtext("Url") or xml.findtext("Content") or ""
    links=re.findall(r'https://mp\.weixin\.qq\.com/s(?:/|\?)[^\s<>"，。]+',text)[:20]
    items=[Entry(url=link,title=(xml.findtext("Title") or "")[:500],folder="微信收件箱")
           for link in links if len(link)<=4096]
    if items:
        await run_in_threadpool(catalog.save,Batch(items=items))
        background.add_task(enrich_inbox,[i.url for i in items])
    return "success"

@app.post("/api/oauth/{provider}/device")
def request_device(provider:str,sid=Depends(session)):
    return oauth.device_start(provider,sid)

class Flow(BaseModel):
    flow:str=Field(min_length=1,max_length=128)

@app.post("/api/oauth/{provider}/poll")
def poll_device(provider:str,form:Flow,sid=Depends(session)):
    return oauth.poll(provider,sid,form.flow)
