# MoonShelf

单人私有收藏库，统一整理哔哩哔哩收藏夹、百度网盘目录、飞书资料和微信公众号文章。提供简体中文界面、卡片与列表、搜索、标签、来源目录筛选、稍后阅读、随机回顾、个人笔记、回收站和导出。

前端是独立的 HTML、CSS 和 JavaScript 文件，无需安装 Node 或打包。后端使用 FastAPI 和 SQLite。浏览器扩展为可选组件。运行数据留在自己的设备上。

## 1. 在本机运行

使用 Python 3.11 或 3.12。首次安装需要联网下载 Python 依赖。请先解压源码，进入含有本文件的 MoonShelf 目录。

| 环境 | 启动方法 |
| --- | --- |
| Windows 10 / 11 | 双击 start.cmd，或在 PowerShell 执行 .\start.cmd |
| Linux / macOS | 在终端执行 bash start.sh |
| 远程 Linux，使用 SSH 转发 | 执行 bash start.sh --no-browser，在本机用 ssh -N -L 6173:127.0.0.1:6173 用户名@服务器，打开下方网址 |

1. 脚本创建 .venv，安装依赖。首次启动在终端创建唯一账号和至少 10 位的密码。输入密码时不会回显。没有默认密码或网页注册入口。
2. 前端运行在 [http://127.0.0.1:6173](http://127.0.0.1:6173)，通过同源 /api/ 转发到 127.0.0.1:6174。请使用配置中的同一主机名，localhost 和 127.0.0.1 不共用登录信息。
3. 登录后点「批量导入」。可先用「粘贴链接」验证，默认不会向新库写入演示数据。在主窗口按 Ctrl+C 结束两个服务。

首次启动后若要重置密码，在项目根目录运行虚拟环境的 Python。Windows 执行 .venv\Scripts\python.exe -m backend.storage --reset，Linux 执行 .venv/bin/python -m backend.storage --reset。操作会注销所有本地登录设备，不会删除收藏。

## 2. 使用四类来源

| 来源 | 建议的首次导入方式 | 保存范围 |
| --- | --- | --- |
| 哔哩哔哩 | 批量导入 → B 站收藏夹，粘贴带 fid 的网址或数字 ID。私密收藏在浏览器登录后用扩展打开指定收藏夹 | 可识别的 BV 视频、标题、作者、封面地址、原收藏夹，不复制视频 |
| 百度网盘 | 网盘目录 → 输入 /学习资料 或带 path 的网盘目录网址。官方授权支持递归，无应用时用扩展收集当前层 | 文件名、文件标识或完整路径、所在目录。打开时定位到原目录，不创建公开分享，不下载文件 |
| 飞书 | 使用已授权的文件夹、知识库节点或新版文档地址。个人收藏页用扩展收集可见链接，聊天消息可选中文字、粘贴或从原会话导出到文档 | 云文档及文件保留地址，可读取的新版 docx 保存纯文本。表格、多维表格、附件默认保存入口 |
| 微信公众号 | 单篇、混合粘贴或批量输入文章链接。也可在桌面浏览器打开文章后使用扩展 | 保留原链接并尝试获取标题、账号名和可见文字。微信要求验证时，先保存链接，在可正常阅读的页面补录 |

**收藏只做单向导入。** 确认清单时可排除部分项目、统一打标签。导入目录时勾选「保留此来源」，下次到「数据源 → 已保存的目录 → 更新」重新读取并预览变化。现版按需更新，无定时后台扫描。重新导入会合并标签和目录、尽力更新正文，保留手改标题和笔记。上游删除或请求失败不会连带删除现有收藏，回收站中的记录也不会被自动恢复。

批量导入上限为 5000 条、请求体 24 MiB。单次最多尝试读取 60 篇正文，每篇最多 50 万字符。较大目录请分批选择子目录。正文快照仅含可读取的文本，不含原页样式和附件。封面可能直接访问原平台的图片 CDN，加载失败时使用本地插图。搜索会匹配标题、标签、笔记、目录、网址和已保存的正文。

请只导入你有权保存的资料。飞书个人「收藏」和消息「标记」是不同功能。现版不自动遍历账号全部聊天或私人收藏，也不能直接读取个人微信历史收藏。可把飞书中允许导出的多条消息导出到文档，再导入该文档。微信里已有的文章可粘贴链接，新增文章还可通过下面的公众号入口保存。

## 3. Chrome / Edge 扩展

1. 在浏览器扩展管理页，打开开发者模式，点击「加载已解压的扩展程序」，选择项目里的 extension 目录。该目录直接包含 manifest.json。
2. 在平时使用的浏览器里登录原平台，打开要收集的收藏夹、文件目录、文章或文档。点击 MoonShelf 图标，选择当前页面、可见条目或选中文字。读取时保持弹窗开启。
3. 回到已登录的正式收藏库，再次点击扩展，核对显示的域名，点击「发送到此收藏库」。在网页中预览并确认。导入成功后清空暂存。也可用「导出 JSON」保存到本地再导入。
4. 暂存位于当次浏览器会话内，单批约 4 MiB。关闭整个浏览器前请完成导入或导出。扩展只申请 activeTab、scripting 和 storage，无需填写 Cookie、浏览器密码或第三方令牌。

B 站和网盘的网页读取依赖当前登录状态和网页实现，可能受页面改版、跨域策略或平台限流影响。若返回不完整，核对数量，改为逐页追加已显示的条目。飞书虚拟滚动只渲染部分内容，长文档优先使用官方接口。扩展不读取未显示的聊天历史，也不会绕过访问控制。

## 4. 授权、扫码与登录保持

复制 .env.example 为同目录下的 .env，填写需要的项。每次修改后重启服务。未配置任何开放平台应用，也能登录使用收藏库、文件导入、浏览器扩展、B 站公开列表和微信链接导入。

- MoonShelf 勾选记住设备后默认 60 天，SESSION_DAYS 可调为 1 到 180 天。未勾选时使用浏览器会话 Cookie，服务端上限 12 小时。退出即时注销。
- 飞书、百度网盘在有权限的应用下提供「扫码授权」和「网页授权」。扫码时向平台申请短时设备码，飞书的官方验证地址在本地绘成二维码，百度使用接口返回的二维码图片。请核对应用名、账号、设备码及授权范围。部分应用无法使用设备授权，此时用网页授权。使用网页授权须登记准确的回调 URL。
- 授权成功后只在后端保存加密的 OAuth 令牌。平台签发了刷新令牌时，在下次访问接近过期的授权时尝试刷新。设备码只在内存中使用，重启即失效。授权被撤销、刷新令牌过期或组织策略改变后需要重新登录。「断开授权」清除本机令牌，撤销平台侧授权请到原平台操作。
- B 站在官方网页扫码，后续扩展复用同一浏览器已有会话。微信公众号文章读取不要求绑定个人微信账号。没有统一的永久登录保证。

### 飞书

在[飞书开放平台](https://open.feishu.cn/)创建自建应用。按需配置云盘、云文档和知识库的只读权限及 offline_access，完成所在组织要求的授权和发布流程。设置 FEISHU_CLIENT_ID、FEISHU_CLIENT_SECRET，按应用实际获批范围调整 FEISHU_SCOPE。在「数据源 → 接入设置」可复制网页回调地址，路径为 /api/oauth/feishu/callback。

参考[目录列表](https://open.feishu.cn/document/server-docs/docs/drive-v1/folder/list)、[知识库节点](https://open.feishu.cn/document/server-docs/docs/wiki-v2/space-node/list)、[新版文档](https://open.feishu.cn/document/ukTMukTMukTM/uUDN04SN0QjL1QDN/docs)、[设备授权流程](https://github.com/larksuite/cli/blob/main/internal/auth/device_flow.go)。

### 百度网盘

在[百度网盘开放平台](https://pan.baidu.com/union)申请具备网盘目录读取能力的应用。填写 BAIDU_CLIENT_ID 和 BAIDU_CLIENT_SECRET，回调路径为 /api/oauth/baidu/callback。认证资格、可读目录、扫码能力以实际应用为准。个人账号无法开通时，直接使用浏览器扩展。

### 微信公众号收件箱（可选）

此功能用于将你主动发给自己公众号的文章链接添加到私人库。仅在你拥有公众号管理权限、了解现有自动回复和其他系统的回调设置后启用。已经有回调服务的账号请先规划兼容方案，避免覆盖原业务。

1. 为本服务配置 HTTPS，填写 .env 中的 WECHAT_TOKEN 与你在此公众号下的 WECHAT_OPENID，后者应从自己的授权管理程序获取。不要把任何值发给他人或提交到 Git。
2. 公众号开发设置中登记 PUBLIC_URL 后拼接 /api/wechat/inbox，Token 须一致。此版仅兼容微信明文消息模式，使用 HTTPS，暂不支持安全模式的加密包。无相应权限时保持关闭。
3. 验证后从绑定账号发送含 mp.weixin.qq.com/s 的链接或文本。系统核对签名、时间和发送者，再保存链接并在后台尝试补正文。其他发件人的消息会被忽略。

## 5. 前后端独立部署

以下在项目根目录运行。静态前端也可以独立使用 Nginx，下方命令用于本地两个终端。

~~~bash
python3 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements.txt
.venv/bin/python -m backend.storage
.venv/bin/python -m uvicorn backend.main:app --host 127.0.0.1 --port 6174 --workers 1 --no-access-log
~~~

另开终端启动前端代理。

~~~bash
.venv/bin/python frontend/serve.py
curl http://127.0.0.1:6173/api/health
~~~

本机启动器使用 FRONTEND_PORT 和 BACKEND_PORT 环境变量，默认分别为 6173 和 6174。已有 .env 会保留原有配置。更改本机端口时，请同步更新 .env 中已设置的 PUBLIC_URL，以及开放平台登记的本机回调地址。生产模式建议前端和 API 使用同一域名，浏览器始终请求相对地址 /api/，后端仅监听本机。请保持单个 API worker，设备码和登录限流状态保存在进程内。

### Linux 服务器示例

假设使用 Debian 或 Ubuntu，Python、venv、Nginx 和证书已准备好。以下命令由管理员在首次安装时执行。已有同名用户、目录或站点时请先检查路径，升级不要覆盖 .env 或 data。

~~~bash
id moonshelf >/dev/null 2>&1 || sudo useradd --system --home /opt/moonshelf --shell /usr/sbin/nologin moonshelf
sudo install -d -o moonshelf -g moonshelf /opt/moonshelf /opt/moonshelf/data
sudo chmod 700 /opt/moonshelf/data
sudo cp -r backend /opt/moonshelf/
sudo install -d -m 755 /var/www/moonshelf
sudo install -m 644 frontend/*.html frontend/*.js frontend/*.css frontend/*.svg /var/www/moonshelf/
sudo test -f /opt/moonshelf/.env || sudo install -m 600 -o moonshelf -g moonshelf .env.example /opt/moonshelf/.env
sudoedit /opt/moonshelf/.env
sudo install -m 644 deploy/moonshelf.service /etc/systemd/system/moonshelf.service
sudo install -m 644 deploy/nginx.conf /etc/nginx/conf.d/moonshelf.conf
sudoedit /etc/nginx/conf.d/moonshelf.conf
cd /opt/moonshelf
sudo -u moonshelf python3 -m venv .venv
sudo -u moonshelf .venv/bin/python -m pip install -r backend/requirements.txt
sudo -u moonshelf .venv/bin/python -m backend.storage
sudo systemctl daemon-reload
sudo systemctl enable --now moonshelf
sudo nginx -t && sudo systemctl reload nginx
curl http://127.0.0.1:6174/api/health
~~~

执行 sudoedit 时，把 PUBLIC_URL 改为实际 HTTPS 站点地址，Nginx 中同步替换示例域名和证书路径。Nginx 仅发布前端静态文件，不能把项目根目录设为网站根目录。检查服务用 sudo systemctl status moonshelf 和 sudo journalctl -u moonshelf -n 100。公网无需暴露 6174。

## 6. 数据和备份

- 设置 → 导出收藏支持 JSON、Markdown、书签 HTML、CSV。JSON 包含正文和笔记，可重新导入，其他格式适于阅读或迁移。导出文件不含 OAuth 凭据，但可能含私人资料和原始链接。
- 完整迁移请先停止后端，再备份整个 data 目录及 .env。数据库为 data/shelf.sqlite，授权密钥为 data/vault.key。数据库里的正文、链接和笔记按普通文本保存，保护好服务器目录和备份。丢失授权密钥会影响已有连接。
- 仅需清理登录会话时可重置本地账号。勿提交真实配置、数据库、私钥、导出内容或浏览器会话。

## 7. 验证与预览

~~~bash
python -m unittest discover -s tests -v
python tests/smoke.py
node tests/test_frontend.js
python tools/preview.py MoonShelf-preview.html
~~~

测试采用临时目录，外站响应使用模拟数据。smoke.py 会启动两个本地进程并验证重启后读取。前端逻辑测试使用 Node 18+，实际运行无需 Node。最后一行生成内嵌示例的离线预览，刷新后清空本次改动。真实授权、批量读取和浏览器扩展需要正式版以及相应平台账号。

首次使用建议选一个小目录，核对数量、原文打开、快照和重复导入后再扩大范围。浏览器图标来自 Lucide，许可见 THIRD-PARTY-NOTICES.md。本项目的插图为内置矢量图。
