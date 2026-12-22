// Run in Node. Pure rendering, normalization and event handler logic; no browser or network.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict')
const noop=()=>{}
const elements=new Map()
function element(s){
 if(!elements.has(s))elements.set(s,{innerHTML:'',textContent:'',focus:noop,append:noop,remove:noop,
     insertAdjacentHTML(_,text){this.innerHTML+=text},classList:{remove:noop,add:noop}})
 return elements.get(s)
}
const sandbox={console,assert,URL,URLSearchParams,setTimeout:noop,location:{hash:'',search:''},
 window:{scrollTo:noop,addEventListener:noop},
 document:{querySelector:element,querySelectorAll:()=>[],body:element('body'),addEventListener:noop,createElement:()=>element('new')}}
vm.createContext(sandbox)
for(const name of ['frontend/icons.js','frontend/art.js','frontend/import.js','tools/preview.js','frontend/app.js','extension/collect.js']){
 vm.runInContext(fs.readFileSync(name,'utf8'),sandbox,{filename:name})
}
async function test(){
 await new Promise(res=>setImmediate(res))
 await vm.runInContext("(async()=>{"+String.raw` assert.equal(state.items.length,9)
 assert.equal(($('#app').innerHTML.match(/class="navline/g)||[]).length,10)
 assert.equal(($('.cards').innerHTML.match(/<article/g)||[]).length,9)
 for(let i=0;i<6;i++)assert.match(illustration(i),/viewBox="0 0 480 204"/)
 assert.match(card({source:'bili',title:'<svg onload=bad>',id:5,created:0}),/&lt;svg onload=bad&gt;/)
 assert.equal(linksIn("看 https://mp.weixin.qq.com/s/t ，\nhttps://www.bilibili.com/video/BV1234567890/").length,2)
 assert.equal(csv('folder,title,url\n"测试","a,b","https://example.com"')[0].title,'a,b')
 assert.equal(sourceOf("https://mp.weixin.qq.com.other.test/s/t"),"web")
 assert.equal(safeUrl('javascript:bad()'),'')
 assert.equal(sourceOf('https://test.feishu.cn/wiki/aaa'),'feishu')
 await detail(2)
 assert.match($('#overlay').innerHTML,/收件箱/)
 closeModal()
 await act('star','2')
 await navigate('star')
 assert.equal(filtered().length,4)
 await act('trash','2')
 assert.equal(filtered().length,3)
 await navigate('trash')
 assert.equal(filtered().length,1)
 await act('restore','2')
 await navigate('all')
 await act('tag','技术')
 assert.equal(filtered().length,3)
 await navigate('all')
 await submitForm({id:'editor',dataset:{}},{url:'https://example.com',title:'test',tags:'测试',note:'OK'})
 assert.equal(filtered().length,10)
 assert.equal(filtered()[0].title,'test')
 await navigate('sources')
 assert.match($('#mainarea').innerHTML,/官方登录页/)
 for(const k of ['file','wechat','message','feishu','baidu','bili','extension','text'])method(k)
 preview([{url:'https://mp.weixin.qq.com/s/test'}])
 assert.match($('#overlay').innerHTML,/导入 1 条/)
 await exportAll()
 assert.match($('#overlay').innerHTML,/Markdown/)
 location.href='https://mp.weixin.qq.com/s/test'
 location.hostname='mp.weixin.qq.com'
 document.querySelector('#js_content').innerText='可见内容'
 assert.equal((await collectActive('scan')).rows[0].body,'可见内容')
 location.href='https://notes.feishu.cn/messenger'
 location.hostname='notes.feishu.cn'
 window.getSelection=()=> '一条收藏消息'
 assert.equal((await collectActive('choice')).rows[0].url,'')
`+"})()",sandbox)
 console.log('OK: client import, renderer, detail, tags, filters, notes, queue, trash, export and extension checks')
}
test().catch(e=>{console.error(e);process.exitCode=1})
