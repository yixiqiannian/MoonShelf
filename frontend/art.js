// Original vector covers. They also act as local fallbacks when a source has no thumbnail.
const providerNames = {bili:'哔哩哔哩',baidu:'百度网盘',feishu:'飞书',wechat:'微信公众号',web:'网页',personal:'个人收藏'}
function providerIcon(id,size=18){
 const shapes={
  personal:'<g fill="none" stroke="#6f62a8" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M6.3 3h11.4A1.3 1.3 0 0 1 19 4.3V21l-7-4.2L5 21V4.3A1.3 1.3 0 0 1 6.3 3Z"/></g><path fill="#8b7bd8" d="m12 7.3 1.35 2.74 3.02.44-2.18 2.13.51 3.01L12 14.2l-2.7 1.42.51-3.01-2.18-2.13 3.02-.44Z"/>',
  bili:'<g fill="none" stroke="#f16d9c" stroke-width="2.15" stroke-linecap="round"><rect x="1.9" y="5.8" width="20.2" height="15.6" rx="4"/><path d="M6 2l4 4m8-4-4 4M8 12v3m8-3v3"/></g>',
  wechat:'<path fill="#16b864" d="M2 18l1-3A8 8 0 0 1 0 9c0-4 4-7 9-7s9 3 9 7-4 7-9 7l-3-.4z"/><ellipse fill="#16b864" stroke="white" stroke-width=".8" cx="16.4" cy="15" rx="7.8" ry="6.6"/><path fill="#16b864" d="m19 20 3 2-.9-3z"/><g fill="white"><circle cx="6" cy="8" r="1"/><circle cx="12" cy="8" r="1"/><circle cx="14" cy="14" r=".9"/><circle cx="19" cy="14" r=".9"/></g>',
  baidu:'<path d="M9.5 8Q15 1 20 6q4 4-1 8l-4 2-4-4 5-2a1 1 0 1 0-1-2l-2 2z" fill="#fa4259"/><path d="M15 10q7 1 8 5c1 5-5 8-11 6L3 17Q-2 14 2 9l4-4q4-3 8 0l-4 3q-1-1-3 1l-2 3q-1 1 1 2l8 3q5 1 5-2c0-2-5-1-6-3z" fill="#2478ff"/><path d="M7 11q3-5 6 0l6 1-3 3-6-2z" fill="#53c6ff"/>',
  feishu:'<path fill="#3478ff" d="M2 8c8 2 13 2 21-3-4 9-10 15-16 14C1 18 0 12 2 8"/><path fill="#12c1c8" d="M3 1q4 6 17 6Q10 17 5 13C3 12 2 7 3 1"/><path fill="#15be7b" d="M1 10q2 10 17 9C9 25 1 21 1 10"/>',
  web:'<g fill="none" stroke="#757674" stroke-width="1.8"><circle cx="12" cy="12" r="9.5"/><ellipse cx="12" cy="12" rx="4.5" ry="9.5"/><path d="M3 12h18"/></g>'
 }
 return '<svg aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24">'+(shapes[id]||shapes.web)+'</svg>'
}
function illustration(n,uid){
 const seq=(count,fn)=>Array.from({length:count},(_,i)=>fn(i)).join('')
 const spot=(x,y,r,c)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+c+'"/>'
 const path=(d,c,a='')=>'<path d="'+d+'" fill="'+c+'" '+a+'/>'
 const group=(x,y,s,str,deg=0)=>'<g transform="translate('+x+' '+y+') scale('+s+') rotate('+deg+')">'+str+'</g>'
 const star=(x,y,k,c='#fff')=>group(x,y,k,path('M0 -10Q.3 0 9 0Q0 1 0 10Q-1 1 -9 0Q-1 0 0 -10',c))
 const cloud=(x,y,s,c='#fffdf3')=>group(x,y,s,path('M0 26q3-12 14-11Q22-2 44 5Q58-14 79-7Q96-5 98 11Q113 6 122 20L142 26Z',c))
 const ink='#27251f',paper='#fffdf4', line='stroke="'+ink+'" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"'
 const p=(d,c='none',w=2)=>path(d,c,line.replace('2.2',String(w)))
 const pine=(x,y,s,c)=>group(x,y,s,path('M0 0l-7 17 4-1-9 19 6-1-10 20 14-3v9h4v-9l14 3-10-20 6 1-9-19 4 1Z',c))
 const treeRow=(color,y,amp,scale)=>seq(44,i=>pine(i*12-7,y+amp*Math.sin(i*.29)+9*Math.sin(i*13.2),scale*(1+.22*Math.cos(i*49.3)),color))
 const birds=(x,y)=>group(x,y,1,p('M0 5q6-3 11 1l10-6M22 16q6-3 10 0l9-7M44 -3q4-4 9-2l7-6','none',1.8))
 let bg,content
 if(n===0){
   bg='#81b5ed'
   content=cloud(-95,85,1.5,'#c6ddf5')+cloud(-108,77,1.45)+cloud(357,140,1.45,'#c3def8')+cloud(363,135,1.58)+cloud(-31,162,2.05,'#d7e7fb')+cloud(-55,160,1.97)+cloud(374,43,.56)+cloud(89,32,.4)
    +path('M-14 123C61 212 189 121 144 115C103 109 144 180 217 117','none','stroke="#243548" stroke-width="2.2" stroke-linecap="round" stroke-dasharray="6 8"')
    +group(162,32,1.08,p('M7 62L184 0L124 108L76 77L54 96L50 65Z',paper,2.7)+p('M184 0L51 65L54 96L73 68Z','#b3cdec',2.5)+p('M54 96L73 68L89 79Z',ink)+p('M74 68L124 108M135 13L120 17','none',2))
    +star(108,76,1.2)+star(358,114,.9)+star(280,26,.62)+star(340,126,.4)+star(155,48,.55)
    +p("M318 166l30-16m-17-93 15-8m-13 20 21-11m-198 38-12 3","none",1.6)
 }else if(n===1){
   bg='#f3e6cf'
   content=spot(245,108,87,'#f7d288')+group(82,12,1.01,
   p('M11 157l290 1m-308 8h295M0 174h83m169 0h55','none',2.5)
   +p('M41 151L10 87l62-51 16 12L26 87l28 62Z','#f6ba4e',2.8)+p('M71 43q15-34 37-4l14 10-48 30-3-23Z',ink)
   +p('M89 70q21 11 23-13',paper)+spot(18,87,6,ink)+p('M15 157q2-20 30-14 22 2 23 14Z',ink)
   +p('M114 144q-15-34 5-55l24-14q-13-32 13-46 39-17 46 20l11 17-10 3q2 19-23 18l5 18 32 49-101 1Z',paper,2.7)
   +p('M184 38Q174 57 165 58q-17-10-11 8l5 4-12 14q-28-5-18-23-14-12 3-26-4-19 19-21 7-15 23-2 22-8 23 9 22 4 3 22Z',ink)
   +p('M142 81q18 24 40 10l11 23 30 24-13 19H82q-7-53 60-76',ink)
   +p('M119 132q20-19 20-23m-2 23q25-18 45-15m-66 24q8-9 34-3','none',1.7).replace(ink,paper)
   +p('M117 138q26-9 34-2l13 13-32 5-19-6Z',paper)+p('M195 52q5 14-6 15t-5-15q7-3 11 0ZM183 56l-19 3m33 16h4','none',2)+spot(190,58,1.7,ink)
   +p('M130 149l46-6q14-20 47-24l24 26-61 12-51-4Z',paper,2.5)+p('M175 143l12 14m3-16 20-11m-15 14 21-10','none',1.4)
   +p('M247 128h26v17q0 14-14 12-12-2-12-14ZM273 132q19-4 8 10l-9 2',paper,2.3)
   +p('M252 118q-8-8 1-17m9 16q10-7 1-20M297 156l7-56m-4 24-12-20m13 27 16-18','none',1.7)
   +p('M302 125q-2-36 12-41 9 11-12 41m-7-7q-27-9-19-24 11 2 19 24m7 17q25-38 33-24-3 12-33 24',ink)
   +p('M281 133h34l-4 24h-26Z','#ebab55')+p('M110 84l6 8m-23-9 2 9M70 84l-12 8m165-31 9-1m-10-9 10-7','none',1.7))
   +star(79,55,.78,ink)+star(349,55,.83,ink)
 }else if(n===2){
   bg='#bcd9d1'
   content=spot(326,65,40,'#fff3cd')+cloud(-50,25,.92,'#e8ebd7')+cloud(147,39,.52,'#edf0da')
   +path('M0 146V80l46-8 20 4 51-23 29 8 14-3 56 33 47-10 39 9 47-12 45-6 86-45v126Z','#89bcb0')
   +path('M0 86l49-6 16 3 50-29-30 30-37 7ZM131 62l49 37-72-18Z','#e8eee2')
   +path('M0 163V42l44 28 31 24 15-5 83 28 19-3 40 9 87-24 25 2 34-22 102-19v117Z','#56958c')
   +path('M0 163V90l76 17 35-6 38 15 42 3 30 16 60-17 100-13 40-17 59 9v80Z','#367b76')
   +path('M0 130h480v100H0Z','#82baaa')
   +seq(16,i=>path('M'+(i*29%390)+' '+(133+(i*11%48))+'h'+(15+22*Math.sin(i*.5)),'none','stroke="#f7f6d9" stroke-width="1.5" opacity=".75"'))
   +path('M0 111Q86 128 166 166l100 30 214-57v76H0Z','#215d55')
   +path('M235 174l70-20 55-28 120-22v112H135Z','#60926b')
   +treeRow('#123f3e',190,12,.7)+group(290,110,1,path('M7 18h51v22H7Z','#fde7b2')+path('M7 18l12-18 17 18v22H7Z','#fdf5dc')+path('M0 20L18-2H52L68 20H34L18 3 5 20Z','#ba573b')+path('M39 1v-9h6v9M17 40V26h8v14m18-10v-7h9v7Z','#3b443a'))
   +seq(14,i=>pine(i*13,56+Math.sin(i*.9)*17+i*7,1.92-i*.08,'#133e3b'))+seq(10,i=>pine(480-i*14,38+i*11+Math.sin(i)*20,2.6-i*.16,'#193f38'))+birds(205,52)
 }else if(n===3){
   bg='#f1b699'
   content=spot(250,103,90,'#fac9ac')+group(138,16,.96,p('M-18 150l69-21 185 21-74 24-154-10Z',ink)
   +p('M30 13L143 6L179 23V117L148 129H28Z','#efe9d5',3)+p('M143 6V126L148 129L179 117V23Z','#cfb39a',2.5)
   +p('M46 27Q83 19 127 23Q133 55 128 92Q80 97 45 92Q40 54 46 27Z','#282d31',3)+p('M55 42l12 9-12 9m19 3h18m-37 16h38m10 0h9','none',3).replace(ink,'#ffe3a6')
   +p('M59 126v10h73v-9M87 110h41M152 43l19 5m-19 2 19 5m-19 3 19 5m-19 3 19 5','none',3)+spot(47,110,4,ink)
   +p('M6 133h129l17 18H-4Zm-10 18 156 0v8H-4Z','#f8ecda',2.5)
   +seq(12,i=>p('M'+(12+i*10)+' 136l-2 6','none',3))
   +p('M9 146h121m47-6q-7-13 18-12 31 3 20-28-10-10-35 3','none',2.5)+p('M161 151q18-30 34-2l-4 7h-28Z',paper))
   +star(92,71,1.28,ink)+star(370,129,.78,ink)+star(340,44,.8,ink)+p('M100 142l-30-15m23 1-12-13m239-67 12-10m-14-1 6-14','none',2)
 }else if(n===4){
   bg='#c4b7e5'
   content=seq(34,i=>star(i*137%471,i*43%190,.28+i%7*.07,i%2?'#fff9de':'#67558d'))
   +group(98,64,.97,spot(0,0,26,'#f8cb8a')+p('M-28-6q-32 19 34 12 69-14 26-13M-17-17l31 6M-22-10l11 2','none',1.8),-19)
   +path('M214 114l21 27-68 77h-82l61-27Z','#ece6fb')+cloud(-40,155,1.8,'#e8e2fb')+cloud(306,165,2,'#e4ddf8')+cloud(60,181,2,'#f5f1ff')
   +group(269,89,1.05,p('M-22 7q-32 24-20 58l25-21 34 1 28 18q9-32-23-55Z','#e07951',2.6)
   +p('M-25 39Q-42-19 0-83Q42-19 25 39Z',paper,2.7)+p('M-18-48L0-83l18 35Z','#eb825e',2.2)+spot(0,-14,15,ink)+spot(0,-14,12,'#8fb7dc')+spot(4,-18,4,paper)
   +p('M-15 40h30v8h-30Z',ink)+p('M-11 49q-15 15 11 46 23-29 12-46Z','#f7b455',2.5)+p('M0 56q-9 5 0 24 11-15 0-24Z',paper),43)
   +p('M311 107l29-29m-32 41 10-11M211 49l20-19M191 77l29-29','none',1.5)
 }else{
   bg='#f6cb78'
   content=spot(135,76,50,'#fff2c7')+cloud(205,36,.97,'#fce5a2')+cloud(-13,69,.65,'#ffedb9')+birds(239,59)
   +path('M0 79l42 18 37-6 41 21 41-5 73 6 83-36 26 6 51-11 86-39v160H0Z','#e39a57')
   +path('M0 132l107-18 137 14 134-22 102-42v112H0Z','#b66a43')
   +path('M0 142h480v70H0Z','#874e35')
   +group(30,105,1,p('M-52 5h371q28 3 45 34H-52Z','#fef1cc',2)+p('M-53 30h409l9 9H-53Z','#c65236')+seq(14,i=>p('M'+(i*26-28)+' 12h18v12h-18z','#34393a',1.2))+p('M79 5v34M211 5v34M-49 40h542m-542 7h540','none',2.5))
   +p('M426 155V22m-24 17h45m-41 13h36M56 109V34m-20 12h45M-1 29Q20 43 56 43Q247 95 428 34l53-14M-1 65Q252 106 424 48l58-5','none',2.5)
   +treeRow('#473f32',171,9,1)+seq(5,i=>pine(8+i*14,120+Math.cos(i)*22,1.5,'#3d3a30'))
 }
 return '<svg class="illustration" viewBox="0 0 480 204" width="480" height="204" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="480" height="204" fill="'+bg+'"/>'+content+'</svg>'
}
