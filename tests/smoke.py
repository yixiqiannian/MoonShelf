"""Exercise both real processes and restart the API against a private temporary DB."""
import http.client
import json
import os
from pathlib import Path
import secrets
import socket
import subprocess
import sys
import tempfile
import time

root=Path(__file__).resolve().parents[1]
os.chdir(root)
sys.path.insert(0,str(root))
def free():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1",0))
        return sock.getsockname()[1]
front,back=free(),free()
public=f'http://127.0.0.1:{front}'
children=[]

def launch(args):
    p=subprocess.Popen([sys.executable,*args],env=env)
    children.append(p)
    return p
def req(path,verb='GET',data=None,cookie=""):
    c=http.client.HTTPConnection("127.0.0.1",front,timeout=6)
    try:
        c.request(verb,path,None if data is None else json.dumps(data).encode(),{
             "Origin":public, "Content-Type":"application/json","Cookie":cookie,"X-MoonShelf":"1"})
        r=c.getresponse()
        return r.status,r.read(),r.getheader('Set-Cookie')
    finally:
        c.close()
def start_api():
    proc=launch(['-m','uvicorn','backend.main:app','--port',str(back),'--no-access-log','--log-level','warning'])
    for _ in range(60):
        if proc.poll() is not None:
            raise RuntimeError("API process exited")
        try:
            if req('/api/health')[0]==200:
                return proc
        except OSError:
            pass
        time.sleep(.1)
    raise RuntimeError("API not ready")

with tempfile.TemporaryDirectory() as directory:
    env={**os.environ,'MOONSHELF_DATA':directory,'FRONTEND_PORT':str(front),'BACKEND_PORT':str(back),'PUBLIC_URL':public}
    os.environ.update(env)
    from backend import storage
    key=secrets.token_urlsafe(20)
    storage.setup()
    storage.configure("test",key)
    try:
        launch(["frontend/serve.py"])
        api=start_api()
        for route in ('/','/mark.svg','/style.css','/icons.js','/app.js','/art.js','/import.js'):
            assert req(route)[0]==200,route
        assert req("/.env")[0]==404
        assert req('/api/entries')[0]==401
        s,_,cookie=req('/api/login','POST',dict(username='test',password=key,remember=True))
        assert s==200 and "HttpOnly" in cookie
        cookie=cookie.split(';')[0]
        entry={"title":"测试","url":"https://mp.weixin.qq.com/s/doc","body":"正文记录"}
        assert req('/api/import','POST',dict(items=[entry]),cookie)[0]==200
        api.terminate()
        api.wait(10)
        start_api()
        data=json.loads(req('/api/export',cookie=cookie)[1])
        assert data[0]['body']==entry['body']
        assert req('/api/logout','POST',{},cookie)[0]==200
        assert req('/api/entries',cookie=cookie)[0]==401
        print("OK: static frontend + API, login, import, restart, remembered session, export and logout")
    finally:
        for child in children:
            if child.poll() is None: child.terminate()
        for child in children: child.wait(10)
