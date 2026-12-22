"""Start the API and the static client as separate local processes."""
from pathlib import Path
import http.client
import json
import os
import subprocess
import sys
import time
import webbrowser
from dotenv import load_dotenv

BASE=Path(__file__).resolve().parent
os.chdir(BASE)
load_dotenv(BASE/".env")
PY=sys.executable

def wait_ready(port, children):
    deadline=time.monotonic()+30
    while time.monotonic()<deadline:
        if any(p.poll() is not None for p in children):
            raise SystemExit(f"服务进程已退出，请查看错误信息或检查端口 {port}")
        conn=http.client.HTTPConnection("127.0.0.1",port,timeout=2)
        try:
            conn.request("GET","/api/health")
            with conn.getresponse() as response:
                body=response.read()
                if response.status==200 and json.loads(body)=={"ok":True}:
                    return
        except (OSError,http.client.HTTPException,ValueError):
            pass  # The process may still be importing modules or binding the port.
        finally:
            conn.close()
        time.sleep(.15)
    raise SystemExit(f"启动超时，请检查 http://127.0.0.1:{port}/api/health")

def main():
    port=int(os.getenv("BACKEND_PORT","6174"))
    web=int(os.getenv("FRONTEND_PORT","6173"))
    if web==port:
        raise SystemExit("前端和后端不能共用端口")
    url=f"http://127.0.0.1:{web}"
    children=[]
    try:
        subprocess.run([PY,"-m","backend.storage"],check=True)
        children.append(subprocess.Popen([PY,"-m","uvicorn","backend.main:app","--host","127.0.0.1",
                                           "--port",str(port),"--no-access-log"]))
        wait_ready(port,children)
        children.append(subprocess.Popen([PY,"frontend/serve.py"]))
        wait_ready(web,children)
        print(f"请访问 {url} ，按 Ctrl+C 退出",flush=True)
        if "--no-browser" not in sys.argv:
            webbrowser.open(url)
        while all(p.poll() is None for p in children):
            time.sleep(.5)
        raise SystemExit("有服务意外退出")
    except KeyboardInterrupt:
        return
    finally:
        for p in children:
            if p.poll() is None:
                p.terminate()
        for p in children:
            try:
                p.wait(8)
            except subprocess.TimeoutExpired:
                p.kill()
                p.wait()
if __name__=="__main__":
    main()
