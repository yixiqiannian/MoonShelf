"""Local static frontend + same origin dev proxy. Use nginx in production."""
import http.client
import json
import os
import sys
from contextlib import closing
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

HERE=Path(__file__).resolve().parent
TYPES={"html":"text/html","css":"text/css","js":"text/javascript","svg":"image/svg+xml","ico":"image/x-icon"}
PORT=int(os.getenv("FRONTEND_PORT","6173"))
API_PORT=int(os.getenv("BACKEND_PORT","6174"))
class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):
        # In particular, don't print OAuth codes or query parameters.
        pass
    def handle(self):
        try:
            super().handle()
        except (ConnectionAbortedError,ConnectionResetError,BrokenPipeError):
            # The client closed the tab or cancelled the request. Never replay it.
            self.close_connection=True
    def handle_request(self):
        path=urlsplit(self.path).path
        if path.startswith("/api/"):
            return self.proxy()
        name=path[1:] or "index.html"
        if "/" in name or "\\" in name or name.rpartition(".")[2] not in TYPES or not (HERE/name).is_file():
            return self.send_error(404)
        blob=(HERE/name).read_bytes()
        self.send_response(200)
        self.send_header("Content-Type",TYPES[name.rsplit(".",1)[1]]+"; charset=utf-8")
        self.send_header("Content-Length",str(len(blob)))
        self.send_header("Cache-Control","no-cache")
        self.send_header("Referrer-Policy","no-referrer")
        self.send_header("Content-Security-Policy","default-src 'self'; frame-ancestors 'none'; object-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://*.hdslb.com https://*.qpic.cn https://*.biliimg.com")
        self.end_headers()
        self.wfile.write(blob)
    def proxy_error(self,status,detail):
        body=json.dumps({"detail":detail},ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type","application/json; charset=utf-8")
        self.send_header("Content-Length",str(len(body)))
        self.send_header("Cache-Control","no-store")
        self.end_headers()
        self.wfile.write(body)
    def proxy(self):
        try:
            size=int(self.headers.get("Content-Length","0"))
        except ValueError:
            return self.send_error(400)
        if size<0 or size>24*1024**2:
            return self.send_error(413)
        body=self.rfile.read(size)
        if len(body)!=size:
            return self.send_error(400)
        headers={key:self.headers[key] for key in ("Content-Type","Cookie","Origin","X-MoonShelf") if self.headers.get(key)}
        with closing(http.client.HTTPConnection("127.0.0.1",API_PORT,timeout=300)) as conn:
            try:
                conn.request(self.command,self.path,body,headers)
                res=conn.getresponse()
            except ConnectionRefusedError:
                return self.proxy_error(502,f"无法连接 MoonShelf 后端，请检查端口 {API_PORT} 上的服务是否已启动")
            except TimeoutError:
                return self.proxy_error(504,"后端响应超时，请刷新页面确认操作结果")
            except (OSError,http.client.HTTPException):
                return self.proxy_error(502,"后端连接中断，请刷新页面确认操作结果")
            self.send_response(res.status)
            for k,v in res.getheaders():
                if k.lower() not in ("transfer-encoding","connection","server","date"):
                    self.send_header(k,v)
            self.end_headers()
            while True:
                try:
                    chunk=res.read(65536)
                except (OSError,http.client.HTTPException) as exc:
                    # Headers were sent already. A second HTTP status would corrupt the body.
                    print(f"MoonShelf 后端响应中断 ({type(exc).__name__})",file=sys.stderr)
                    self.close_connection=True
                    return
                if not chunk:
                    break
                self.wfile.write(chunk)
    do_GET=do_POST=do_PATCH=do_DELETE=handle_request

if __name__=="__main__":
    print(f"MoonShelf   http://127.0.0.1:{PORT}",flush=True)
    ThreadingHTTPServer(("127.0.0.1",PORT),Handler).serve_forever()
