import {drawer,fit,safeArea,type Box,type Side} from './layout'

function boxOf(el:HTMLElement,root:HTMLElement):Box{
 const r=el.getBoundingClientRect(),base=root.getBoundingClientRect()
 return {x:Math.round(r.left-base.left),y:Math.round(r.top-base.top),w:el.offsetWidth,h:el.offsetHeight}
}
const corner='[data-corner]'
const group='[data-window]',drawerItem='[data-drawer]'
const visible=(root:HTMLElement,selector:string)=>Array.from(root.querySelectorAll<HTMLElement>(selector)).filter(e=>e.offsetWidth&&!e.inert)
export function obstacles(root:HTMLElement){
 return visible(root,group+','+drawerItem+','+corner).map(el=>boxOf(el,root))
}
function place(el:HTMLElement,box:Box,root:HTMLElement){
 const base=el.offsetParent as HTMLElement|null
 const off=base&&base!==root?boxOf(base,root):{x:0,y:0}
 const left=box.x-off.x,top=box.y-off.y
 if(el.style.left!==left+'px')el.style.left=left+'px'
 if(el.style.top!==top+'px')el.style.top=top+'px'
}
export function placeCard(el:HTMLElement,x:number,y:number){
 const root=el.parentElement!
 const safe=safeArea(root.clientWidth,root.clientHeight)
 const next=fit({x,y,w:el.offsetWidth,h:el.offsetHeight},safe,obstacles(root))
 place(el,next,root)
}
// Docked windows use flex layout. Only the detached windows and their flyouts
// need projection into viewport coordinates, including panels in other roots.
export function arrange(root:HTMLElement){
 if(!root.clientWidth)return
 const safe=safeArea(root.clientWidth,root.clientHeight)
 const windows=visible(root,group)
 const used:Box[]=[]
 const anchors=new Map<string,Box>()
 for(const el of windows.sort((a,b)=>Number(a.dataset.side==='float')-Number(b.dataset.side==='float'))){
  let box=boxOf(el,root)
  if(el.dataset.side==='float'&&!el.hasAttribute('data-drag')){
   box=fit({...box,x:Number(el.dataset.x),y:Number(el.dataset.y)},safe,used)
   place(el,box,root)
  }
  anchors.set(el.dataset.window!,box)
  used.push(box)
 }
 for(const el of visible(root,drawerItem)){
  const id=el.dataset.drawer!
  const owner=windows.find(w=>w.dataset.window===id),anchor=anchors.get(id)
  if(!anchor||!owner)continue
  const natural=el.style.getPropertyValue('--ok-slot')?Math.max(el.offsetHeight,el.scrollHeight+2):el.offsetHeight
  const box=drawer(anchor,{w:el.offsetWidth,h:natural},safe,used,owner.dataset.side as Side)
  if(box.h<natural)el.style.setProperty('--ok-slot',box.h+'px')
  else el.style.removeProperty('--ok-slot')
  place(el,box,root)
  used.push(box)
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
 const selector=group+','+drawerItem+','+corner
 function sync(){
  const nodes=new Set([root,...root.querySelectorAll<HTMLElement>(selector)])
  for(const el of tracked)if(!nodes.has(el)){resize.unobserve(el);tracked.delete(el)}
  for(const el of nodes)if(!tracked.has(el)){resize.observe(el);tracked.add(el)}
  arrange(root)
 }
 const changes=new MutationObserver(records=>{
  if(records.some(r=>r.type==='attributes'?r.target instanceof Element&&r.target.matches(selector):
   [...r.addedNodes,...r.removedNodes].some(n=>n instanceof Element&&(n.matches(selector)||n.querySelector(selector)))))sync()
 })
 changes.observe(root,{childList:true,subtree:true,attributeFilter:['hidden','inert','data-side','data-folded','data-x','data-y']})
 sync()
 return ()=>{clearTimeout(timer);delete root.dataset.resizing;changes.disconnect();resize.disconnect()}
}
