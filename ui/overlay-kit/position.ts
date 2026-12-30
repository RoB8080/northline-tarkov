import {clampBox,dockSlots,dropdownSlots,fit,gap,safeArea,type Box,type Side} from './layout'

function boxOf(el:HTMLElement,root:HTMLElement):Box{
 const r=el.getBoundingClientRect(),base=root.getBoundingClientRect()
 return {x:Math.round(r.left-base.left),y:Math.round(r.top-base.top),w:el.offsetWidth,h:el.offsetHeight}
}
const corner='[data-corner]'
const selector='[data-window],[data-drawer],[data-strip],[data-dropdown],'+corner
const visible=(root:HTMLElement,selector:string)=>Array.from(root.querySelectorAll<HTMLElement>(selector)).filter(e=>e.offsetWidth&&!e.inert)
export function obstacles(root:HTMLElement){
 return visible(root,selector).map(el=>boxOf(el,root))
}
function place(el:HTMLElement,box:Box,root:HTMLElement){
 const base=el.offsetParent as HTMLElement|null
 const off=base&&base!==root?boxOf(base,root):{x:0,y:0}
 const left=box.x-off.x-(base?.clientLeft??0),top=box.y-off.y-(base?.clientTop??0)
 if(el.style.left!==left+'px')el.style.left=left+'px'
 if(el.style.top!==top+'px')el.style.top=top+'px'
}
export function placeCard(el:HTMLElement,x:number,y:number){
 const root=el.parentElement!
 const safe=safeArea(root.clientWidth,root.clientHeight)
 const next=fit({x,y,w:el.offsetWidth,h:el.offsetHeight},safe,obstacles(root))
 place(el,next,root)
}
export function arrange(root:HTMLElement){
 if(!root.clientWidth)return
 const safe=safeArea(root.clientWidth,root.clientHeight)
 const used:Box[]=[]
 const owner=root.querySelector<HTMLElement>('[data-window]')
 if(owner?.offsetWidth){
  const side=owner.dataset.side as Side
  const panel=visible(root,'[data-drawer]')[0]
  const list=visible(owner,'[data-dropdown]')[0]
  const strip=visible(root,'[data-strip]')[0]
  if(side==='float'&&!owner.hasAttribute('data-drag')){
   const room=(panel||list?180:0)+(strip?120:0)
   const point=clampBox({x:Number(owner.dataset.x),y:Number(owner.dataset.y),
    w:owner.offsetWidth,h:owner.offsetHeight+room},safe)
   place(owner,point,root)
  }
  const anchor=boxOf(owner,root)
  used.push(anchor)
  const slots=dockSlots(anchor,safe,side,strip?strip.scrollHeight+strip.offsetHeight-strip.clientHeight:0)
  let y=slots.y
  panel?.style.setProperty('--ok-slot',slots.menuHeight+'px')
  let drawer=panel?{x:slots.x(panel.offsetWidth),y,w:panel.offsetWidth,h:panel.offsetHeight}:undefined
  if(list){
   const button=boxOf(owner.querySelector<HTMLElement>('[aria-haspopup=listbox]')!,root)
   list.style.setProperty('--trigger-width',button.w+'px')
   list.style.setProperty('--ok-slot',slots.menuHeight+'px')
   const next=dropdownSlots(button,list.offsetWidth,drawer,{...safe,h:slots.y+slots.menuHeight-safe.y})
   drawer=next.drawer
   list.style.setProperty('--ok-slot',next.list.h+'px')
   place(list,next.list,root)
   const rect=boxOf(list,root)
   used.push(rect)
   if(slots.right?rect.x+rect.w+gap>safe.x+safe.w-(strip?.offsetWidth??0):rect.x<safe.x+(strip?.offsetWidth??0)+gap)
    y=rect.y+rect.h+gap
  }
  if(panel&&drawer){
   if(drawer.h<panel.offsetHeight)panel.style.setProperty('--ok-slot',drawer.h+'px')
   place(panel,drawer,root)
   used.push(drawer)
   y=Math.max(y,drawer.y+drawer.h+gap)
  }
  if(strip){
   strip.style.setProperty('--ok-slot',Math.max(0,safe.y+safe.h-y)+'px')
   const w=strip.offsetWidth
   const rect={x:slots.right?safe.x+safe.w-w:safe.x,y,w,h:strip.offsetHeight}
   place(strip,rect,root)
   used.push(rect)
  }
 }
 for(const el of visible(root,corner)){
  const y=el.dataset.corner==='bottom'?safe.y+safe.h-el.offsetHeight:safe.y
  const box=fit({x:safe.x,y,w:el.offsetWidth,h:el.offsetHeight},safe,used)
  place(el,box,root);used.push(box)
 }
 root.dispatchEvent(new Event('overlaylayout'))
}
export function observeLayout(root:HTMLElement){
 let timer=0
 const resize=new ResizeObserver(entries=>{
  if(entries.some(e=>e.target===root)){
   root.dataset.resizing=''
   clearTimeout(timer)
   timer=window.setTimeout(()=>{delete root.dataset.resizing;arrange(root)},145)
  }
  arrange(root)
 })
 const tracked=new Set<HTMLElement>()
 function sync(){
  const nodes=new Set([root,...root.querySelectorAll<HTMLElement>(selector)])
  for(const el of tracked)if(!nodes.has(el)){resize.unobserve(el);tracked.delete(el)}
  for(const el of nodes)if(!tracked.has(el)){resize.observe(el);tracked.add(el)}
  arrange(root)
 }
 const changes=new MutationObserver(records=>{
  if(records.some(r=>r.type==='attributes'?r.target instanceof Element&&(r.target===root||r.target.matches(selector)):
   [...r.addedNodes,...r.removedNodes].some(n=>n instanceof Element&&(n.matches(selector)||n.querySelector(selector)))))sync()
 })
 changes.observe(root,{childList:true,subtree:true,attributeFilter:['hidden','inert','data-clean','data-side','data-x','data-y']})
 sync()
 return ()=>{clearTimeout(timer);delete root.dataset.resizing;changes.disconnect();resize.disconnect()}
}
