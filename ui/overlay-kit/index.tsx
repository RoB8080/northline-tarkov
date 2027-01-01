import {storage as preferencesStore} from '../platform/storage.ts'
import {layerActive} from '../components/ui/layers'
import {createContext,useContext,useLayoutEffect,useRef,useState,type ReactNode,type PointerEvent} from 'react'
import {GripVertical} from 'lucide-react'
import {clampBox,cleanKey,drop,magnet,restore,safeArea,type Placement} from './layout'
import {arrange,observeLayout} from './position'
import './kit.css'

type Controller={
 en:boolean;placement:Placement;update:(p:Placement)=>void
}
const Context=createContext<Controller|null>(null)
const resetEvent='overlay-layout-reset'
export function resetLayout(key:string){
 try{preferencesStore.removeItem(key)}catch{/* Storage disabled */}
 window.dispatchEvent(new CustomEvent(resetEvent,{detail:key}))
}
type ManagerProps={storageKey:string;defaults:Placement;en:boolean;active:boolean;className:string;children:ReactNode}
export function OverlayLayoutManager({storageKey,defaults,en,active,className,children}:ManagerProps){
 const root=useRef<HTMLDivElement>(null)
 const [placement,save]=useState(()=>{
  try{return restore(preferencesStore.getItem(storageKey),defaults)}catch{return defaults}
 })
 const [clean,hide]=useState(false)
 const update=(p:Placement)=>{
  save(p)
  try{preferencesStore.setItem(storageKey,JSON.stringify(p))}catch{/* Session only */}
 }
 useLayoutEffect(()=>{
  const reset=(event:Event)=>{
   if((event as CustomEvent).detail!==storageKey)return
   save(defaults);hide(false)
  }
  window.addEventListener(resetEvent,reset)
  return ()=>window.removeEventListener(resetEvent,reset)
 },[storageKey,defaults])
 useLayoutEffect(()=>{
  if(!active)return
  const keys=(e:KeyboardEvent)=>{
   if(!cleanKey(e,e.target instanceof HTMLElement?e.target:null)||layerActive(e))return
   e.preventDefault();hide(v=>!v)
  }
  const dispose=observeLayout(root.current!)
  window.addEventListener('keydown',keys)
  return ()=>{dispose();window.removeEventListener('keydown',keys)}
 },[active])
 return <Context.Provider value={{placement,update,en}}>
  <div ref={root} className={className} data-overlay-root="" data-clean={clean&&active}>
   {(['left','right'] as const).map(side=><div key={side} data-hint={side} className="okHint" aria-hidden="true">
    <span>{side==='left'?(en?'Dock left':'停靠左侧'):(en?'Dock right':'停靠右侧')}</span>
   </div>)}
   {children}
  </div>
 </Context.Provider>
}
type WindowProps={label:string;children:ReactNode}
export function OverlayWindow({label,children}:WindowProps){
 const {placement:p,update,en}=useContext(Context)!
 const win=useRef<HTMLDivElement>(null)
 const drag=useRef<{x:number;y:number;startX:number;startY:number;left:number;top:number;root:HTMLElement}|undefined>(undefined)
 function start(e:PointerEvent<HTMLButtonElement>){
  if(e.button||!e.isPrimary)return
  const el=win.current!,root=el.closest<HTMLElement>('[data-overlay-root]')!
  const rect=el.getBoundingClientRect()
  drag.current={startX:e.clientX,startY:e.clientY,left:rect.left,top:rect.top,x:e.clientX-rect.left,y:e.clientY-rect.top,root}
  e.currentTarget.setPointerCapture(e.pointerId)
 }
 function move(e:PointerEvent<HTMLButtonElement>,release=false,cancel=false){
  if(!drag.current||!e.isPrimary)return
  const {root,x,y,startX,startY,left,top}=drag.current,el=win.current!
  if(!el.hasAttribute('data-drag')&&Math.hypot(e.clientX-startX,e.clientY-startY)<4){
   if(release)drag.current=undefined
   return
  }
  el.dataset.drag=''
  const r=root.getBoundingClientRect()
  const px=e.clientX-r.left,py=e.clientY-r.top
  const pos=clampBox({x:px-x,y:py-y,w:el.offsetWidth,h:el.offsetHeight},safeArea(r.width,r.height))
  const edge=px-x<30?0:px-x+el.offsetWidth>r.width-30?r.width:px
  if(!release){
   el.style.translate=pos.x+r.left-left+'px '+(pos.y+r.top-top)+'px'
   root.dataset.snap=magnet(edge,r.width)
   return
  }
  drag.current=undefined;delete root.dataset.snap;delete el.dataset.drag;el.style.translate=''
  if(!cancel)update(drop(p,{x:pos.x,y:pos.y},edge,r.width))
  if(cancel)arrange(root)
 }
 const grip=en?'Drag to dock. Use arrow keys to dock left or right.':'拖动停靠，也可用左右方向键贴边'
 return <div className="okWindow" role="group" aria-label={label} ref={win}
  data-window="" data-side={p.side} data-x={p.x} data-y={p.y}>
    <button className="okControl okGrip" aria-label={grip+' '+label} title={grip} onPointerDown={start}
     onPointerMove={e=>move(e)} onPointerUp={e=>move(e,true)} onLostPointerCapture={e=>move(e,true,true)}
     onKeyDown={e=>{
      if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
       e.preventDefault();e.stopPropagation();update({...p,side:e.key==='ArrowLeft'?'left':'right'})
      }
     }}><GripVertical/></button>
    {children}
 </div>
}
