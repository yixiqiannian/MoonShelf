'use strict'
const $ = s=>document.querySelector(s)
const $$ = s=>Array.from(document.querySelectorAll(s))
const E = v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const I=(name,size=17,fill='none')=>'<svg aria-hidden="true" viewBox="0 0 24 24" width="'+size+'" height="'+size+'" fill="'+fill+'" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+(icons[name]||'')+'</svg>'
const brand='<span class="brand"><img src="mark.svg" width="28" height="28" alt="">MoonShelf</span>'
const navs={all:['Library','全部收藏'],star:['Star','特别收藏'],later:['Bookmark','稍后阅读'],recent:['Clock3','最近访问'],sources:['Plug','数据源'],trash:['Trash2','回收站']}
const isDemo=!!window.shelfPreview
let pref={}
try{pref=JSON.parse(localStorage.getItem('ms-settings')||'{}')||{}}catch{}
const state={user:null,page:location.hash==='#sources'?'sources':'all',items:[],q:'',matches:[],sort:pref.sort||'created',mode:pref.mode||'grid',filter:'',folder:'',tag:'',remote:{},modal:'',busy:false}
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
function folderParts(item){return (item.folder||'').split('\n').filter(Boolean)}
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
function iconBtn(action,title,icon,val='',active=false){
 return '<button type="button" class="iconbtn '+(active?'on':'')+'" data-action="'+action+'" data-val="'+E(val)+'" aria-label="'+E(title)+'" title="'+E(title)+'">'+I(icon,17,active?'currentColor':'none')+'</button>'
}
function button(action,text,icon='',cl='',val=''){
 return '<button type="button" class="btn '+cl+'" data-action="'+action+'" data-val="'+E(val)+'">'+(icon?I(icon):'')+'<span>'+E(text)+'</span></button>'
}
function currentName(){return state.tag||providerNames[state.page]||navs[state.page]?.[1]||'全部收藏'}
function navLine(key,icon,title,count,action='nav'){
 const active=action==='tag'?state.tag===key:state.page===key&&!state.tag
 return '<button class="navline '+(active?'active':'')+'" data-action="'+action+'" data-val="'+E(key)+'">'+icon+'<span>'+E(title)+'</span>'+(count==null?'':'<small>'+count+'</small>')+'</button>'
}
function sidebar(){
 const live=state.items.filter(x=>!x.trash)
 const count=k=>({all:live.length,star:live.filter(x=>x.star).length,later:live.filter(x=>x.later).length,trash:state.items.length-live.length})[k]
 const nav=k=>navLine(k,I(navs[k][0],18),navs[k][1],count(k))
 const ps=Object.keys(providerNames).filter(k=>k!=='web'||live.some(x=>x.source===k))
 return '<aside><div class="brandrow">'+brand+iconBtn('hide','折叠侧栏','PanelLeftClose')+'</div>'+
 '<button data-action="search" class="searchbtn">'+I('Search',17)+'搜索收藏<kbd>Ctrl K</kbd></button>'+
 '<nav>'+['all','star','later','recent'].map(nav).join('')+
 '<div class="grouphead">来源</div>'+ps.map(k=>navLine(k,providerIcon(k),providerNames[k],live.filter(x=>x.source===k).length)).join('')+
 (listTags().length?'<div class="grouphead">标签</div><div class="tags side-tags">'+listTags().map(t=>'<button class="side-tag '+(state.tag===t?'selected':'')+'" data-action="tag" data-val="'+E(t)+'"><i class="dot t'+color(t)+'"></i>'+E(t)+'</button>').join('')+'</div>':'')+
 '</nav><div class="footnav">'+nav('sources')+nav('trash')+'<button class="account" data-action="account"><span class="avatar">'+E(state.user[0].toUpperCase())+'</span><span>'+E(state.user)+'<small>'+(isDemo?'示例工作区':'个人工作区')+'</small></span>'+I('ChevronsUpDown',16)+'</button></div></aside>'
}
function render(){
 if(!state.user)return loginScreen()
 const name=currentName()
 $('#app').innerHTML='<div class="shell">'+sidebar()+'<div class="backdrop" data-action="hide"></div><main class="main"><header>'+iconBtn('hide','展开侧栏','PanelLeft')+'<span class="crumb">'+I('Folder',16)+'个人空间 '+I('ChevronRight',14)+'</span><span class="crumbname">'+E(name)+'</span><span class="flex"></span>'+(isDemo?'<span class="demo-pill">离线预览</span>':'')+iconBtn('search','搜索收藏 (Ctrl K)','Search')+iconBtn('random','随机回顾','Shuffle')+iconBtn('export','导出收藏','Download')+iconBtn('account','设置','Settings')+'</header><div class="content"><div class="heading"><h1>'+E(name)+'</h1><span id="total"></span><div class="flex"></div>'+(state.page==='trash'?'':button('import','批量导入','Upload')+button('add','添加收藏','Plus','primary'))+'</div><div id="mainarea"></div></div></main></div>'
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
 if(term)out=out.filter(x=>[x.title,x.url,x.author,x.note,x.folder,x.tags,providerNames[x.source]].join(' ').toLowerCase().includes(term)||state.matches.includes(x.id))
 if(state.filter)out=out.filter(x=>state.filter==='snapshot'?x.body_length>0:state.filter==='later'?x.later:state.filter==='star'?x.star:x.source===state.filter)
 if(state.folder)out=out.filter(x=>folderParts(x).some(f=>f===state.folder||f.startsWith(state.folder+'/')))
 let key=state.page==='recent'?'visited':state.sort
 return out.sort((a,b)=>key==='name'?a.title.localeCompare(b.title,'zh-CN'):key==='oldest'?a.created-b.created||a.id-b.id:b[key]-a[key]||b.id-a.id)
}
function cover(x){
 const c=safeUrl(x.cover)
 const artwork=x.art??({bili:0,baidu:2,feishu:3,wechat:1,web:5}[x.source]??0)
 const approved=c&&/(^|\.)(hdslb\.com|biliimg\.com|qpic\.cn)$/.test(new URL(c).hostname)
 return '<div class="cover">'+illustration(artwork,x.id)+(approved?'<img src="'+E(c)+'" loading="lazy" referrerpolicy="no-referrer" alt="">':'')+'</div>'
}
function card(x){
 const mark=x.star?'取消特别收藏':'特别收藏'
 const labels=tags(x)
 const folder=folderParts(x)[0]
 const source=providerNames[x.source]||'网页'
 const bottom=labels.length?labels.slice(0,3).map(label).join(''):folder?'<span class="folder">'+I('Folder',13)+E(folder)+'</span>':''
 return '<article data-action="detail" data-val="'+x.id+'" tabindex="0" aria-label="'+E(x.title)+'">'+cover(x)+
 '<div class="cardtext"><div class="meta">'+providerIcon(x.source,16)+'<span>'+source+'</span><i></i><time>'+day(state.page==='recent'?x.visited:x.created)+'</time>'+
 '<span class="flex"></span>'+(x.trash?iconBtn('restore','还原','ArchiveRestore',x.id):iconBtn('star',mark,'Star',x.id,!!x.star))+'</div>'+
 '<h3 title="'+E(x.title)+'">'+E(x.title)+'</h3>'+
 '<div class="cardfoot"><div class="tags">'+bottom+'</div><span class="flex"></span>'+
 (x.trash?iconBtn('purge','彻底删除','Trash2',x.id):iconBtn('later',x.later?'取消稍后阅读':'稍后阅读','Bookmark',x.id,!!x.later))+'</div></div></article>'
}
const sorts={created:'最近添加',oldest:'最早添加',updated:'最近更新',name:'按标题'}
function draw(){
 if(state.page==='sources')return sourcesView()
 const tab=(id,icon,title)=>button('mode',title,icon,'tab '+(state.mode===id?'selected':''),id)
 const f=filtered()
 $('#total').textContent=f.length
 const active=[state.q&&'搜索 “'+state.q+'”',state.folder&&'目录 · '+state.folder,state.filter&&({snapshot:'已存正文',later:'稍后阅读',star:'特别收藏'}[state.filter]||providerNames[state.filter])].filter(Boolean)
 $('#mainarea').innerHTML='<div class="toolbar">'+tab('grid','LayoutGrid','卡片视图')+tab('list','List','列表视图')+'<div class="flex"></div>'+
 button('filter','筛选','SlidersHorizontal','plain '+(state.folder||state.filter?'picked':''))+
 (state.page==='recent'?'':button('sort',sorts[state.sort],'ArrowDownWideNarrow','plain'))+'</div>'+
 (active.length?'<div class="chips">'+active.map(v=>'<span>'+E(v)+'</span>').join('')+button('clear','清除','X','plain')+'</div>':'')+
 (f.length?'<div class="cards '+(state.mode==='list'?'list':'')+'"></div><div class="more"></div>':empty(active.length))
 if(f.length)appendCards(f,0)
}
function appendCards(items,start){
 $('.cards').insertAdjacentHTML('beforeend',items.slice(start,start+48).map(card).join(''))
 $('.more').innerHTML=items.length>start+48?button('more','加载更多','ChevronDown','',''+(start+48)):''
}
function empty(filtering){
 let title=filtering?'没有匹配的收藏':({trash:'回收站是空的',recent:'还没有浏览记录',star:'还没有特别收藏',later:'稍后阅读列表为空'}[state.page]||'把第一条收藏放进来')
 let desc=filtering?'换个关键词，或清除筛选条件。':({trash:'移到回收站的条目可以在这里恢复。',recent:'打开收藏详情后，就能从这里快速找回。',star:'点击卡片上的星标，即可在这里找到它。',later:'点击卡片上的书签，留到稍后再读。'}[state.page]||'粘贴链接、导入文件，或者从你常用的平台批量收藏。')
 return '<section class="empty"><div class="emptyart">'+illustration(0,1)+'</div><h2>'+title+'</h2><p>'+desc+'</p>'+(filtering?button('clear','清除筛选','X'):state.page==='all'?button('import','选择导入方式','FolderInput'):button('nav','查看全部收藏','Library','','all'))+'</section>'
}
function clearQuery(){Object.assign(state,{filter:'',folder:'',q:'',matches:[]})}
async function navigate(key,tag=''){
 state.page=key;state.tag=tag;clearQuery()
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
 modal(editing?'编辑收藏':'添加收藏','<form id="editor" data-id="'+(x.id||'')+'">'+
 (editing?'':field('原文链接','url','','https://…','required type="url" autofocus maxlength="4096"'))+
 field('标题','title',x.title,'留空时使用链接或读取到的标题','maxlength="500" '+(editing?'required autofocus':''))+
 '<div class="pair">'+field('标签','tags',x.tags||state.tag,'多个标签用逗号隔开','maxlength="512"')+field('作者 / 发布者','author',x.author,'可选','maxlength="180"')+'</div>'+
 area('所属目录','folder',x.folder||'',1,'placeholder="多层目录以 / 分隔，多个目录用换行" maxlength="2048"')+
 area('个人笔记','note',x.note||'',3,'placeholder="为什么想保存它？" maxlength="20000"')+
 (!['bili','baidu'].includes(x.source)?'<details '+(x.source==='feishu'&&!x.url?'open':'')+'><summary>正文快照</summary>'+area('纯文本','body',x.body||'',6,'maxlength="500000"')+'</details>':'')+
 (!editing?'<label class="tick"><input type="checkbox" name="fetch" checked> 尝试读取微信文章和已授权的飞书文档正文</label>':'')+
 submit(editing?'保存修改':'保存收藏')+'</form>')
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
 folderParts(x).map(f=>'<p class="path">'+I('Folder',15)+E(f)+'</p>').join('')+
 (url?'<div class="openurl"><a class="btn primary" target="_blank" rel="noopener noreferrer" href="'+E(url)+'">'+I('ArrowUpRight')+(x.source==='baidu'&&x.folder?'打开所在目录':'打开原文')+'</a>'+button('copy','复制链接','Copy','',url)+'</div>':'')+
 (x.note?'<h4>个人笔记</h4><div class="note">'+E(x.note)+'</div>':'')+
 (x.body?'<h4>正文快照</h4><div class="snapshot">'+E(x.body)+'</div>':'')+
 (!x.trash&&url&&['wechat','feishu'].includes(x.source)?button('refreshBody',x.body?'刷新正文':'获取正文','RefreshCw','',x.id):'')+'</div></div>','drawer','reader')
}
async function reload(){state.items=await api('entries'); if(state.page==='sources')state.remote=await api('sources');render()}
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
 state.items.filter(x=>!x.trash&&(!providerNames[state.page]||state.page===x.source)).flatMap(folderParts).forEach(f=>{
   const path=f.split('/')
   for(let i=1;i<=path.length;i++){const v=path.slice(0,i).join('/');if(v)folders.add(v)}
 })
 const filter={...providerNames,snapshot:'已存正文',later:'稍后阅读',star:'特别收藏'}
 const options=(entries,key)=>entries.map(([k,v])=>'<option value="'+E(k)+'" '+(key===k?'selected':'')+'>'+E(v)+'</option>').join('')
 modal('筛选收藏','<form id="filters"><label>平台或状态<select name="filter"><option value="">全部</option>'+options(Object.entries(filter),state.filter)+'</select></label><label>来源目录（包含子目录）<select name="folder"><option value="">不限目录</option>'+options([...folders].sort().map(v=>[v,v]),state.folder)+'</select></label>'+submit('应用筛选',button('clear','重置','','plain'))+'</form>','compact')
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
 case 'search':return modal('搜索全部收藏','<form id="searchform">'+field('关键词','q',state.q,'标题、标签、正文、笔记或网址','autofocus maxlength="150"')+submit('搜索')+'</form>','compact')
 case 'filter':return filterPanel()
 case 'sort':return modal('排序方式','<div class="choices">'+Object.entries(sorts).map(([key,title])=>button('order',title,key===state.sort?'Check':'ArrowUpDown',key===state.sort?'picked':'',key)).join('')+'</div>','compact')
 case 'order':state.sort=v;preferences();closeModal();draw();break
 case 'star':case 'later':return modify(id,{[action]:!item[action]},true)
 case 'trash':case 'restore':await modify(id,{trash:action==='trash'});return notify(action==='trash'?'已移到回收站':'已还原')
 case 'purge':return modal('彻底删除？','<p>将永久删除这条收藏及其正文快照，无法恢复。</p><div class="formfoot">'+button('close','取消')+button('destroy','确认删除','Trash2','danger',id)+'</div>','compact')
 case 'destroy':await api('entries/'+id,'DELETE');closeModal();return reload()
 case 'edit':return showEditor(await api('entries/'+id))
 case 'detail':return detail(id)
 case 'random':{const pool=state.items.filter(x=>!x.trash); if(!pool.length)return notify('还没有可回顾的收藏'); return detail(pool[Math.floor(Math.random()*pool.length)].id)}
 case 'add':return showEditor()
 case 'copy':try{await navigator.clipboard.writeText(v);notify('链接已复制')}catch{window.prompt('复制链接',v)}break
 case 'export':return exportAll()
 case 'logout':await api('logout','POST',{});location.replace(location.pathname);break
 case 'reset':return location.reload()
 default:return handleImportAction(action,v,el)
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
 case 'editor':{
   const id=form.dataset.id
   data.tags=tags(data).join(',')
   if(id)await api('entries/'+id,'PATCH',data)
   else{
     const fetched=data.fetch;delete data.fetch
     if(!safeUrl(data.url))throw Error('请输入有效的网址')
     if(fetched&&!data.body){
       data=await enrich(data)
       if(!data.body&&['wechat','feishu'].includes(sourceOf(data.url)))notify('未能读取正文，先保存链接，可在详情里重试')
     }
     const result=await api('import','POST',{items:[data]})
     notify(result.added?'收藏成功':result.archived?'这条收藏在回收站里，可手动恢复':'已合并重复收藏')
   }
   closeModal();await reload()
   if(id)await detail(id,false);else if(!['all',sourceOf(data.url)].includes(state.page)||state.q||state.filter||state.folder||state.tag)await navigate('all')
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
