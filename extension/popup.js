'use strict'
const $=id=>document.getElementById(id)
let tab,rows=[]
const print=s=>$('result').textContent=s
const run=async(fn,button)=>{
  if(button)button.disabled=true
  try{await fn()}catch(e){print(e.message||'操作失败，请刷新页面后重试')}
  finally{if(button)button.disabled=false;count()}
}
function count(){
 $('total').textContent='暂存 '+rows.length+' 条'
 for(const k of ['send','export','clear'])$(k).disabled=!rows.length
}
async function execute(func,...args){
 const [frame]=await chrome.scripting.executeScript({target:{tabId:tab.id},func,args})
 return frame.result
}
async function init(){
 [tab]=await chrome.tabs.query({active:true,currentWindow:true})
 rows=(await chrome.storage.session.get('items')).items||[]
 if(!tab.url?.match(/^https?:\/\//)){ $('collect').hidden=true;return print('请在普通网页中打开扩展。') }
 const host=new URL(tab.url).hostname
 const onShelf=await execute(()=>!!document.querySelector('meta[name="application-name"][content="MoonShelf"]')&&!!document.querySelector('.shell'))
 if(onShelf){
   $('collect').hidden=true
   $('receiver').hidden=false
   $('target').textContent=new URL(tab.url).origin
   return
 }
 if(/(^|\.)bilibili\.com$/.test(host))$('scan').textContent='读取当前收藏夹或视频'
 if(/^(pan|yun)\.baidu\.com$/.test(host))$('scan').textContent='读取当前目录（本层）'
 if(/(^|\.)(feishu\.cn|larksuite\.com)$/.test(host))$('scan').textContent='读取当前文档或收藏列表'
 if(host==='mp.weixin.qq.com')$('scan').textContent='保存文章与正文'
 $('description').textContent=host+' · 仅在你点击后读取，请保持弹窗打开'
 $('visible').hidden=!/(^|\.)(baidu\.com|bilibili\.com|feishu\.cn|larksuite\.com)$/.test(host)
}
for(const id of ['scan','visible','choice'])$(id).onclick=()=>run(async()=>{
 print('收集中，请保持弹窗打开…')
 const out=await execute(collectActive,id)
 const unique=new Map()
 for(const item of [...rows,...out.rows]){
  const key=item.path||item.url||item.body
  unique.set(key,item)
 }
 const next=[...unique.values()]
 if(next.length>5000||new Blob([JSON.stringify(next)]).size>4*1024*1024)throw Error('暂存量过大，请分批收集或导出。')
 await chrome.storage.session.set({items:next})
 rows=next
 print(out.note||(out.rows.length?'已加入暂存。':'没有读到内容，请确认页面已登录并加载完成。'))
},$(id))
$('clear').onclick=()=>run(async()=>{await chrome.storage.session.remove('items');rows=[];print('已清空本次暂存。')})
$('export').onclick=()=>{
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob([JSON.stringify(rows,null,2)],{type:'application/json'}))
 a.download='MoonShelf-import.json'
 a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
$('send').onclick=()=>run(async()=>{
 const origin=new URL(tab.url).origin
 if(!confirm('确认把 '+rows.length+' 条内容交给 '+origin+' 预览？请确认这是你自己的服务器。'))return
 const ok=await execute((data,expected)=>{
   if(location.origin!==expected||!document.querySelector('.shell'))return false
   window.postMessage({type:'MOONSHELF_PREVIEW',rows:data},expected)
   return true
 },rows,origin)
 print(ok?'请在收藏库中确认导入。成功后可清空暂存。':'接收地址已变化，请重新操作。')
},$('send'))
run(init)
