"""Generate a disconnected local preview. No private data is read."""
from pathlib import Path
import base64
import sys
here=Path(__file__).resolve().parent
root=here.parent/"frontend"
s=(root/"index.html").read_text(encoding="utf-8")
s=s.replace('<link rel="stylesheet" href="style.css">','<style>'+(root/"style.css").read_text(encoding="utf-8")+'</style>')
s=s.replace('<script src="app.js"></script>','<script>'+(here/"preview.js").read_text(encoding="utf-8")+'</script><script src="app.js"></script>')
for name in ("icons.js","art.js","app.js","import.js"):
    s=s.replace(f'<script src="{name}"></script>',"<script>"+(root/name).read_text(encoding="utf-8")+"</script>")
s=s.replace("mark.svg","data:image/svg+xml;base64,"+base64.b64encode((root/"mark.svg").read_bytes()).decode())
Path(sys.argv[1]).write_text(s,encoding="utf-8")
