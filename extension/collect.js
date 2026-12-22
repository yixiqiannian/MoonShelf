// Runs in Chrome's isolated world, only after a user action on the active tab.
// Page-scoped requests use normal browser authorization. Never read browser credentials.
async function collectActive(mode){
 const host=location.hostname
 const here=new URL(location.href)
 const isBili=/(^|\.)bilibili\.com$/.test(host)
 const isPan=/^(pan|yun)\.baidu\.com$/.test(host)
 const isFeishu=/(^|\.)(feishu\.cn|larksuite\.com)$/.test(host)
 const isWechat=host==='mp.weixin.qq.com'
 const sleep=t=>new Promise(r=>setTimeout(r,t))
 const text=selector=>document.querySelector(selector)?.innerText?.trim()||''
 const title=document.title.slice(0,500)
 const valid=link=>/^https?:\/\//i.test(link)
 const rows=new Map()
 const add=(k,data)=>rows.set(k,{...data,title:(data.title||data.url||'').slice(0,500)})
 const result=note=>({rows:[...rows.values()],note:note||''})
 if(mode==='choice'){
    const body=window.getSelection().toString().trim().slice(0,500000)
    if(!body)return result('请先在网页里选中一段文字。')
    const message=isFeishu&&!/\/(docx|wiki|docs|base|sheets)\//.test(here.pathname)
    add('selection',{url:message?'':here.href,title:body.split('\n')[0].slice(0,80),body,source:isFeishu?'feishu':'web',folder:message?'聊天收藏':'摘录'})
    return result()
 }
 if(isBili){
   const id=here.searchParams.get('fid') || here.pathname.match(/\/ml(\d+)/)?.[1]
   if(mode==='scan'&&id&&/^\d+$/.test(id)){
    try{
     for(let pn=1;pn<=250;pn++){
       const u=new URL('https://api.bilibili.com/x/v3/fav/resource/list')
       u.search=new URLSearchParams({media_id:id,pn,ps:20,platform:'web'})
       const response=await fetch(u,{credentials:'include'})
       const j=await response.json()
       if(j.code!==0||!j.data?.medias?.length)throw Error()
       for(const video of j.data.medias){
         const bv=video.bvid||video.bv_id
         if(!/^BV[0-9A-Za-z]{10}$/.test(bv))continue
         add(bv,{url:'https://www.bilibili.com/video/'+bv+'/',folder:j.data.info?.title||title,title:video.title,
           author:video.upper?.name||'',cover:(video.cover||'').replace(/^http:/,'https:')})
       }
       if(!j.data.has_more)return result('已读取到收藏夹最后一页。')
       await sleep(320)
     }
     return result('已达到 5000 条上限，请检查结果。')
    }catch{if(rows.size)return result('分页中断，请核对条数。已保留读取成功的部分。')}
   }
   if(here.pathname.startsWith('/video/')){add('video',{url:here.href,title});return result()}
   for(const a of document.querySelectorAll('a[href*="/video/BV"]')){
    let bv=a.href.match(/\/video\/(BV[0-9A-Za-z]{10})/)?.[1]
    if(bv&&(a.title||a.innerText.trim()))add(bv,{url:'https://www.bilibili.com/video/'+bv+'/',title:a.title||a.innerText.trim(),folder:title})
   }
   return result('已收集当前页可见视频，请核对是否完整。')
 }
 if(isPan){
    if(here.pathname.startsWith('/s/')){
      add('share',{title,url:here.href});return result('已记录分享页。如需导入目录内条目，请打开自己的网盘目录。')
    }
    const folder=here.searchParams.get('path')||new URLSearchParams(here.hash.split('?')[1]||'').get('path')
    if(mode==='scan'&&folder?.startsWith('/')){
      try{
       for(let page=1;page<=50;page++){
         const u=new URL('/api/list',location.origin)
         u.search=new URLSearchParams({dir:folder,page,num:100,order:'name',web:1,channel:'chunlei',clienttype:0})
         const response=await fetch(u,{credentials:'same-origin'})
         const j=await response.json()
         if(j.errno!==0||!Array.isArray(j.list))throw Error()
         for(const f of j.list){
          const isdir=Number(f.isdir)===1
          const dest='https://pan.baidu.com/disk/main#/index?category=all&path='+encodeURIComponent(isdir?f.path:folder)
          add(f.path,{folder,path:f.path,title:f.server_filename,url:dest,
              file_id:(typeof f.fs_id==='string'||Number.isSafeInteger(f.fs_id))?String(f.fs_id):''})
         }
         if(j.list.length<100)return result('已收集本层目录，文件链接指向所在目录。')
         await sleep(350)
       }
       return result('已达到本次 5000 条上限。')
      }catch{if(rows.size)return result('读取中断，已暂存部分目录，请核对。')}
    }
    const selector='.wp-s-file-name__text, .wp-s-pan-table__name-title-text, .file-name-title-text, [class*="file-name"] [title], .filename [title], [data-filename]'
    for(const el of document.querySelectorAll(selector)){
      const name=(el.dataset.filename||el.getAttribute('title')||el.innerText||'').trim()
      if(name&&el.getClientRects().length)add(name,{folder:folder||title,path:(folder||here.href)+'/'+name,url:here.href,title:name})
    }
    return result('仅读取了屏幕上已加载的行。翻页后可继续追加，或用官方接口导入。')
 }
 if(isFeishu){
   if(mode==='scan'&&/\/(docx|wiki|docs|base|sheets|file)\//.test(here.pathname)){
     const body=text('.docx-content')||text('.doc-content')||text('[data-testid="docx-content"]')||text('.bear-web-x-container')
     add(here.href,{title,url:here.href,body:body.slice(0,500000),source:'feishu',folder:'云文档'})
     return result(body?'已读取浏览器加载的正文，长文档请核对完整性。':'仅取得链接，可选中文字再保存。')
   }
   for(const a of document.querySelectorAll('a[href]')){
     if(!valid(a.href)||!a.getClientRects().length)continue
     const loc=new URL(a.href)
     if(!/(^|\.)(feishu\.cn|larksuite\.com)$/.test(loc.hostname)||!/^\/(docx|wiki|docs|base|sheets|file|drive\/folder)\//.test(loc.pathname))continue
     add(loc.href,{title:a.title||a.innerText.trim()||loc.pathname,url:loc.href,source:'feishu',folder:title})
   }
   return result('已读取页面上可见的飞书链接。滚动后可再次收集，聊天内容可选中文字单独保存。')
 }
 if(isWechat){
   const body=text('#js_content')
   if(!body&&!here.pathname.startsWith('/s'))return result('请打开具体的公众号文章。')
   add(here.href,{url:here.href,title:text('#activity-name')||title,author:text('#js_name'),body:body.slice(0,500000)})
   return result(body?'已保存可见正文。':'未读取到正文，先保存原文地址。')
 }
 if(valid(here.href))add(here.href,{url:here.href,title})
 return result()
}
