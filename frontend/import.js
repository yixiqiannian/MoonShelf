// Shared import pipeline. The extension only stages items; a signed-in user reviews and commits them.
const sourceInfo={
 bili:['B 站收藏夹','收藏夹网址（含 fid）或数字 ID','公开收藏夹可直接解析。私密收藏请在 B 站扫码后，用扩展导入。','https://passport.bilibili.com/login'],
 baidu:['网盘目录','/学习资料/Kubernetes','授权后可读取网盘目录。未配置应用时，在已登录的网盘网页用扩展收录可见文件。','https://pan.baidu.com/'],
 feishu:['飞书云文档','粘贴文件夹、知识库节点或云文档网址','授权后读取目录与新版文档正文。个人收藏用扩展，聊天消息可选中文字或粘贴。','https://www.feishu.cn/drive/home/'],
 wechat:['公众号文章','每行一个 mp.weixin.qq.com/s 链接','只读取能正常打开的文章。未返回正文时保留原文链接，可在浏览器中补存快照。','https://mp.weixin.qq.com/']
}
let staging=[],feed=null
function sourceOf(raw){
 const loc=safeUrl(raw)
 if(!loc)return 'web'
 const h=new URL(loc).hostname
 if(/(^|\.)(bilibili\.com|b23\.tv)$/.test(h))return 'bili'
 if(/^(pan|yun)\.baidu\.com$/.test(h))return 'baidu'
 if(/(^|\.)(feishu\.cn|larksuite\.com)$/.test(h))return 'feishu'
 return h==='mp.weixin.qq.com'?'wechat':'web'
}
function importDialog(){
 const opt=(val,icon,title,sub)=>'<button class="opt" data-action="method" data-val="'+val+'"><span class="opticon">'+icon+'</span><div><strong>'+title+'</strong><small>'+sub+'</small></div>'+I('ChevronRight')+'</button>'
 modal('批量导入','<div class="options">'+opt('text',I('Link2',21),'粘贴链接','自动识别一段文字中的多个网址')+
 opt('file',I('FileUp',21),'导入文件','JSON、CSV、TXT 或浏览器书签 HTML')+
 Object.keys(sourceInfo).map((k,i)=>opt(k,providerIcon(k,22),sourceInfo[k][0],['公开收藏夹批量解析','选择目录并读取子文件夹','云盘目录、知识库和文档正文','批量提取文章正文'][i])).join('')+
 opt('message',I('MessageSquare',21),'飞书聊天收藏','选中的消息文字、文件链接或导出记录')+
 opt('extension',I('Plug',21),'从浏览器扩展导入','在已登录的页面收集，再回这里确认')+'</div>')
}
function method(k,value='',recursive=true){
 if(k==='extension'){
  modal('用浏览器扩展收集','<ol class="instructions"><li>打开 Chrome 或 Edge 的扩展管理页，开启开发者模式，选择「加载已解压的扩展程序」，选中源码里的 extension 目录。</li><li>在浏览器登录需要的平台，打开收藏夹或文章。点击 MoonShelf 扩展，选择要收集的内容。</li><li>回到已登录的 MoonShelf 页面，再点扩展中的「发送到此收藏库」。核对清单后确认保存。</li></ol><p class="hint">扩展仅暂存你主动选择的内容，不会读取密码和 Cookie 值。也可以从扩展导出 JSON 再导入。</p>'+button('import','返回导入','ArrowLeft'))
  return
 }
 const source=sourceInfo[k]
 const multi=k==='text'||k==='wechat'||k==='message'
 const ph=source?.[1]||(k==='message'?'粘贴从飞书复制的消息，空行分隔多条':'粘贴一个或多个链接，支持混合文本')
 const input=k==='file'?'<label class="filefield">'+I('FileUp',26)+'选择本地文件<input type="file" name="file" accept=".json,.csv,.txt,.html,.htm" required></label>':multi?area(k==='message'?'消息正文':'链接或文本','target',value,6,'autofocus required placeholder="'+E(ph)+'"'):field('地址或目录','target',value,ph,'autofocus required')
 const extra=k==='message'?field('返回飞书的链接（可选）','back','','https://…'):''
 const desc=source?.[2]||({file:'支持 MoonShelf JSON、浏览器书签，以及带 url、title、folder 列的 CSV。',message:'复制消息文字并保留原始链接。若只需要其中的链接，请选择「粘贴链接」。',text:'提取所有 HTTP(S) 链接，导入前可逐条选择。'}[k])
 const option=(name,title)=>'<label class="tick"><input type="checkbox" name="'+name+'" '+(name!=='recursive'||recursive?'checked':'')+'>'+title+'</label>'
 modal(source?.[0]||({file:'导入文件',message:'飞书聊天收藏',text:'粘贴链接'}[k]),
 '<form id="collect" data-kind="'+k+'"><p class="hint">'+desc+'</p>'+input+extra+
 (['baidu','feishu'].includes(k)?option('recursive','包含下级目录或知识库子页面'):'')+
 (['feishu','wechat','text'].includes(k)?option('content','尽量保存文章和文档正文'):'')+
 (source&&k!=='wechat'?option('track','保留此来源，方便下次一键更新'):'')+
 '<div id="progress" role="status"></div><div class="formfoot">'+button('import','返回','ArrowLeft','plain')+'<div class="flex"></div>'+(source?button('nav','数据源','Plug','','sources'):'')+'<button class="btn primary" type="submit">预览清单</button></div></form>')
}
function linksIn(text){
 return [...new Set((text.match(/https?:\/\/[^\s"'<>，。；、【】（）]+/gi)||[]).map(s=>s.replace(/[.,;!?)\]]+$/g,'')).filter(safeUrl))].map(url=>({url,source:sourceOf(url)}))
}
function csv(text){
 let quoted=false,field='',row=[],records=[]
 for(let i=0;i<=text.length;i++){
  const c=text[i]??'\n'
  if(c==='"'){
   if(quoted&&text[i+1]==='"'){field+='"';i++}else quoted=!quoted
  }else if(!quoted&&[',','\n','\r'].includes(c)){
   row.push(field.trim());field=''
   if(c!==','){if(row.some(Boolean))records.push(row);row=[]}
  }else field+=c
 }
 if(quoted)throw Error('CSV 引号没有闭合')
 const keys=(records.shift()||[]).map(s=>({'网址':'url','链接':'url','标题':'title','目录':'folder','正文':'body','文件夹':'folder','标签':'tags','link':'url','name':'title'}[s]||s.toLowerCase()))
 if(!keys.includes('url'))throw Error('CSV 缺少 url 列')
 return records.map(values=>Object.fromEntries(keys.map((k,i)=>[k,values[i]||''])))
}
async function readFile(file){
 if(!file||file.size>24*1024*1024)throw Error('请选择小于 24 MB 的文件')
 const txt=(await file.text()).replace(/^\uFEFF/,'')
 const ext=file.name.split('.').pop().toLowerCase()
 if(ext==='json'){
  const list=JSON.parse(txt)
  return Array.isArray(list)?list:list.items
 }
 if(ext==='csv')return csv(txt)
 if(['htm','html'].includes(ext)){
  const tpl=document.createElement('template')
  tpl.innerHTML=txt
  return [...tpl.content.querySelectorAll('a[href]')].map(a=>({url:a.getAttribute('href'),title:a.textContent.trim(),folder:a.closest('dl')?.previousElementSibling?.textContent.trim()||''}))
 }
 return linksIn(txt)
}
async function enrich(item){
 const kind=sourceOf(item.url)
 if(isDemo||!['wechat','feishu'].includes(kind)||item.body)return item
 if(kind==='feishu'&&!/\/(docx|wiki)\//.test(item.url))return item
 try{
   const scan=await api('scan','POST',{kind,target:item.url,recursive:false,content:true})
   const x=scan.items[0]
   return {...item,...x,title:item.title||x.title,folder:item.folder||x.folder,author:item.author||x.author,body:x.body||''}
 }catch{return item}
}
function preview(items,warning='',track=null){
 if(!Array.isArray(items))throw Error('请使用有效的收藏清单')
 const clean=items.filter(x=>x&&typeof x==='object'&&(safeUrl(x.url)||(x.source==='feishu'&&!x.url&&typeof x.body==='string'&&x.body.trim())))
 if(!clean.length)throw Error('未找到可导入的链接或消息')
 if(clean.length>5000)throw Error('一次最多导入 5000 条，请分批处理')
 staging=clean.map(x=>({...x,source:x.url?sourceOf(x.url):'feishu',tags:Array.isArray(x.tags)?x.tags.join(','):String(x.tags||''),folders:localFolders(x)}))
 feed=track
 if(clean.length<items.length)warning+=' 已跳过 '+(items.length-clean.length)+' 条无效内容。'
 const platforms=[...new Set(staging.map(x=>x.source))]
 modal('确认导入 · '+clean.length+' 条','<form id="preview">'+(warning?'<p class="hint warning">'+E(warning)+'</p>':'')+
 '<label class="tick"><input type="checkbox" id="allrows" checked> 全选 · 已有收藏将合并，保留个人笔记</label>'+
 '<div class="review">'+staging.map((x,i)=>'<label class="tick reviewrow"><input type="checkbox" class="rowcheck" data-i="'+i+'" checked>'+providerIcon(x.source,17)+'<span>'+E(x.title||x.url||x.body.slice(0,50))+'<small>'+E([x.folder,...localFolders(x)].filter(Boolean).join(' · ')||x.url||'飞书消息')+'</small></span>'+(x.body?I('FileText',15):'')+'</label>').join('')+'</div>'+
 '<div class="reviewfolders"><span class="fieldlabel">为各平台选择本地文件夹（可多选，只加到对应平台的选中条目）</span>'+
 platforms.map(s=>'<div class="foldgroup">'+providerIcon(s,17)+'<strong>'+E(providerNames[s]||s)+'</strong>'+folderPicker(s)+'</div>').join('')+'</div>'+
 field('添加统一标签（可选）','tags',state.tag,'用逗号分隔')+
 '<div class="formfoot">'+button('close','取消','','plain')+'<span class="flex"></span><button type="submit" class="btn primary" id="confirmcount">导入 '+staging.length+' 条</button></div></form>','reviewdlg')
}
document.addEventListener('change',e=>{
 if(!e.target.matches('.rowcheck,#allrows'))return
 if(e.target.id==='allrows')$$('.rowcheck').forEach(c=>c.checked=e.target.checked)
 const count=$$('.rowcheck:checked').length
 $('#allrows').checked=count===staging.length
 $('#allrows').indeterminate=count>0&&count<staging.length
 $('#confirmcount').textContent='导入 '+count+' 条'
 $('#confirmcount').disabled=!count
})
async function importForm(form,data){
 if(form.id==='preview'){
   const rows=$$('.rowcheck:checked').map(node=>staging[Number(node.dataset.i)])
   const items=rows.map(x=>mergeFolders({...x,tags:[...new Set([...tags(x),...tags(data)])].join(',')},pickedFolders(form,x.source)))
   if(!items.length)throw Error('请选择需要导入的条目')
   const result=await api('import','POST',{items,feed})
   staging=[];feed=null
   await reload();await navigate('all')
   notify('新增 '+result.added+' 条，更新 '+result.updated+' 条，跳过 '+(result.skipped+result.archived)+' 条')
   return
 }
 if(form.id!=='collect')return
 let kind=form.dataset.kind, target=data.target?.trim()||''
 const progress=txt=>{if(form.isConnected)$('#progress').textContent=txt}
 progress('正在读取，请稍候…')
 let warning='',items,track=null
 try{
  if(kind==='file')items=await readFile(data.file)
  else if(kind==='text'||kind==='wechat'){
    items=linksIn(target)
    if(kind==='wechat')items=items.filter(x=>x.source==='wechat')
    if(data.content&&!isDemo){
      let n=0,missing=0
      for(let i=0;i<items.length;i++){
       if(!form.isConnected)return
       if(!['wechat','feishu'].includes(items[i].source))continue
       if(++n<=60){
         progress('正在读取正文，第 '+n+' 条…')
         items[i]=await enrich(items[i])
       }
       if(!items[i].body)missing++
      }
      if(missing)warning=missing+' 条未获取正文，将保留原文链接。单次最多读取 60 条。'
    }
  }else if(kind==='message'){
    if(data.back&&sourceOf(data.back)!=='feishu')throw Error('请填写有效的飞书链接')
    items=target.split(/\n\s*\n/).filter(Boolean).map((body,i)=>({body,url:i===0?data.back:'',title:body.split('\n')[0].slice(0,80),source:'feishu',folder:'聊天收藏'}))
  }else{
    const params={kind,target,recursive:!!data.recursive}
    const scan=await api('scan','POST',{...params,content:!!data.content})
    items=scan.items;warning=scan.warning
    if(data.track)track=params
  }
  if(form.isConnected)preview(items,warning,track)
 }finally{progress('')}
}
function sourcesView(){
 const {feeds=[],oauth={},wechat=false}=state.remote
 const rows=Object.keys(sourceInfo).map(k=>{
  const auth=oauth[k]
  const info=sourceInfo[k]
  const tip=auth?.connected?'已授权 · 访问时续期':auth?.configured?'等待授权':auth?'尚未配置 API':k==='wechat'?(wechat?'已配置收件箱':'链接导入'):'浏览器登录'
  return '<section class="source"><div class="opticon">'+providerIcon(k,24)+'</div><div class="srcbody"><strong>'+providerNames[k]+'</strong><span class="status">'+tip+'</span><p>'+info[2]+'</p><div class="actions">'+
   button('method','导入','FolderInput','',k)+
   (k!=='wechat'?(auth?.configured?(auth.connected?button('disconnect','断开授权','Unplug','',k):button('device','扫码授权','QrCode','',k)+button('oauth','网页授权','ExternalLink','plain',k)):'<a class="btn" href="'+info[3]+'" target="_blank" rel="noreferrer">'+I('QrCode')+'官方登录页</a>'):'')+
   (auth?button('config','接入设置','Settings','plain',k):'')+'</div></div></section>'
 }).join('')
 $('#mainarea').innerHTML='<p class="hint">授权登录在各平台官方页面完成。也可以使用浏览器扩展导入已登录页面的内容。</p>'+
 '<div class="actions">'+button('method','安装浏览器扩展','Plug','','extension')+'</div><div class="sources">'+rows+'</div><h2 class="subhead">已保存的目录</h2>'+
 (feeds.length?feeds.map(f=>'<div class="feed">'+providerIcon(f.kind)+'<div><strong>'+E(f.target)+'</strong><small>上次导入 · '+day(f.last_run)+'</small></div><span class="flex"></span>'+button('sync','更新','RefreshCw','',f.id)+iconBtn('forget','移除目录记录，保留收藏','X',f.id)+'</div>').join(''):'<p class="hint">导入时勾选「保留此来源」，下次即可从这里更新。</p>')
}
async function handleImportAction(action,v,el){
 if(action==='import')return importDialog()
 if(action==='method')return method(v)
 if(action==='config'){
  const config=state.remote.oauth[v]
  const key=v.toUpperCase()
  return modal('接入'+providerNames[v],'<p>在开放平台创建应用，登记以下回调地址。</p><div class="code">'+E(config.redirect)+'</div><p>将 '+key+'_CLIENT_ID 和 '+key+'_CLIENT_SECRET 填入服务器项目目录的 .env 文件，重启后端后在本页授权。</p><p class="hint">没有应用权限时，可登录官方页面后使用扩展导入。二维码由平台显示，登录有效期由平台决定。</p>'+button('method','如何使用扩展','Plug','','extension'))
 }
 if(action==='device')return deviceDialog(v)
 if(action==='oauth'){
   const result=await api('oauth/'+v+'/start','POST',{})
   location.assign(result.url);return
 }
 if(action==='disconnect'){
   if(!confirm('清除本机保存的授权信息？要彻底撤销授权，还需在原平台取消授权。'))return
   await api('oauth/'+v,'DELETE');return navigate('sources')
 }
 if(action==='forget'){
   await api('feeds/'+v,'DELETE');return navigate('sources')
 }
 if(action==='sync'){
   const f=state.remote.feeds.find(r=>r.id==v)
   const params={kind:f.kind,target:f.target,recursive:!!f.recursive}
   const resp=await api('scan','POST',{...params,content:true})
   return preview(resp.items,resp.warning,params)
 }
 if(action==='refreshBody'){
   const item=state.items.find(r=>r.id==v)
   const result=await enrich({url:item.url})
   if(!result.body)throw Error('未能读取正文，现有内容不变。可在原网页使用扩展收录。')
   await modify(item.id,{body:result.body,...(item.title===item.url&&result.title?{title:result.title}:{})},true)
   notify('正文已更新')
 }
}
async function exportAll(){
 const cols=['JSON（含正文）','Markdown','浏览器书签 HTML','CSV']
 modal('导出收藏','<p class="hint">包含全部未删除的收藏。文件可能含私人文档或网盘链接，请妥善保管。</p><div class="choices">'+cols.map((title,i)=>'<button type="button" class="btn" data-export="'+i+'">'+I('Download')+title+'</button>').join('')+'</div>','compact')
}
document.addEventListener('click',e=>{
 const btn=e.target.closest('[data-export]')
 if(!btn)return
 run(async()=>{
  const i=Number(btn.dataset.export),ext=['json','md','html','csv'][i]
  const items=await api('export')
  let body=''
  if(i===0)body=JSON.stringify(items,null,2)
  if(i===1)body=items.map(x=>'## '+E(x.title)+'\n\n'+E(x.url)+'\n\n'+E(x.note)+'\n\n'+E(x.body)).join('\n\n---\n\n')
  if(i===2)body='<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<meta charset="UTF-8"><TITLE>MoonShelf</TITLE><H1>MoonShelf</H1><DL><p>\n'+items.filter(x=>safeUrl(x.url)).map(x=>'<DT><A HREF="'+E(x.url)+'">'+E(x.title)+'</A>').join('\n')+'\n</DL>'
  if(i===3){
    const q=v=>'"'+String(v??'').replace(/^\s*[=+@\-\t\r]/,"'$&").replace(/"/g,'""')+'"'
    body='\uFEFFtitle,url,author,folder,tags,note\r\n'+items.map(x=>[x.title,x.url,x.author,x.folder,x.tags,x.note].map(q).join(',')).join('\r\n')
  }
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([body],{type:'application/octet-stream'}))
  a.download='MoonShelf.'+ext;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
  closeModal()
 },btn)
})
window.addEventListener('message',e=>{
 if(e.source!==window||e.origin!==location.origin||e.data?.type!=='MOONSHELF_PREVIEW'||!state.user||isDemo)return
 run(()=>preview(e.data.rows,'来自浏览器扩展，仅在确认之后写入。'))
})
async function deviceDialog(provider){
 const root='oauth/'+provider+'/'
 modal('扫码授权 · '+providerNames[provider],'<div id="qrbox"><p>正在向平台申请一次性授权码…</p></div><div class="formfoot">'+button('device','刷新二维码','RefreshCw','',provider)+button('oauth','网页授权','ExternalLink','',provider)+'</div>','compact')
 const panel=$('#qrbox')
 try{
  const d=await api(root+'device','POST',{})
  if(!panel.isConnected)return
  panel.innerHTML='<div class="qrpic"><img width="218" height="218" src="'+E(d.image)+'" alt="一次性设备授权二维码"></div>'+
   '<p>请使用'+providerNames[provider]+'扫码，核对应用名称与权限后确认。'+(d.user_code?'设备码 <strong>'+E(d.user_code)+'</strong>。':'')+'</p><p class="hint">等待确认 · 最长 '+Math.ceil(d.expires_in/60)+' 分钟有效</p>'
  async function check(){
    if(!panel.isConnected)return
    try{
      const result=await api(root+'poll','POST',{flow:d.flow})
      if(!panel.isConnected)return
      if(result.pending)return setTimeout(check,Math.max(1,result.interval)*1000)
      notify('授权成功');await navigate('sources')
    }catch(e){panel.textContent=e.message}
  }
  setTimeout(check,d.interval*1000)
 }catch(e){panel.textContent=e.message}
}
