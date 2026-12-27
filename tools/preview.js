// Deliberately separate from the production backend and frontend.
;(function(){
const examples=[
 ['bili','图解 Kubernetes 网络通信原理','云原生,技术','云原生学习',0,1,0,'这节课用示意图讲解 Pod、Service 和 Ingress 的关系。','从一次请求开始，跟踪它从入口到容器的路径。'],
 ['wechat','如何搭建自己的知识管理系统','效率,阅读','稍后慢读',1,0,1,'先把信息收集在一个地方，再按项目整理。','我开始整理资料的时候，每看到一个链接就先想该把它放在哪里。后来我把收集和整理分开了。\n\n有了一个收件箱，读文章时只要记下一句话，说明它为什么吸引我。到了周末，打开收件箱，把真正想再看的内容放回正在做的项目。'],
 ['baidu','川西自驾旅行 · 路线与摄影指南.pdf','旅行,生活','/旅行/川西',2,1,0,'出发前记得下载离线地图。',''],
 ['feishu','Nginx 常用配置与排障手册','运维,技术','知识库/运维手册',3,0,0,'把这次遇到的端口问题也补进来。','配置变更前，记录当前使用的配置文件位置和版本。\n\n排查时先确认域名解析与监听端口，再检查反向代理的目标服务、错误日志和超时时间。'],
 ['bili','从零理解 AI Agent 与工作流','AI,开发','AI 学习',4,1,1,'分享会准备素材。',''],
 ['wechat','在慢下来的日子里，找回生活的节奏','生活,灵感','日常阅读',5,0,0,'想试试沿着旧铁轨散步。','傍晚六点，电车经过稻田。车窗里最后一束阳光，一站一站地往后退。'],
 ['feishu','个人项目灵感与开发计划','开发,灵感','云盘/个人项目',1,0,1,'','想做一款小小的天气显示器，再画一套四季的像素画。'],
 ['baidu','云原生实战课程 · 配套资料.zip','技术','/学习资料/K8s',0,0,0,'',''],
 ['wechat','散步是我观察一座城市的方式','旅行,阅读','旅行笔记',2,0,0,'','在安静的小巷里走上一整天。']
]
const now=Math.floor(Date.now()/1000)
let ix=10
const exampleFolders=[[ '稍后学' ],[],[ '旅行整理' ],[ '运维资料' ],[],[ '待读' ],[],[],[]]
let items=examples.map(([source,title,tags,folder,art,star,later,note,body],i)=>({source,title,tags,folder,art,star,later,note,body,id:i+1,created:now-[0,0,1,1,2,3,5,9,12][i]*86400-i,url:'',trash:false,folders:exampleFolders[i]||[],visited:i%3?now-i*3600:0,updated:now-i*100,author:'示例收藏'}))
let storedFolders=[{source:'personal',name:'灵感收集'},{source:'wechat',name:'待读'},{source:'bili',name:'稍后学'}]
const splitNames=v=>String(v??'').split(/[,，]/).map(s=>s.trim()).filter(Boolean)
window.shelfPreview=async(path,verb,payload)=>{
 if(path==='me')return {name:'Moon',configured:true,days:60}
 if(path==='entries')return items.map(x=>({...x,folders:[...(x.folders||[])],body_length:x.body?.length||0}))
 if(path==='export')return items.filter(x=>!x.trash)
 if(path.startsWith('search?'))return items.filter(x=>x.body?.includes(decodeURIComponent(path.split('=')[1]))).map(x=>x.id)
 if(path==='folders'){
   if(verb==='POST'){
     const source=String(payload?.source||'').trim(),name=String(payload?.name||'').trim()
     if(!source||!name)throw Error('请输入文件夹名称')
     if(!storedFolders.some(f=>f.source===source&&f.name===name))storedFolders.push({source,name})
     return {source,name}
   }
   const all=storedFolders.map(f=>({...f}))
   for(const x of items)for(const name of (x.folders||[]))if(!all.some(y=>y.source===x.source&&y.name===name))all.push({source:x.source,name})
   return {folders:all}
 }
 if(path.startsWith('entries/')){
   const id=Number(path.split('/')[1]),x=items.find(t=>t.id===id)
   if(verb==='DELETE')items=items.filter(t=>t.id!==id)
   if(verb==='PATCH')Object.assign(x,payload,{updated:Date.now()/1000,visited:payload.visited?Date.now()/1000:x.visited})
   return {...x,folders:[...(x?.folders||[])]}
 }
 if(path==='import'){
  let added=0
  for(const item of payload.items){
    const dup=item.url?items.find(x=>x.url===item.url):null
    if(dup){
      if(!dup.trash){
        dup.tags=[...new Set([...splitNames(dup.tags),...splitNames(item.tags)])].join(',')
        dup.folders=[...new Set([...(dup.folders||[]),...(item.folders||[])])]
        if(item.title&&(!dup.title||dup.title===dup.url))dup.title=item.title
      }
      continue
    }
    items.push({...item,folders:[...new Set(item.folders||[])],id:ix++,source:item.source==='personal'?'personal':sourceOf(item.url),created:Date.now()/1000,updated:Date.now()/1000,trash:false})
    added++
  }
  return {added,updated:0,skipped:payload.items.length-added,archived:0}
 }
 if(path==='sources')return {feeds:[],oauth:{feishu:{redirect:'http://127.0.0.1:6173/api/oauth/feishu/callback'},baidu:{redirect:'http://127.0.0.1:6173/api/oauth/baidu/callback'}}}
 throw Error('离线预览仅使用示例数据。连接真实平台请运行完整项目。')
}
})()
