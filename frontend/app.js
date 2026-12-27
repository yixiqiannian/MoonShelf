'use strict'
const $ = s=>document.querySelector(s)
const $$ = s=>Array.from(document.querySelectorAll(s))
const E = v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const I=(name,size=17,fill='none')=>'<svg aria-hidden="true" viewBox="0 0 24 24" width="'+size+'" height="'+size+'" fill="'+fill+'" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+(icons[name]||'')+'</svg>'
const brand='<span class="brand"><img src="mark.svg" width="28" height="28" alt="">MoonShelf</span>'
const navs={all:['Library','全部收藏'],personal:['BookmarkCheck','个人收藏'],star:['Star','特别收藏'],later:['Bookmark','稍后阅读'],recent:['Clock3','最近访问'],sources:['Plug','数据源'],trash:['Trash2','回收站']}
const isDemo=!!window.shelfPreview
let pref={}
try{pref=JSON.parse(localStorage.getItem('ms-settings')||'{}')||{}}catch{}
const initialHash=location.hash.replace('#','')
const state={user:null,page:(initialHash==='sources'||navs[initialHash]||providerNames[initialHash])?initialHash:'all',items:[],folders:[],q:'',matches:[],sort:pref.sort||'created',mode:pref.mode||'grid',filter:'',folder:'',tag:'',remote:{},modal:'',busy:false,selecting:false,selected:new Set()}
function preferences(){
 try{localStorage.setItem('ms-settings',JSON.stringify({sort:state.sort,mode:state.mode}))}catch{}
}
function notify(message){
 const el=document.createElement('div')
 el.className='notice'
 el.textContent=message
 $('#alerts').append(el)
 setTimeout(()=>el.remove(),4000)
}
function safeUrl(str){
 try{const loc=new URL(str); if(['https:','http:'].includes(loc.protocol)&&!loc.username&&!loc.password)return loc.href}catch{}
 return ''
}
function tags(item){return (item.tags||'').split(/[,，]/).map(s=>s.trim()).filter(Boolean)}
function folderParts(item){return (item.folder||'').split('\n').map(s=>s.trim()).filter(Boolean)}
// Local folders live in the item's `folders` array when present; the backend may also
// fold them into `folder` (newline separated) for personal bookmarks, so treat those as local too.
function localFolders(item){
 if(!item)return []
 if(Array.isArray(item.folders))return [...new Set(item.folders.map(s=>String(s).trim()).filter(Boolean))]
 return item.source==='personal'?folderParts(item):[]
}
function originalFolders(item){const local=localFolders(item);return folderParts(item).filter(f=>!local.includes(f))}
function mergeFolders(item,names=[]){return {...item,folders:[...new Set([...localFolders(item),...names.map(s=>String(s).trim()).filter(Boolean)])]}}
function sourceFolders(source){
 const out=new Set()
 for(const f of state.folders)if(f&&f.source===source&&f.name)out.add(String(f.name).trim())
 for(const x of state.items)if(x.source===source){localFolders(x).forEach(f=>out.add(f));folderParts(x).forEach(f=>out.add(f))}
 return [...out].filter(Boolean).sort((a,b)=>a.localeCompare(b,'zh-CN'))
}
function folderPicker(source,selected=[]){
 const picked=new Set(selected)
 const list=sourceFolders(source)
 return '<div class="folderpick" data-source="'+E(source)+'"><div class="folderchips">'+
  (list.length?list.map(n=>'<label class="fchip'+(picked.has(n)?' on':'')+'"><input type="checkbox" class="folder-check" value="'+E(n)+'"'+(picked.has(n)?' checked':'')+'><span>'+E(n)+'</span></label>').join(''):'<span class="hint">还没有文件夹，可在下方新建</span>')+
  '</div><div class="newfolder"><input class="newfolder-name" maxlength="2048" placeholder="新建文件夹，例如：待读" aria-label="新建文件夹名称"><button type="button" class="btn" data-action="newFolder" data-val="'+E(source)+'">'+I('Plus',15)+'<span>新建</span></button></div></div>'
}
function pickedFolders(root,source){
 if(!root||typeof root.querySelectorAll!=='function')return []
 const src=String(source).replace(/[^a-z0-9_-]/gi,'')
 return Array.from(root.querySelectorAll('.folderpick[data-source="'+src+'"] .folder-check')).filter(c=>c.checked).map(c=>c.value)
}
function listTags(){
 return [...new Set(state.items.filter(x=>!x.trash).flatMap(tags))]
}
function color(t){
 const types={'技术':0,'云原生':0,'效率':1,'阅读':1,'旅行':2,'生活':2,'运维':3,'设计':3,'AI':4,'开发':0,'灵感':5}
 return types[t]??(t.charCodeAt(0)||0)%6
}
function label(t){return '<button class="tag t'+color(t)+'" data-action="tag" data-val="'+E(t)+'">'+E(t)+'</button>'}
function day(t){
 const d=new Date(t*1000), a=new Date(), b=new Date(a.getFullYear(),a.getMonth(),a.getDate())
 let diff=(b-new Date(d.getFullYear(),d.getMonth(),d.getDate()))/86400000
 if(diff===0)return '今天'
 if(diff===1)return '昨天'
 if(diff>0&&diff<7)return Math.round(diff)+' 天前'
 return (a.getFullYear()===d.getFullYear()?'':d.getFullYear()+' 年 ')+(d.getMonth()+1)+' 月 '+d.getDate()+' 日'
}
async function api(endpoint,method='GET',body){
 if(isDemo) return window.shelfPreview(endpoint,method,body)
 const opts={method,credentials:'same-origin',headers:{'X-MoonShelf':'1'}}
 if(body!==undefined){
   opts.headers['Content-Type']='application/json'
   opts.body=JSON.stringify(body)
 }
 let res
 try{res=await fetch('/api/'+endpoint,opts)}catch{throw Error('网络不可用，请检查后端服务')}
 if(res.status===401 && endpoint!=='login'){
  state.items=[];state.user=null;state.remote={};staging=[];feed=null;closeModal();loginScreen()
 }
 const result=await res.json().catch(()=>null)
 if(!res.ok||!result)throw Error(result?.detail||'服务暂时无法连接，请检查后端进程')
 return result
}
function loginScreen(){
 const demo=isDemo?'<p class="hint">预览中不会验证或保存账号密码</p>':''
 $('#app').innerHTML='<main class="login"><div class="loginbox">'+brand+
 '<div class="loginart">'+illustration(0,'login')+'</div><h1>登录收藏库</h1><p>欢迎回来，继续整理你的收藏。</p>'+
 '<form id="loginform"><label>账号<input name="username" autocomplete="username" placeholder="请输入账号" maxlength="60" required></label><label>密码<div class="password"><input name="password" type="password" autocomplete="current-password" placeholder="请输入密码" maxlength="256" required>'+iconBtn('eye','显示或隐藏密码','Eye')+'</div></label>'+
 '<label class="tick"><input type="checkbox" name="remember" checked>记住此设备 '+Number(state.days||60)+' 天</label><div id="error" role="alert"></div><button class="primary wide">登录 '+I('ArrowRight')+'</button>'+demo+'</form>'+
 '<small>'+I('LockKeyhole',13)+' 私人空间 · 仅限本人访问</small></div></main>'
}
function iconBtn(action,title,icon,val='',active=false,cl=''){
 return '<button type="button" class="iconbtn'+(active?' on':'')+(cl?' '+cl:'')+'" data-action="'+action+'" data-val="'+E(val)+'" aria-label="'+E(title)+'" title="'+E(title)+'">'+I(icon,17,active?'currentColor':'none')+'</button>'
}
function button(action,text,icon='',cl='',val='',off=false){
 return '<button type="button" class="btn '+cl+'" data-action="'+action+'" data-val="'+E(val)+'"'+(off?' disabled':'')+'>'+(icon?I(icon):'')+'<span>'+E(text)+'</span></button>'
}
function currentName(){return state.tag||providerNames[state.page]||navs[state.page]?.[1]||'全部收藏'}
function navLine(key,icon,title,count,action='nav'){
 const active=action==='tag'?state.tag===key:state.page===key&&!state.tag
 return '<button class="navline '+(active?'active':'')+'" data-action="'+action+'" data-val="'+E(key)+'">'+icon+'<span>'+E(title)+'</span>'+(count==null?'':'<small>'+count+'</small>')+'</button>'
}
function sidebar(){
 const live=state.items.filter(x=>!x.trash)
 const count=k=>({all:live.length,star:live.filter(x=>x.star).length,later:live.filter(x=>x.later).length,personal:live.filter(x=>x.source==='personal').length,trash:state.items.length-live.length})[k]
 const nav=k=>navLine(k,I(navs[k][0],18),navs[k][1],count(k))
 const ps=Object.keys(providerNames).filter(k=>k!=='personal'&&(k!=='web'||live.some(x=>x.source===k)))
 return '<aside><div class="brandrow">'+brand+iconBtn('hide','折叠侧栏','PanelLeftClose')+'</div>'+
 '<button data-action="search" class="searchbtn">'+I('Search',17)+'搜索收藏<kbd>Ctrl K</kbd></button>'+
 '<nav>'+['all','personal','star','later','recent'].map(nav).join('')+
 '<div class="grouphead">来源</div>'+ps.map(k=>navLine(k,providerIcon(k),providerNames[k],live.filter(x=>x.source===k).length)).join('')+
 (listTags().length?'<div class="grouphead">标签</div><div class="tags side-tags">'+listTags().map(t=>'<button class="side-tag '+(state.tag===t?'selected':'')+'" data-action="tag" data-val="'+E(t)+'"><i class="dot t'+color(t)+'"></i>'+E(t)+'</button>').join('')+'</div>':'')+
 '</nav><div class="footnav">'+nav('sources')+nav('trash')+'<button class="account" data-action="account"><span class="avatar">'+E(state.user[0].toUpperCase())+'</span><span>'+E(state.user)+'<small>'+(isDemo?'示例工作区':'个人工作区')+'</small></span>'+I('ChevronsUpDown',16)+'</button></div></aside>'
}
const helpBtn=''
function render(){
 if(!state.user)return loginScreen()
 const name=currentName()
 $('#app').innerHTML='<div class="shell">'+sidebar()+'<div class="backdrop" data-action="hide"></div><main class="main"><header>'+iconBtn('hide','展开侧栏','PanelLeft')+'<span class="crumb">'+I('Folder',16)+'个人空间 '+I('ChevronRight',14)+'</span><span class="crumbname">'+E(name)+'</span><span class="flex"></span>'+(isDemo?'<span class="demo-pill">离线预览</span>':'')+iconBtn('search','搜索收藏 (Ctrl K)','Search')+iconBtn('random','随机回顾','Shuffle')+iconBtn('export','导出收藏','Download')+iconBtn('account','设置','Settings')+'</header><div class="content"><div class="heading"><h1>'+E(name)+'</h1><span id="total"></span><div class="flex"></div>'+(state.page==='trash'?'':button('import','批量导入','Upload')+button('add',state.page==='personal'?'添加个人收藏':'添加收藏','Plus','primary'))+'</div><div id="mainarea"></div></div></main></div>'
 document.title=name+' · MoonShelf'
 draw()
}
function filtered(){
 let out=state.items.filter(x=>{
   if(state.page==='trash')return x.trash
   if(x.trash)return false
   if(state.tag&&!tags(x).includes(state.tag))return false
   if(state.page==='all')return true
   if(state.page==='recent')return x.visited
   if(['star','later'].includes(state.page))return x[state.page]
   return x.source===state.page
 })
 const term=state.q.toLowerCase().trim()
 if(term)out=out.filter(x=>[x.title,x.url,x.author,x.note,x.folder,localFolders(x).join(' '),x.tags,providerNames[x.source]].join(' ').toLowerCase().includes(term)||state.matches.includes(x.id))
 if(state.filter)out=out.filter(x=>state.filter==='snapshot'?x.body_length>0:state.filter==='later'?x.later:state.filter==='star'?x.star:x.source===state.filter)
 if(state.folder)out=out.filter(x=>folderParts(x).some(f=>f===state.folder||f.startsWith(state.folder+'/'))||localFolders(x).includes(state.folder))
 let key=state.page==='recent'?'visited':state.sort
 return out.sort((a,b)=>key==='name'?a.title.localeCompare(b.title,'zh-CN'):key==='oldest'?a.created-b.created||a.id-b.id:b[key]-a[key]||b.id-a.id)
}
function cover(x){
 const c=safeUrl(x.cover)
 const artwork=x.art??({bili:0,baidu:2,feishu:3,wechat:1,web:5,personal:4}[x.source]??0)
 const approved=c&&/(^|\.)(hdslb\.com|biliimg\.com|qpic\.cn)$/.test(new URL(c).hostname)
 return '<div class="cover">'+illustration(artwork,x.id)+(approved?'<img src="'+E(c)+'" loading="lazy" referrerpolicy="no-referrer" alt="">':'')+'</div>'
}
function card(x){
 const mark=x.star?'取消特别收藏':'特别收藏'
 const labels=tags(x)
 const local=localFolders(x)
 const folder=local[0]||originalFolders(x)[0]
 const source=providerNames[x.source]||'网页'
 const folderChip=local.length?'<span class="folder local" title="本地文件夹：'+E(local.join('、'))+'">'+I('Folder',13)+E(local.slice(0,2).join('、')+(local.length>2?' +'+(local.length-2):''))+'</span>':folder?'<span class="folder">'+I('Folder',13)+E(folder)+'</span>':''
 const bottom=labels.length?labels.slice(0,local.length?2:3).map(label).join('')+(local.length?folderChip:''):folderChip
 const picked=state.selected.has(x.id)
 const pick=state.selecting?'<label class="pick" data-action="pick" data-val="'+x.id+'"><input type="checkbox" tabindex="-1" aria-label="选择这条收藏"'+(picked?' checked':'')+'></label>':''
 return '<article'+(picked?' class="picked"':'')+' data-action="detail" data-val="'+x.id+'" tabindex="0" aria-label="'+E(x.title)+'">'+pick+cover(x)+
 '<div class="cardtext"><div class="meta">'+providerIcon(x.source,16)+'<span>'+source+'</span><i></i><time>'+day(state.page==='recent'?x.visited:x.created)+'</time>'+
 '<span class="flex"></span>'+(x.trash?iconBtn('restore','还原','ArchiveRestore',x.id):iconBtn('star',mark,'Star',x.id,!!x.star))+'</div>'+
 '<h3 title="'+E(x.title)+'">'+E(x.title)+'</h3>'+
 '<div class="cardfoot"><div class="tags">'+bottom+'</div><span class="flex"></span>'+
 (x.trash?iconBtn('purge','彻底删除','Trash2',x.id,false,'dangerbtn'):iconBtn('trash','移到回收站','Trash2',x.id,false,'dangerbtn')+iconBtn('later',x.later?'取消稍后阅读':'稍后阅读','Bookmark',x.id,!!x.later))+'</div></div></article>'
}
const sorts={created:'最近添加',oldest:'最早添加',updated:'最近更新',name:'按标题'}
function folderBar(){
 const source=state.page
 if(!providerNames[source])return ''
 const list=sourceFolders(source)
 return '<div class="folderbar"><span class="folderbar-label">'+I('Folder',15)+'文件夹</span>'+
  (list.length?list.map(n=>'<button type="button" class="fchip'+(state.folder===n?' on':'')+'" data-action="folder" data-val="'+E(n)+'" title="筛选文件夹：'+E(n)+'">'+E(n)+'</button>').join(''):'<span class="hint">暂无文件夹</span>')+
  button('newFolderPrompt','新建文件夹','Plus','plain',''+source)+'</div>'
}
function personalComposer(){
 return '<form id="personalform" class="composer"><div class="composerhead">'+I('BookmarkCheck',18)+'<strong>添加个人收藏</strong><span class="hint">收藏任意 http(s) 网页链接，标题、标签和笔记都可选填</span></div>'+
  '<div class="pair">'+field('链接','url','','https://…','required type="url" maxlength="4096"')+field('标题（可选）','title','','留空时使用链接','maxlength="500"')+'</div>'+
  '<div class="pair">'+field('标签（可选）','tags',state.tag,'多个标签用逗号隔开','maxlength="512"')+field('笔记（可选）','note','','为什么想保存它？','maxlength="20000"')+'</div>'+
  '<div class="composerfold"><span class="fieldlabel">本地文件夹（可选，可多选）</span>'+folderPicker('personal')+'</div>'+
  '<div class="formfoot"><span class="flex"></span><button class="btn primary" type="submit">'+I('Plus')+'<span>收藏</span></button></div></form>'
}
function selBarInner(f){
 const ids=f.filter(x=>state.selected.has(x.id))
 const n=ids.length, allOn=f.length>0&&n===f.length
 return '<span class="selcount">已选 '+n+' 项</span><span class="flex"></span>'+
  button('selectAll',allOn?'取消全选':'全选','CheckCheck','plain','',!f.length)+
  (state.page==='trash'?button('batchRestore','还原 '+n+' 条','ArchiveRestore','plain','',!n):button('batchDelete','移到回收站 '+n+' 条','Trash2','danger','',!n))+
  button('selectMode','退出多选','X','plain')
}
function selBar(f){return '<div class="selbar" id="selbar">'+selBarInner(f)+'</div>'}
function updateSelBar(){const bar=$('#selbar'); if(bar&&state.selecting)bar.innerHTML=selBarInner(filtered())}
function draw(){
 if(state.page==='sources')return sourcesView()
 const tab=(id,icon,title)=>button('mode',title,icon,'tab '+(state.mode===id?'selected':''),id)
 const f=filtered()
 $('#total').textContent=f.length
 const active=[state.q&&'搜索 “'+state.q+'”',state.folder&&'文件夹 · '+state.folder,state.filter&&({snapshot:'已存正文',later:'稍后阅读',star:'特别收藏'}[state.filter]||providerNames[state.filter])].filter(Boolean)
 $('#mainarea').innerHTML=(state.page==='personal'?personalComposer():'')+folderBar()+
 '<div class="toolbar">'+tab('grid','LayoutGrid','卡片视图')+tab('list','List','列表视图')+'<div class="flex"></div>'+
 button('selectMode',state.selecting?'退出多选':'多选',state.selecting?'X':'CheckCheck','plain '+(state.selecting?'picked':''))+
 button('filter','筛选','SlidersHorizontal','plain '+(state.folder||state.filter?'picked':''))+
 (state.page==='recent'?'':button('sort',sorts[state.sort],'ArrowDownWideNarrow','plain'))+'</div>'+
 (state.selecting?selBar(f):'')+
 (active.length?'<div class="chips">'+active.map(v=>'<span>'+E(v)+'</span>').join('')+button('clear','清除','X','plain')+'</div>':'')+
 (f.length?'<div class="cards '+(state.mode==='list'?'list':'')+'"></div><div class="more"></div>':empty(active.length))
 if(f.length)appendCards(f,0)
}
function appendCards(items,start){
 $('.cards').insertAdjacentHTML('beforeend',items.slice(start,start+48).map(card).join(''))
 $('.more').innerHTML=items.length>start+48?button('more','加载更多','ChevronDown','',''+(start+48)):''
}
function empty(filtering){
 let title=filtering?'没有匹配的收藏':({trash:'回收站是空的',recent:'还没有浏览记录',star:'还没有特别收藏',later:'稍后阅读列表为空',personal:'还没有个人收藏'}[state.page]||'把第一条收藏放进来')
 let desc=filtering?'换个关键词，或清除筛选条件。':({trash:'移到回收站的条目可以在这里恢复。',recent:'打开收藏详情后，就能从这里快速找回。',star:'点击卡片上的星标，即可在这里找到它。',later:'点击卡片上的书签，留到稍后再读。',personal:'在上方粘贴任意网页链接，就能收藏到这里；标题、标签、笔记都可以以后再补充。'}[state.page]||'粘贴链接、导入文件，或者从你常用的平台批量收藏。')
 return '<section class="empty"><div class="emptyart">'+illustration(0,1)+'</div><h2>'+title+'</h2><p>'+desc+'</p>'+(filtering?button('clear','清除筛选','X'):state.page==='all'?button('import','选择导入方式','FolderInput'):state.page==='personal'?'':button('nav','查看全部收藏','Library','','all'))+'</section>'
}
function clearQuery(){Object.assign(state,{filter:'',folder:'',q:'',matches:[]})}
async function navigate(key,tag=''){
 state.page=key;state.tag=tag;clearQuery();state.selecting=false;state.selected.clear()
 document.body.classList.remove('mobileopen')
 closeModal()
 if(key==='sources')state.remote=await api('sources')
 render()
 window.scrollTo(0,0)
}
function modal(title,contents,cls='',kind='default'){
 state.modal=kind
 $('#overlay').innerHTML='<div class="shade"><section class="dialog '+cls+'" role="dialog" aria-modal="true" aria-label="'+E(title)+'"><div class="dialogtop"><h2>'+E(title)+'</h2>'+iconBtn('close','关闭','X')+'</div>'+contents+'</section></div>'
 document.body.classList.add('modalopen')
 $('.dialog input[autofocus], .dialog textarea[autofocus]')?.focus()
}
function closeModal(){
 state.modal=''
 $('#overlay').innerHTML=''
 document.body.classList.remove('modalopen')
}
function field(label,name,value='',placeholder='',extra=''){
 return '<label>'+label+'<input name="'+name+'" value="'+E(value)+'" placeholder="'+E(placeholder)+'" '+extra+'></label>'
}
function area(title,name,value,rows=3,extra=''){
 return '<label>'+title+'<textarea name="'+name+'" rows="'+rows+'" '+extra+'>'+E(value)+'</textarea></label>'
}
function submit(label,actions=''){
 return '<div class="formfoot">'+actions+'<span class="flex"></span>'+button('close','取消','','plain')+'<button class="primary btn" type="submit">'+label+'</button></div>'
}
function showEditor(x={}){
 const editing=!!x.id
 const personal=x.source==='personal'
 const source=personal?'personal':(x.source||(x.url?sourceOf(x.url):'web'))
 const folderArea=personal?'':'<label>所属目录（原平台目录）<textarea name="folder" rows="1" placeholder="多层目录以 / 分隔，多个目录用换行" maxlength="2048">'+E(x.folder||'')+'</textarea></label>'
 modal(editing?'编辑收藏':(personal?'添加个人收藏':'添加收藏'),'<form id="editor" data-id="'+(x.id||'')+'" data-source="'+E(source)+'"'+(personal?' data-personal="1"':'')+'>'+
 (editing?'':field('原文链接','url',x.url||'','https://…','required type="url" autofocus maxlength="4096"'))+
 field('标题','title',x.title,'留空时使用链接或读取到的标题','maxlength="500" '+(editing?'required autofocus':''))+
 '<div class="pair">'+field('标签','tags',x.tags||state.tag,'多个标签用逗号隔开','maxlength="512"')+(personal?'':field('作者 / 发布者','author',x.author,'可选','maxlength="180"'))+'</div>'+
 folderArea+
 ((editing||personal)?'<div class="composerfold"><span class="fieldlabel">本地文件夹（可多选，不会改动原平台目录）</span>'+folderPicker(source,localFolders(x))+'</div>':'')+
 area('个人笔记','note',x.note||'',3,'placeholder="为什么想保存它？" maxlength="20000"')+
 (!editing&&!personal&&!['bili','baidu'].includes(x.source)?'<details '+(x.source==='feishu'&&!x.url?'open':'')+'><summary>正文快照</summary>'+area('纯文本','body',x.body||'',6,'maxlength="500000"')+'</details>':'')+
 (!editing&&!personal?'<label class="tick"><input type="checkbox" name="fetch" checked> 尝试读取微信文章和已授权的飞书文档正文</label>':'')+
 submit(editing?'保存修改':(personal?'保存到个人收藏':'保存收藏'))+'</form>')
}
async function detail(id,visit=true){
 const x=await api('entries/'+id)
 if(visit&&!x.trash){
  await api('entries/'+id,'PATCH',{visited:1})
  const ref=state.items.find(y=>y.id===Number(id))
  if(ref)ref.visited=Date.now()/1000
 }
 const url=safeUrl(x.url)
 const action=x.trash?button('restore','还原','ArchiveRestore','',id)+button('purge','彻底删除','Trash2','danger',id):
 iconBtn('star',x.star?'取消特别收藏':'特别收藏','Star',id,!!x.star)+iconBtn('later',x.later?'取消稍后阅读':'稍后阅读','Bookmark',id,!!x.later)+
 iconBtn('edit','编辑','Pencil',id)+iconBtn('trash','移到回收站','Trash2',id)
 modal('收藏详情','<div class="reader">'+cover(x)+'<div class="readbody"><div class="meta">'+providerIcon(x.source)+'<span>'+E(providerNames[x.source])+'</span><i></i>'+day(x.created)+'<span class="flex"></span>'+action+'</div><h2>'+E(x.title)+'</h2>'+
 (x.author?'<p>'+E(x.author)+'</p>':'')+'<div class="tags">'+tags(x).map(label).join('')+'</div>'+
 folderParts(x).filter(f=>!localFolders(x).includes(f)).map(f=>'<p class="path">'+I('Folder',15)+E(f)+'</p>').join('')+
 (localFolders(x).length?'<h4>本地文件夹</h4><div class="foldlist">'+localFolders(x).map(f=>'<span class="fchip on">'+I('Folder',13)+E(f)+'</span>').join('')+'</div>':'')+
 (url?'<div class="openurl"><a class="btn primary" target="_blank" rel="noopener noreferrer" href="'+E(url)+'">'+I('ArrowUpRight')+(x.source==='baidu'&&x.folder?'打开所在目录':'打开原文')+'</a>'+button('copy','复制链接','Copy','',url)+'</div>':'')+
 (x.note?'<h4>个人笔记</h4><div class="note">'+E(x.note)+'</div>':'')+
 (x.body?'<h4>正文快照</h4><div class="snapshot">'+E(x.body)+'</div>':'')+
 (!x.trash&&url&&['wechat','feishu'].includes(x.source)?button('refreshBody',x.body?'刷新正文':'获取正文','RefreshCw','',x.id):'')+'</div></div>','drawer','reader')
}
async function loadFolders(){
 try{const r=await api('folders');state.folders=Array.isArray(r?.folders)?r.folders.filter(f=>f&&f.source&&f.name).map(f=>({source:String(f.source),name:String(f.name)})):[]}catch{state.folders=[]}
}
async function reload(){state.items=await api('entries'); await loadFolders(); if(state.page==='sources')state.remote=await api('sources');render()}
async function modify(id,patch,keepOpen=false){
 await api('entries/'+id,'PATCH',patch)
 const y=state.items.find(x=>x.id===Number(id))
 if(y)Object.assign(y,patch,{updated:Math.floor(Date.now()/1000)})
 const reader=state.modal==='reader'
 if(!keepOpen)closeModal()
 render()
 if(reader&&keepOpen)await detail(id,false)
}
function account(){
 modal('个人设置','<div class="profile"><span class="avatar">'+E(state.user[0].toUpperCase())+'</span><strong>'+E(state.user)+'</strong><span class="flex"></span>单人工作区</div>'+
 '<p class="hint">'+(isDemo?'这是使用示例数据的独立预览。修改仅在当前页面生效，请勿输入真实账号或私人信息。':'勾选记住此设备后，登录有效期为 '+state.days+' 天。设置新密码后所有设备都需要重新登录。')+'</p>'+
 '<div class="actions">'+button('nav','管理数据源','Plug','','sources')+button('export','导出全部收藏','Download')+(isDemo?button('reset','重置示例','RotateCcw'):button('logout','退出登录','LogOut','danger'))+'</div>')
}
function filterPanel(){
 const folders=new Set()
 state.items.filter(x=>!x.trash&&(!providerNames[state.page]||state.page===x.source)).flatMap(x=>[...folderParts(x),...localFolders(x)]).forEach(f=>{
   const path=f.split('/')
   for(let i=1;i<=path.length;i++){const v=path.slice(0,i).join('/');if(v)folders.add(v)}
 })
 for(const f of state.folders)if(f&&f.name&&(!providerNames[state.page]||state.page===f.source))folders.add(f.name)
 const filter={...providerNames,snapshot:'已存正文',later:'稍后阅读',star:'特别收藏'}
 const options=(entries,key)=>entries.map(([k,v])=>'<option value="'+E(k)+'" '+(key===k?'selected':'')+'>'+E(v)+'</option>').join('')
 modal('筛选收藏','<form id="filters"><label>平台或状态<select name="filter"><option value="">全部</option>'+options(Object.entries(filter),state.filter)+'</select></label><label>来源目录或本地文件夹（包含子目录）<select name="folder"><option value="">不限目录</option>'+options([...folders].sort().map(v=>[v,v]),state.folder)+'</select></label>'+submit('应用筛选',button('clear','重置','','plain'))+'</form>','compact')
}
async function act(action,v,el){
 const id=Number(v)
 const item=state.items.find(x=>x.id===id)
 switch(action){
 case 'nav':return navigate(v)
 case 'tag':return navigate('all',v)
 case 'account':return account()
 case 'hide':return document.body.classList.toggle(matchMedia('(max-width: 850px)').matches?'mobileopen':'collapsed')
 case 'close':return closeModal()
 case 'eye':{let f=$('[name=password]');f.type=f.type==='text'?'password':'text';break}
 case 'mode':state.mode=v;preferences();draw();break
 case 'clear':clearQuery();closeModal();draw();break
 case 'more':appendCards(filtered(),id);break
 case 'folder':state.folder=state.folder===v?'':v;state.selected.clear();draw();break
 case 'newFolder':{const wrap=el&&typeof el.closest==='function'?el.closest('.folderpick'):null;const input=wrap&&wrap.querySelector?wrap.querySelector('.newfolder-name'):null;return createFolder(v,input?input.value:'',wrap)}
 case 'newFolderPrompt':return folderPrompt(v)
 case 'selectMode':state.selecting=!state.selecting;state.selected.clear();draw();break
 case 'selectAll':{const f=filtered();const all=f.length>0&&f.every(x=>state.selected.has(x.id));f.forEach(x=>all?state.selected.delete(x.id):state.selected.add(x.id));draw();break}
 case 'pick':return pickItem(id,el)
 case 'batchDelete':{const ids=selectedIds();if(!ids.length)return notify('请先选择要删除的收藏');return modal('移到回收站？','<p>将选中的 <strong>'+ids.length+'</strong> 条收藏移到回收站，之后可以在回收站里还原。</p><div class="formfoot">'+button('close','取消','','plain')+'<button type="button" class="btn danger" data-action="batchTrash">'+I('Trash2')+'<span>确认删除 '+ids.length+' 条</span></button></div>','compact')}
 case 'batchTrash':{const ids=selectedIds();if(!ids.length)return notify('请先选择要删除的收藏');for(const i of ids)await api('entries/'+i,'PATCH',{trash:true});state.selected.clear();state.selecting=false;closeModal();await reload();return notify('已移入回收站 '+ids.length+' 条')}
 case 'batchRestore':{const ids=selectedIds();if(!ids.length)return notify('请先选择要还原的收藏');return modal('还原收藏？','<p>将选中的 <strong>'+ids.length+'</strong> 条收藏从回收站还原到原来的列表。</p><div class="formfoot">'+button('close','取消','','plain')+'<button type="button" class="btn" data-action="batchRestoreGo">'+I('ArchiveRestore')+'<span>确认还原 '+ids.length+' 条</span></button></div>','compact')}
 case 'batchRestoreGo':{const ids=selectedIds();if(!ids.length)return notify('请先选择要还原的收藏');for(const i of ids)await api('entries/'+i,'PATCH',{trash:false});state.selected.clear();state.selecting=false;closeModal();await reload();return notify('已还原 '+ids.length+' 条')}
 case 'search':return modal('搜索全部收藏','<form id="searchform">'+field('关键词','q',state.q,'标题、标签、正文、笔记或网址','autofocus maxlength="150"')+submit('搜索')+'</form>','compact')
 case 'filter':return filterPanel()
 case 'sort':return modal('排序方式','<div class="choices">'+Object.entries(sorts).map(([key,title])=>button('order',title,key===state.sort?'Check':'ArrowUpDown',key===state.sort?'picked':'',key)).join('')+'</div>','compact')
 case 'order':state.sort=v;preferences();closeModal();draw();break
 case 'star':case 'later':return modify(id,{[action]:!item[action]},true)
 case 'trash':case 'restore':await modify(id,{trash:action==='trash'});return notify(action==='trash'?'已移到回收站':'已还原')
 case 'purge':return modal('彻底删除？','<p>将永久删除这条收藏及其正文快照，无法恢复。</p><div class="formfoot">'+button('close','取消')+button('destroy','确认删除','Trash2','danger',id)+'</div>','compact')
 case 'destroy':await api('entries/'+id,'DELETE');closeModal();return reload()
 case 'edit':return showEditor(await api('entries/'+id))
 case 'detail':if(state.selecting)return pickItem(id,el);return detail(id)
 case 'random':{const pool=state.items.filter(x=>!x.trash); if(!pool.length)return notify('还没有可回顾的收藏'); return detail(pool[Math.floor(Math.random()*pool.length)].id)}
 case 'add':return state.page==='personal'?showEditor({source:'personal',tags:state.tag}):showEditor()
 case 'copy':try{await navigator.clipboard.writeText(v);notify('链接已复制')}catch{window.prompt('复制链接',v)}break
 case 'export':return exportAll()
 case 'logout':await api('logout','POST',{});location.replace(location.pathname);break
 case 'reset':return location.reload()
 default:return handleImportAction(action,v,el)
 }
}
function selectedIds(){return filtered().filter(x=>state.selected.has(x.id)).map(x=>x.id)}
function pickItem(id,el){
 if(state.selected.has(id))state.selected.delete(id);else state.selected.add(id)
 const on=state.selected.has(id)
 const art=el&&typeof el.closest==='function'?el.closest('article'):null
 if(art){
  art.classList.toggle('picked',on)
  const cb=art.querySelector('.pick input')
  if(cb)cb.checked=on
 }
 updateSelBar()
}
async function createFolder(source,rawName,wrap){
 const name=String(rawName??'').trim()
 if(!name)throw Error('请输入文件夹名称')
 if(name.length>2048)throw Error('文件夹名称请控制在 2048 个字以内')
 if(/[\x00-\x1f\x7f]/.test(name))throw Error('文件夹名称不能包含控制字符')
 const saved=await api('folders','POST',{source,name})
 const rec={source:String(saved?.source||source),name:String(saved?.name||name)}
 if(!state.folders.some(f=>f.source===rec.source&&f.name===rec.name))state.folders.push(rec)
 const chips=wrap&&typeof wrap.querySelector==='function'?wrap.querySelector('.folderchips'):null
 if(chips){
  appendFolderOption(chips,rec.name,true)
  const input=wrap.querySelector('.newfolder-name'); if(input)input.value=''
 }
 notify('已新建文件夹「'+rec.name+'」')
 return rec
}
function appendFolderOption(chips,name,checked=false){
 if(!chips||typeof chips.querySelector!=='function')return
 const hint=chips.querySelector('.hint'); if(hint&&typeof hint.remove==='function')hint.remove()
 const existing=typeof chips.querySelectorAll==='function'?Array.from(chips.querySelectorAll('.folder-check')):[]
 if(existing.some(c=>c.value===name))return
 const label=document.createElement('label')
 label.className='fchip'+(checked?' on':'')
 label.innerHTML='<input type="checkbox" class="folder-check" value="'+E(name)+'"'+(checked?' checked':'')+'><span>'+E(name)+'</span>'
 chips.append(label)
}
function folderPrompt(source){
 const label=providerNames[source]||'本地'
 modal('新建文件夹 · '+label,'<form id="newfolderform" data-source="'+E(source)+'"><p class="hint">文件夹保存在「'+E(label)+'」下，导入、添加和编辑时都可以选择。</p>'+field('文件夹名称','nfname','','例如：待读、项目资料','autofocus required maxlength="2048"')+submit('新建文件夹')+'</form>','compact')
}
function appendFolderBarChip(rec){
 if(state.page!==rec.source)return
 const src=String(rec.source).replace(/[^a-z0-9_-]/gi,'')
 const bar=$('.folderbar')
 if(bar&&typeof bar.insertAdjacentHTML==='function'){
  const hint=bar.querySelector?bar.querySelector('.hint'):null
  if(hint&&typeof hint.remove==='function')hint.remove()
  const anchor=bar.querySelector?.('.folderbar-label')
  if(anchor)anchor.insertAdjacentHTML('afterend','<button type="button" class="fchip" data-action="folder" data-val="'+E(rec.name)+'">'+E(rec.name)+'</button>')
 }
 if(typeof document.querySelectorAll==='function'){
  for(const chips of document.querySelectorAll('.folderpick[data-source="'+src+'"] .folderchips'))appendFolderOption(chips,rec.name,false)
 }
}
async function submitForm(form,data){
 switch(form.id){
 case 'loginform':
   try{await api('login','POST',{...data,remember:!!data.remember});await init()}catch(e){if($('#error'))$('#error').textContent=e.message;else throw e}
   break
 case 'searchform':
   await navigate('all');state.q=data.q.trim()
   state.matches=state.q?await api('search?q='+encodeURIComponent(state.q)):[]
   draw();break
 case 'filters':Object.assign(state,data);closeModal();draw();break
 case 'newfolderform':{
   const rec=await createFolder(form.dataset.source||'personal',data.nfname||'',null)
   closeModal();appendFolderBarChip(rec)
   break
 }
 case 'personalform':{
   if(!safeUrl(data.url))throw Error('请输入有效的网址')
   const item={url:data.url,title:String(data.title||'').trim()||data.url,tags:tags(data).join(','),note:String(data.note||'').trim(),source:'personal',folders:pickedFolders(form,'personal')}
   const result=await api('import','POST',{items:[item]})
   notify(result.added?'已收藏到个人收藏':result.archived?'这条收藏在回收站里，可手动恢复':'已合并重复收藏')
   await reload()
   break
 }
 case 'editor':{
   const id=form.dataset.id,ds=form.dataset||{}
   const personal=ds.personal==='1'
   const source=personal?'personal':(ds.source||'web')
   data.tags=tags(data).join(',')
   data.folders=pickedFolders(form,source)
   if(id){delete data.fetch;await api('entries/'+id,'PATCH',data)}
   else{
     const fetched=data.fetch;delete data.fetch
     if(!safeUrl(data.url))throw Error('请输入有效的网址')
     if(personal){
       data.source='personal';data.title=String(data.title||'').trim()||data.url
       data.folders=pickedFolders(form,'personal')
     }else if(fetched&&!data.body){
       data=await enrich(data)
       if(!data.body&&['wechat','feishu'].includes(sourceOf(data.url)))notify('未能读取正文，先保存链接，可在详情里重试')
     }
     const result=await api('import','POST',{items:[data]})
     notify(result.added?(personal?'已收藏到个人收藏':'收藏成功'):result.archived?'这条收藏在回收站里，可手动恢复':'已合并重复收藏')
   }
   closeModal();await reload()
   if(id)await detail(id,false)
   else if(personal){if(state.page!=='personal')await navigate('personal')}
   else if(!['all',sourceOf(data.url)].includes(state.page)||state.q||state.filter||state.folder||state.tag)await navigate('all')
   break
 }
 default:await importForm(form,data)
 }
}
async function run(fn,element){
 if(element?.disabled)return
 if(element){element.disabled=true;element.classList.add('working')}
 try{await fn()}catch(err){notify(err.message||'操作失败，请稍后重试')}
 finally{if(element){element.disabled=false;element.classList.remove('working')}}
}
document.addEventListener('click',e=>{
 const target=e.target.closest('[data-action]')
 if(target){e.preventDefault();run(()=>act(target.dataset.action,target.dataset.val||'',target),target.matches('button')?target:null)}
 else if(e.target.matches('.shade')&&!state.busy)closeModal()
})
document.addEventListener('submit',e=>{
 e.preventDefault()
 const frm=e.target
 run(()=>submitForm(frm,Object.fromEntries(new FormData(frm))),frm.querySelector('button[type=submit],button.primary'))
})
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&!state.busy){closeModal();document.body.classList.remove('mobileopen')}
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&state.user){e.preventDefault();act('search')}
 if(e.target.matches?.('.newfolder-name')&&e.key==='Enter'){e.preventDefault();const btn=e.target.closest('.newfolder')?.querySelector('[data-action="newFolder"]');if(btn)btn.click();return}
 if(e.target.matches('article')&&(e.key==='Enter'||e.key===' ')){e.preventDefault();e.target.click()}
})
document.addEventListener('error',e=>{if(e.target.matches?.('.cover img'))e.target.remove()},true)
async function init(){
 const user=await api('me')
 state.user=user.name;state.days=user.days
 if(!state.user){
  loginScreen()
  if(!user.configured)$('#error').textContent='尚未创建本机账号，请在项目目录运行 python -m backend.storage'
  return
 }
 await reload()
 const auth=new URLSearchParams(location.search).get('auth')
 if(auth){notify(auth==='ok'?'授权成功':'授权失败，请检查配置并重试');history.replaceState(null,'',location.pathname+'#sources')}
}
init().catch(e=>{$('#app').innerHTML='<div class="empty"><h2>暂时无法连接</h2><p>'+E(e.message)+'</p><button class="btn" data-action="reset">重新连接</button></div>'})
