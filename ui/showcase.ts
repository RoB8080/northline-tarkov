// Shared by the static, React-free home page and both first-run guides.
export const slides=[
 {image:new URL('./showcase/floors.webp',import.meta.url).href,
  title:['分层地图','3D maps'],alt:['工厂一层的室内剖面、出生点、撤离点和跨层锁门标记','Factory ground floor with spawns, extracts and locked doors on adjacent floors'],
  copy:['在 14 张地图上查看出生点、撤离点和锁门。放大建筑，逐层查看房间与地下通道。','Find spawns, extracts and locked doors across 14 maps. Zoom in to explore rooms and tunnels floor by floor.']},
 {image:new URL('./showcase/quests.webp',import.meta.url).href,
  title:['任务追踪','Quests'],alt:['按地图列出的任务子目标与所需物品','Quest objectives and supplies grouped by map'],
  copy:['按地图筛选子目标，逐项勾选、计数，点击高亮对应楼层。日志自动同步任务，用 NL: 码迁移任务和藏身处进度。','Check off objectives by map and highlight their floor. Sync quests from logs. Move quest and hideout progress with an NL: code.']},
 {image:new URL('./showcase/items.webp',import.meta.url).href,
  title:['物品速查','Items'],alt:['复合维生素的市场价格与任务、藏身处需求','Multivitamin prices and quantities needed for quests and the hideout'],
  copy:['对比跳蚤市场与商人收购价，核对任务和藏身处还缺多少，再一键查看物品刷新点。','Compare flea and trader prices, check quest and hideout needs, then jump to loot locations on the map.']},
 {image:new URL('./showcase/position.webp',import.meta.url).href,
  title:['截图定位','Position'],alt:['地图上的截图位置与朝向标记','The location and heading from an in-game screenshot'],
  copy:['选好截图目录，在游戏中按截图键即可标出位置与朝向。定位只在本机读取截图文件名，不读内存、不改游戏文件。','Take an in-game screenshot to mark your position and heading. Northline reads filenames locally without accessing game memory.']}
] as const

export function mountShowcase(host:HTMLElement,auto:boolean){
 const events=new AbortController(),{signal}=events
 const motion=matchMedia('(prefers-reduced-motion: reduce)')
 let current=0,lang=0,playing=auto&&!motion.matches,hover=false,focus=false
 let timer:number|undefined
 function el<T extends keyof HTMLElementTagNameMap>(tag:T,parent:HTMLElement,cls=''){
  const node=document.createElement(tag)
  node.className=cls
  parent.append(node)
  return node
 }
 function button(parent:HTMLElement,cls:string,action:()=>void){
  const b=el('button',parent,cls)
  b.type='button'
  b.onclick=action
  return b
 }
 const tabs=el('div',host,'showTabs')
 tabs.setAttribute('role','tablist')
 const choices=slides.map((_,i)=>{
  const tab=button(tabs,'showTab',()=>select(i))
  tab.setAttribute('role','tab')
  tab.id='feature-'+i
  tab.setAttribute('aria-controls','feature-panel')
  tab.onkeydown=event=>{
   const next=({ArrowRight:i+1,ArrowLeft:i-1,Home:0,End:slides.length-1} as Record<string,number>)[event.key]
   if(typeof next!=='number')return
   event.preventDefault()
   select(next)
   choices[current].focus()
  }
  return tab
 })
 const panel=el('div',host,'showPanel')
 panel.id='feature-panel'
 panel.setAttribute('role','tabpanel')
 const frame=el('div',panel,'showFrame')
 const pic=el('img',frame)
 pic.fetchPriority='high'
 const copy=el('p',panel)
 const controls=el('div',host,'showControls')
 const prev=button(controls,'showPrev',()=>select(current-1))
 const dots=slides.map((_,i)=>button(controls,'showDot',()=>select(i)))
 const next=button(controls,'showNext',()=>select(current+1))
 const play=auto?button(controls,'showPlay',()=>{playing=!playing;schedule()}):null
 function schedule(){
  clearTimeout(timer)
  if(play){
   play.dataset.playing=String(playing)
   play.setAttribute('aria-label',playing?['暂停轮播','Pause slideshow'][lang]:['自动轮播','Play slideshow'][lang])
  }
  panel.setAttribute('aria-live',playing?'off':'polite')
  if(playing&&!hover&&!focus&&!document.hidden)timer=window.setTimeout(()=>select(current+1,false),7500)
 }
 function select(index:number,manual=true){
  if(manual)playing=false
  current=(index+slides.length)%slides.length
  choices.forEach((tab,i)=>{
   tab.setAttribute('aria-selected',String(i===current))
   tab.tabIndex=i===current?0:-1
   dots[i].setAttribute('aria-current',String(i===current))
  })
  panel.setAttribute('aria-labelledby',choices[current].id)
  const row=slides[current]
  copy.textContent=row.copy[lang]
  pic.alt=row.alt[lang]
  if(pic.src!==row.image){
   pic.onload=()=>{if(!motion.matches)pic.animate([{opacity:.45},{opacity:1}],{duration:300})}
   pic.src=row.image
  }
  schedule()
 }
 function translate(en:boolean){
  lang=en?1:0
  const label=en?'Feature preview':'功能预览'
  host.setAttribute('aria-label',label)
  tabs.setAttribute('aria-label',label)
  prev.setAttribute('aria-label',en?'Previous feature':'上一项')
  next.setAttribute('aria-label',en?'Next feature':'下一项')
  slides.forEach((row,i)=>{
   choices[i].textContent=row.title[lang]
   dots[i].setAttribute('aria-label',(en?'Show ':'查看')+row.title[lang])
  })
  select(current,false)
 }
 host.addEventListener('mouseenter',()=>{hover=true;schedule()},{signal})
 host.addEventListener('mouseleave',()=>{hover=false;schedule()},{signal})
 host.addEventListener('focusin',()=>{focus=true;schedule()},{signal})
 host.addEventListener('focusout',()=>{focus=false;schedule()},{signal})
 document.addEventListener('visibilitychange',schedule,{signal})
 motion.addEventListener('change',()=>{if(motion.matches){playing=false;schedule()}},{signal})
 return {translate,destroy(){clearTimeout(timer);events.abort();host.replaceChildren()}}
}
