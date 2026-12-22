"""Remote reads are limited to fixed platform hosts. No account cookies or generic URL proxy."""
import re
import time
from urllib.parse import parse_qs, quote
import httpx
from fastapi import HTTPException
from lxml import html
from pydantic import BaseModel, Field

from . import oauth
from .catalog import Entry, classify, weburl, fail

API = "https://open.feishu.cn/open-apis"
MAX_ROWS = 5000
MAX_DIRS = 500
MAX_TEXT = 6_000_000

class Scan(BaseModel):
    kind: str
    target: str = Field(min_length=1,max_length=4096)
    recursive: bool = True
    content: bool = True

def read_json(client,url,**kwargs):
    try:
        r=client.get(url,**kwargs)
        r.raise_for_status()
        result=r.json()
        if isinstance(result,dict):
            return result
    except (ValueError,httpx.HTTPError):
        pass
    fail("平台没有返回有效数据。请检查网络和授权，或改用浏览器扩展。",502)

def cleaned(node):
    for child in node.xpath(".//script | .//style | .//noscript | .//iframe"):
        child.drop_tree()
    for child in node.xpath(".//br | .//p | .//li | .//div | .//section | .//h2 | .//h3 | .//tr"):
        child.tail="\n"+(child.tail or "")
    return "\n".join(s.strip() for s in node.text_content().splitlines() if s.strip())[:500000]

def validate_article(url):
    link=weburl(url)
    if (link.scheme!="https" or link.netloc!="mp.weixin.qq.com" or
            not (link.path=="/s" or link.path.startswith("/s/"))):
        fail("请使用 mp.weixin.qq.com/s 开头的原文地址")

def article(client,url):
    validate_article(url)
    try:
        with client.stream("GET",url,headers={"User-Agent":"Mozilla/5.0 MoonShelf/1.0"}) as resp:
            if resp.status_code!=200:
                fail("微信文章暂不可读，请在已登录浏览器里使用扩展")
            buf=bytearray()
            for part in resp.iter_bytes():
                buf.extend(part)
                if len(buf)>5*1024**2:
                    fail("页面过大，请通过浏览器插件导入")
        doc=html.fromstring(bytes(buf).decode("utf-8","replace") or "<html></html>")
    except (httpx.HTTPError,ValueError):
        fail("文章访问失败，仍可先保存链接",502)
    contents=doc.xpath('//*[@id="js_content"]')
    if not contents:
        fail("微信未返回可读正文，请在浏览器打开文章后使用扩展")
    title=doc.xpath('string(//*[@id="activity-name"])').strip() or doc.xpath('string(//meta[@property="og:title"]/@content)')
    author=doc.xpath('string(//*[@id="js_name"])').strip()
    cover=doc.xpath('string(//meta[@property="og:image"]/@content)')
    return dict(source="wechat",title=title[:500],author=author[:180],url=url,body=cleaned(contents[0]),cover=cover[:2048])

def bilibili(client,target):
    fid=target
    if not fid.isdigit():
        link=weburl(target)
        if classify(link.hostname)!="bili":
            fail("请使用 B 站收藏夹网址或数字 ID")
        fid=parse_qs(link.query).get("fid",[""])[0]
        if not fid:
            match=re.search(r"/(?:ml|medialist/play/ml)(\d+)",link.path)
            fid=match[1] if match else ""
    if not re.fullmatch(r"\d{1,24}",fid):
        fail("未找到收藏夹 ID，请粘贴包含 fid 的收藏夹网址")
    rows=[]
    seen=set()
    for page in range(1,252):
        j=read_json(client,"https://api.bilibili.com/x/v3/fav/resource/list",
                    params={"media_id":fid,"pn":page,"ps":20,"platform":"web"},
                    headers={"Referer":"https://space.bilibili.com/"})
        data=j.get("data") or {}
        if j.get("code")!=0 or not data:
            fail("B 站未返回列表。私密收藏夹或访问受限时，请用已登录浏览器的扩展。")
        name=(data.get("info") or {}).get("title") or "收藏夹 "+fid
        for media in data.get("medias") or []:
            bv=media.get("bvid") or media.get("bv_id")
            if not bv or bv in seen or not re.fullmatch(r"BV\w{10}",bv):
                continue
            seen.add(bv)
            cover=(media.get("cover") or "").replace("http://","https://")
            rows.append(dict(title=media.get("title") or bv,author=(media.get("upper") or {}).get("name",""),
                        source="bili",folder=name,url="https://www.bilibili.com/video/"+bv+"/",cover=cover))
        if not data.get("has_more"):
            return rows
        if not data.get("medias"):
            fail("分页中断，请重试或使用扩展")
        time.sleep(.25)
    fail("收藏夹超过 5000 条，请分批导入")

def pan_path(target):
    if target.startswith("/"):
        return target
    loc=weburl(target)
    if classify(loc.hostname)!="baidu" or loc.path.startswith("/s/"):
        fail("请输入自己网盘内的绝对路径，例如 /学习资料")
    for s in (loc.query,loc.fragment.partition("?")[2]):
        if "path" in parse_qs(s):
            return parse_qs(s)["path"][0]
    fail("链接中没有目录路径，请直接输入 / 开头的目录名")

def pan(client,req):
    token=oauth.access("baidu")
    root=pan_path(req.target)
    if not root.startswith("/"):
        fail("目录应以 / 开头")
    out=[]
    stack=[root]
    seen=set()
    while stack:
        folder=stack.pop()
        if folder in seen:
            continue
        seen.add(folder)
        if len(seen)>MAX_DIRS:
            fail("目录过多，请选择较小的子目录")
        for page in range(51):
            r=read_json(client,"https://pan.baidu.com/rest/2.0/xpan/file",params={
                "method":"list","access_token":token,"dir":folder,"start":page*100,"limit":100,"order":"name"})
            if r.get("errno")!=0 or "list" not in r:
                fail("网盘读取失败，请确认应用有该目录的权限或重新授权")
            for f in r["list"]:
                path=f["path"]
                if int(f.get("isdir",0))==1:
                    if req.recursive:
                        stack.append(path)
                    continue
                out.append(dict(title=f["server_filename"],folder=folder,source="baidu",file_id=str(f["fs_id"]),
                         path=path,url="https://pan.baidu.com/disk/main#/index?category=all&path="+quote(folder,safe="")))
                if len(out)>MAX_ROWS:
                    fail("超过 5000 条，请选取更小的目录")
            if len(r["list"])<100:
                break
    return out

class Feishu:
    def __init__(self,client,req):
        self.req=req
        self.client=client
        self.headers={"Authorization":"Bearer "+oauth.access("feishu")}
        self.items=[]
        self.missing=0
        self.text=0
        self.visited=set()
        self.reads=0

    def get(self,path,**params):
        r=read_json(self.client,API+path,headers=self.headers,params=params)
        if r.get("code")!=0 or not isinstance(r.get("data"),dict):
            fail("飞书拒绝读取，请核对资源权限和应用授权范围。错误码 "+str(r.get("code","未知")))
        return r["data"]

    def pages(self,path,field,**params):
        for _ in range(120):
            data=self.get(path,**params,page_size=50)
            yield from data.get(field) or []
            if not data.get("has_more"):
                return
            next_token=data.get("next_page_token") or data.get("page_token")
            if not next_token or next_token==params.get("page_token"):
                fail("飞书分页中断，请重新加载")
            params["page_token"]=next_token
        fail("目录过大，请分批处理")

    def add(self,title,url,folder,kind,token):
        if len(self.items)>=MAX_ROWS:
            fail("超过 5000 条，请选取更小的目录")
        body=""
        if kind=="docx" and self.req.content:
            if self.text<MAX_TEXT and self.reads<60:
                self.reads+=1
                try:
                    body=self.get("/docx/v1/documents/"+quote(token,safe="")+"/raw_content").get("content","")[:500000]
                    self.text+=len(body)
                except HTTPException:
                    pass
            if not body:
                self.missing+=1
        self.items.append(dict(title=title or url,url=url,folder=folder,source="feishu",body=body))

    def visit(self,token):
        if token in self.visited:
            return False
        self.visited.add(token)
        if len(self.visited)>MAX_DIRS:
            fail("目录数量过多，请选择子目录")
        return True

    def drive(self,token,folder):
        if not self.visit(token):
            return
        for node in self.pages("/drive/v1/files","files",folder_token=token):
            name=node["name"]
            if node["type"]=="folder":
                if self.req.recursive:
                    self.drive(node["token"],folder+"/"+name)
            else:
                self.add(name,node["url"],folder,node["type"],node["token"])

    def wiki(self,node,folder):
        if not self.visit(node["node_token"]):
            return
        self.add(node.get("title"),self.site+"/wiki/"+node["node_token"],folder,node["obj_type"],node["obj_token"])
        if self.req.recursive and node.get("has_child"):
            for child in self.pages("/wiki/v2/spaces/"+str(node["space_id"])+"/nodes","items",parent_node_token=node["node_token"]):
                self.wiki(child,folder+"/"+(node.get("title") or "知识库"))

    def scan(self):
        loc=weburl(self.req.target)
        if classify(loc.hostname)!="feishu":
            fail("请输入飞书云文档、文件夹或知识库页面地址")
        self.site="https://"+loc.hostname
        match=re.search(r"/(folder|wiki|docx|sheets|base|docs|file)/([A-Za-z0-9_-]+)",loc.path)
        if not match:
            fail("请打开飞书中的具体目录、知识库节点或文档后复制地址")
        kind,token=match.groups()
        if kind=="folder":
            self.drive(token,"云盘")
        elif kind=="wiki":
            self.wiki(self.get("/wiki/v2/spaces/get_node",token=token)["node"],"知识库")
        elif kind=="docx":
            title=self.get("/docx/v1/documents/"+token)["document"]["title"]
            self.add(title,self.req.target,"云文档",kind,token)
        else:
            self.add(self.req.target,self.req.target,"云文档",kind,token)
        return self.items

def scan(req):
    warn=""
    if req.kind=="wechat":
        validate_article(req.target)
    with httpx.Client(timeout=12,follow_redirects=False) as client:
        if req.kind=="bili":
            rows=bilibili(client,req.target.strip())
        elif req.kind=="baidu":
            rows=pan(client,req)
        elif req.kind=="feishu":
            f=Feishu(client,req)
            rows=f.scan()
            if f.missing:
                warn=f"{f.missing} 篇文档未取得正文，保留链接。单次最多读取 60 篇正文。"
        elif req.kind=="wechat":
            rows=[article(client,req.target)]
        else:
            fail("不支持该来源")
    for row in rows:
        Entry(**row).normalized()
    return {"items":rows,"warning":warn}
