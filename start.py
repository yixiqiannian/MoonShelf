"""Start the API and the static client as separate local processes."""
from pathlib import Path
import os
import subprocess
import sys
import time
import webbrowser
from urllib.request import build_opener, ProxyHandler
from dotenv import load_dotenv

BASE=Path(__file__).resolve().parent
os.chdir(BASE)
load_dotenv(BASE/".env")
PY=sys.executable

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
        children.append(subprocess.Popen([PY,"frontend/serve.py"]))
        opener=build_opener(ProxyHandler({}))
        for _ in range(100):
            if any(p.poll() is not None for p in children):
                raise SystemExit("进程退出，请查看错误信息或检查端口")
            try:
                with opener.open(url+"/api/health",timeout=1) as r:
                    if r.status==200:
                        break
            except OSError:
                time.sleep(.15)
        else:
            raise SystemExit("启动超时，请检查两个端口")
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
