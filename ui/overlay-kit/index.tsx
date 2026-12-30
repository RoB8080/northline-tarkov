import {createContext,useContext,useLayoutEffect,useRef,useState,type ReactNode,type PointerEvent} from 'react'
import {createPortal} from 'react-dom'
import {ChevronDown,ChevronUp,GripVertical,Pin,PinOff,X} from 'lucide-react'
import {clampBox,cleanKey,drop,magnet,restore,safeArea,type Layout,type Placement,type Side} from './layout'
import {arrange,observeLayout} from './position'
import './kit.css'

type Controller={
 en:boolean;layout:Layout;stack:string[]
 update:(id:string,p:Placement)=>void;focus:(id:string)=>void
}
const Context=createContext<Controller|null>(null)
const resetEvent='overlay-layout-reset'
export function resetLayout(key:string){
 try{localStorage.removeItem(key)}catch{/* Storage disabled */}
 window.dispatchEvent(new CustomEvent(resetEvent,{detail:key}))
}
export function OverlayDockRail({side,en}:{side:Exclude<Side,'float'>;en:boolean}){
 return <div data-rail={side} className="okRail">
  <div className="okHint" aria-hidden="true"><span>{side==='left'?(en?'Dock left':'停靠左侧'):(en?'Dock right':'停靠右侧')}</span></div>
 </div>
}
type ManagerProps={storageKey:string;defaults:Layout;en:boolean;active:boolean;className:string;children:ReactNode}
export function OverlayLayoutManager({storageKey,defaults,en,active,className,children}:ManagerProps){
 const root=useRef<HTMLDivElement>(null)
 const [layout,save]=useState(()=>{
  try{return restore(localStorage.getItem(storageKey),defaults)}catch{return defaults}
 })
 const [stack,raise]=useState(()=>Object.keys(defaults))
 const [clean,hide]=useState(false)
 const focus=(id:string)=>raise(old=>old.at(-1)===id?old:[...old.filter(v=>v!==id),id])
 const update=(id:string,p:Placement)=>{
  const next={...layout,[id]:p}
  save(next)
  try{localStorage.setItem(storageKey,JSON.stringify(next))}catch{/* Session only */}
 }
 useLayoutEffect(()=>{
  const reset=(event:Event)=>{
   if((event as CustomEvent).detail!==storageKey)return
   save(defaults);raise(Object.keys(defaults));hide(false)
  }
  window.addEventListener(resetEvent,reset)
  return ()=>window.removeEventListener(resetEvent,reset)
 },[storageKey,defaults])
 useLayoutEffect(()=>{
  if(!active)return
  const keys=(e:KeyboardEvent)=>{
   if(!cleanKey(e,e.target instanceof HTMLElement?e.target:null)||document.querySelector('dialog[open]'))return
   e.preventDefault();hide(v=>!v)
  }
  const dispose=observeLayout(root.current!)
  window.addEventListener('keydown',keys)
  return ()=>{dispose();window.removeEventListener('keydown',keys)}
 },[active])
 return <Context.Provider value={{layout,stack,update,focus,en}}>
  <div ref={root} className={className} data-overlay-root="" data-clean={clean&&active}>
   <OverlayDockRail side="left" en={en}/><OverlayDockRail side="right" en={en}/>
   <div data-rail="float"/>
   {children}
  </div>
 </Context.Provider>
}
type WindowProps={id:string;label:string;children:ReactNode;extra?:ReactNode;close?:()=>void;onFold?:()=>void}
export function OverlayWindow({id,label,children,extra,close,onFold}:WindowProps){
 const {layout,stack,update,focus,en}=useContext(Context)!
 const p=layout[id]
 const marker=useRef<HTMLSpanElement>(null)
 const win=useRef<HTMLDivElement>(null)
 // Keep portal targets stable when changing rail, including independent child roots.
 const [host]=useState(()=>document.createElement('div'))
 useLayoutEffect(()=>{
  const root=marker.current!.closest<HTMLElement>('[data-overlay-root]')!
  host.style.display='contents'
  root.querySelector('[data-rail="'+p.side+'"]')!.append(host)
  return ()=>{host.remove();delete root.dataset.snap}
 },[p.side,host])
 useLayoutEffect(()=>{
  const root=marker.current!.closest<HTMLElement>('[data-overlay-root]')!
  arrange(root)
 },[p])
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
  if(!cancel)update(id,drop(p,{x:pos.x,y:pos.y},edge,r.width))
  if(cancel)arrange(root)
 }
 function pin(){
  const el=win.current!,rect=el.getBoundingClientRect(),r=el.closest('[data-overlay-root]')!.getBoundingClientRect()
  const left=rect.left+rect.width/2<r.left+r.width/2
  update(id,p.side==='float'?{...p,side:left?'left':'right'}:
   {...p,side:'float',x:rect.left-r.left+(left?60:-60),y:rect.top-r.top+80})
 }
 const grip=en?'Drag to dock. Use arrow keys to dock left or right.':'拖动停靠，也可用左右方向键贴边'
 const detach=p.side==='float'?(en?'Dock to nearest edge':'停靠到最近一侧'):(en?'Float':'转为浮窗')
 const fold=p.folded?(en?'Expand':'展开'):(en?'Collapse':'折叠')
 return <><span ref={marker} hidden/>{createPortal(
  <div className="okWindow" role="group" aria-label={label} ref={win}
   data-window={id} data-side={p.side} data-x={p.x} data-y={p.y} data-folded={p.folded}
   style={{order:Object.keys(layout).indexOf(id),zIndex:15+stack.indexOf(id)}}
   onPointerDownCapture={()=>focus(id)} onFocusCapture={()=>focus(id)}>
   <div className="okRow">
    <button className="okControl okGrip" aria-label={grip+' '+label} title={grip} onPointerDown={start}
     onPointerMove={e=>move(e)} onPointerUp={e=>move(e,true)} onLostPointerCapture={e=>move(e,true,true)}
     onKeyDown={e=>{
      if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
       e.preventDefault();e.stopPropagation();update(id,{...p,side:e.key==='ArrowLeft'?'left':'right'})
      }
     }}><GripVertical/></button>
    <div className="okContent" hidden={p.folded}>{children}</div>
    {p.folded&&<strong>{label}</strong>}
    {!p.folded&&<button className="okControl okPin" onClick={pin} title={detach} aria-label={detach}>
     {p.side==='float'?<Pin/>:<PinOff/>}
    </button>}
    <button className="okControl okFold" title={fold} aria-label={fold} aria-expanded={!p.folded}
     onClick={()=>{if(!p.folded)onFold?.();update(id,{...p,folded:!p.folded})}}>
     {p.folded?<ChevronDown/>:<ChevronUp/>}
    </button>
    {close&&<button className="okControl" aria-label={en?'Close':'关闭'} onClick={close}><X/></button>}
   </div>
   {!p.folded&&extra}
  </div>,host)}</>
}
