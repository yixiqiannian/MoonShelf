"""Optional CLI for the source archive. Never invoked by the app or startup scripts."""
from pathlib import Path
import os
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
FILES = """
.env.example .gitignore README.md THIRD-PARTY-NOTICES.md
start.py start.cmd start.sh
backend/__init__.py backend/catalog.py backend/main.py backend/oauth.py
backend/readers.py backend/requirements.txt backend/storage.py
deploy/moonshelf.service deploy/nginx.conf
extension/collect.js extension/manifest.json extension/popup.html extension/popup.js
frontend/app.js frontend/art.js frontend/icons.js frontend/import.js frontend/index.html
frontend/mark.svg frontend/serve.py frontend/style.css
tests/smoke.py tests/test_app.py tests/test_frontend.js
tools/preview.js tools/preview.py tools/publish.py
""".split()

def run(*args):
    subprocess.run(args,check=True)

def text(*args):
    return subprocess.check_output(args,text=True).strip()

def export(dest):
    for name in FILES:
        src=ROOT/name
        if src.is_symlink() or not src.resolve().is_relative_to(ROOT):
            raise SystemExit(f"不允许符号链接或外部文件 {name}")
        if name=='.env.example':
            for line in src.read_text(encoding='utf-8').splitlines():
                key,_,value=line.partition('=')
                if key.endswith(('_SECRET','_TOKEN','_OPENID','_CLIENT_ID')) and value.strip():
                    raise SystemExit("请把配置放入 .env，并清空 .env.example 的账号信息")
        target=dest/name
        target.parent.mkdir(exist_ok=True,parents=True)
        shutil.copy2(src,target)

def main():
    if not shutil.which("git") or not shutil.which("gh"):
        raise SystemExit("请先安装 Git 和 GitHub CLI")
    if "GH_HOST" in os.environ and os.environ["GH_HOST"]!="github.com":
        raise SystemExit("本工具仅用于 github.com")
    if subprocess.run(["gh","auth","status","--hostname","github.com"],capture_output=True).returncode:
        run("gh","auth","login","--hostname","github.com","--web","--git-protocol","https")
    username=text('gh','api','user','--jq','.login')
    repository=username+"/MoonShelf"
    if input(f"即将在 {repository} 创建私有仓库。只发布源码清单，请核对账号后输入仓库全名确认\n").strip()!=repository:
        raise SystemExit("已取消")
    with tempfile.TemporaryDirectory() as tmp:
        dest=Path(tmp)
        export(dest)
        os.chdir(dest)
        run("git","init","-b","main")
        run("git","add","--",*FILES)
        run("git","-c",f"user.name={username}","-c",f"user.email={username}@users.noreply.github.com",
            "commit","-m","Initial MoonShelf release")
        run("gh","repo","create",repository,"--private","--source=.","--remote=origin","--push")
        print(text("gh","repo","view",repository,"--json","url,visibility","--jq",'.visibility+"  "+.url'))
if __name__=="__main__":
    main()
