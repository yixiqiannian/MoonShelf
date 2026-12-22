"""Authorization codes are bound to a signed-in browser and can only be used once."""
import json
import os
import secrets
import threading
from urllib.parse import urlencode

import httpx
from cryptography.fernet import InvalidToken
from .catalog import fail
from .storage import db, digest, vault, now, PUBLIC

LOCK = threading.RLock()
PROVIDERS = {
    "feishu": ("https://accounts.feishu.cn/open-apis/authen/v1/authorize",
               "https://open.feishu.cn/open-apis/authen/v2/oauth/token"),
    "baidu": ("https://openapi.baidu.com/oauth/2.0/authorize",
              "https://openapi.baidu.com/oauth/2.0/token")
}

def config(provider):
    if provider not in PROVIDERS:
        fail("不支持的授权类型")
    return {k:os.getenv(provider.upper()+"_"+k.upper(),"") for k in ("client_id","client_secret")}

def redirect(provider):
    return PUBLIC+"/api/oauth/"+provider+"/callback"

def status():
    with db() as con:
        rows={r["provider"]:r["expires"] for r in con.execute("SELECT provider,expires FROM oauth")}
        return {p:{"configured":all(config(p).values()),"connected":p in rows,
                   "expires":rows.get(p),"redirect":redirect(p)} for p in PROVIDERS}

def start(provider,sid):
    cfg=config(provider)
    if not all(cfg.values()):
        fail("请先在后端 .env 中填写应用 ID 和密钥并重启服务")
    state=secrets.token_urlsafe(32)
    with db() as con:
        con.execute("DELETE FROM states WHERE expires<? OR (sid=? AND provider=?)",(now(),sid,provider))
        con.execute("INSERT INTO states VALUES(?,?,?,?)",(digest(state),provider,sid,now()+600))
    scope = os.getenv("FEISHU_SCOPE","drive:drive:readonly docx:document:readonly wiki:wiki:readonly offline_access") if provider=="feishu" else "basic,netdisk"
    q=dict(response_type="code",client_id=cfg["client_id"],state=state,redirect_uri=redirect(provider),scope=scope)
    if provider=="baidu":
        q["qrcode"]="1"
    return PROVIDERS[provider][0]+"?"+urlencode(q)

def exchange(provider, grant):
    payload={**config(provider),**grant}
    url=PROVIDERS[provider][1]
    try:
        if provider=="feishu":
            response=httpx.post(url,json=payload,timeout=15)
        else:
            response=httpx.post(url,data=payload,timeout=15)
        info=response.json()
    except (httpx.HTTPError,ValueError):
        fail("授权服务暂时不可用，请重试",502)
    if not isinstance(info,dict) or not info.get("access_token"):
        fail("授权或续期失败，请检查应用权限和回调地址后重新连接",409)
    return persist(provider,info,grant.get("refresh_token",""))

def persist(provider,info,previous=""):
    data={"access":info["access_token"],"refresh":info.get("refresh_token") or previous}
    secret=vault().encrypt(json.dumps(data).encode())
    with db() as con:
        con.execute("INSERT OR REPLACE INTO oauth VALUES(?,?,?)",(provider,secret,now()+int(info.get("expires_in",3600))))
    return data["access"]

def finish(provider,sid,state,code):
    config(provider)
    with db() as con:
        valid=con.execute("DELETE FROM states WHERE id=? AND provider=? AND sid=? AND expires>?",
                          (digest(state),provider,sid,now())).rowcount
    if not valid or not code:
        fail("授权已取消或已过期，请返回数据源重新连接")
    with LOCK:
        exchange(provider,dict(grant_type="authorization_code",code=code,redirect_uri=redirect(provider)))

def access(provider):
    with LOCK:
        with db() as con:
            row=con.execute("SELECT * FROM oauth WHERE provider=?",(provider,)).fetchone()
        if not row:
            fail("该数据源尚未授权。也可以使用浏览器扩展导入。",409)
        try:
            token=json.loads(vault().decrypt(row["secret"]))
        except InvalidToken:
            fail("无法读取授权，请重新连接",409)
        if row["expires"]>now()+120:
            return token["access"]
        if not token["refresh"]:
            fail("授权已过期，请重新连接",409)
        return exchange(provider,dict(grant_type="refresh_token",refresh_token=token["refresh"]))

def disconnect(provider):
    config(provider)
    with LOCK,db() as con:
        pending.pop(provider,None)
        con.execute("DELETE FROM oauth WHERE provider=?",(provider,))
        con.execute("DELETE FROM states WHERE provider=?",(provider,))
    return {"ok":True}

# Temporary device codes only live in the single worker. A fresh request invalidates
# the previous one, and another browser cannot check the flow or obtain the token.
pending={}

def qr_svg(link):
    from reportlab.graphics.barcode.qrencoder import QRCode, QRErrorCorrectLevel
    import base64
    code=QRCode(None,QRErrorCorrectLevel.M)
    code.addData(link)
    code.make()
    n=code.getModuleCount()
    path="".join(f"M{x+4} {y+4}h1v1h-1z" for y in range(n) for x in range(n) if code.isDark(y,x))
    svg=f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {n+8} {n+8}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path d="{path}"/></svg>'
    return "data:image/svg+xml;base64,"+base64.b64encode(svg.encode()).decode()

def device_start(provider,sid):
    from urllib.parse import urlsplit
    import base64
    cfg=config(provider)
    if not all(cfg.values()):
        fail("未配置应用，请先设置应用 ID 和密钥")
    app_id=cfg["client_id"]
    try:
        if provider=="feishu":
            scope=os.getenv("FEISHU_SCOPE","drive:drive:readonly docx:document:readonly wiki:wiki:readonly offline_access")
            info=httpx.post("https://accounts.feishu.cn/oauth/v1/device_authorization",timeout=12,
                       auth=(app_id,cfg["client_secret"]),data={"client_id":app_id,"scope":scope}).json()
            url=info.get("verification_uri_complete") or info.get("verification_uri") or ""
            parts=urlsplit(url)
            if parts.scheme!="https" or parts.netloc not in ("accounts.feishu.cn","open.feishu.cn","applink.feishu.cn") or len(url)>1800:
                fail("飞书未提供设备授权地址，请选择网页授权",409)
            image=qr_svg(url)
        else:
            info=httpx.get("https://openapi.baidu.com/oauth/2.0/device/code",timeout=12,
                params={"response_type":"device_code","client_id":app_id,"scope":"basic,netdisk"}).json()
            parts=urlsplit(info.get("qrcode_url",""))
            if parts.netloc!="openapi.baidu.com" or not parts.path.startswith("/device/qrcode/"):
                fail("百度没有返回可用的设备二维码，请选择网页授权",409)
            data=httpx.get(parts._replace(scheme="https").geturl(),timeout=12)
            if not data.content.startswith((b"\x89PNG\r\n\x1a\n",b"\xff\xd8\xff")) or len(data.content)>500000:
                fail("二维码图片暂时不可用，请选择网页授权",409)
            fmt="png" if data.content.startswith(b"\x89") else "jpeg"
            image=f"data:image/{fmt};base64,"+base64.b64encode(data.content).decode()
        lifetime=min(int(info.get("expires_in",300)),900)
        interval=max(5,int(info.get("interval",5)))
        if not info.get("device_code") or lifetime<1:
            fail("平台未签发授权码，请改用网页授权",409)
    except (ValueError,httpx.HTTPError,TypeError,AttributeError):
        fail("暂时无法获取设备授权，请尝试网页授权",502)
    flow=secrets.token_urlsafe(20)
    with LOCK:
        pending[provider]=dict(sid=sid,flow=flow,code=info["device_code"],until=now()+lifetime,
                               interval=interval,check=now()+interval)
    return {"image":image,"flow":flow,"user_code":info.get("user_code",""),"interval":interval,"expires_in":lifetime}

def poll(provider,sid,flow):
    cfg=config(provider)
    with LOCK:
        ctx=pending.get(provider)
        if not ctx or ctx["flow"]!=flow or ctx["sid"]!=sid or ctx["until"]<=now():
            if ctx and ctx["until"]<=now():
                pending.pop(provider,None)
            fail("二维码已失效，请重新获取",409)
        if now()<ctx["check"]:
            return {"pending":True,"interval":ctx["check"]-now()}
        ctx["check"]=now()+ctx["interval"]
        if provider=="feishu":
            grant=dict(grant_type="urn:ietf:params:oauth:grant-type:device_code",device_code=ctx["code"])
        else:
            grant=dict(grant_type="device_token",code=ctx["code"])
        try:
            data=httpx.post(PROVIDERS[provider][1],data={**grant,**cfg},timeout=12).json()
        except (ValueError,httpx.HTTPError):
            fail("查询授权结果失败，请重新连接",502)
        if data.get("error") in ("authorization_pending","slow_down"):
            if data["error"]=="slow_down":
                ctx["interval"]+=5
            return {"pending":True,"interval":ctx["interval"]}
        pending.pop(provider,None)
        if not data.get("access_token"):
            fail("授权未完成或已拒绝，仍可使用网页授权",409)
        persist(provider,data)
        return {"pending":False}
