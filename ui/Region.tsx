import {useEffect,useRef,useState} from 'react'
import {ChevronDown,Check} from 'lucide-react'
import {primaryMap,mapModes,primaryEntries,modeLabel} from './map-modes'
import type {MapEntry} from './types'
import {intent} from './preheat'
import {sceneKey,warmMap} from './v3/runtime.mjs'
import {uiText} from './i18n'

export function regionName(entries:MapEntry[],key:string,en:boolean){
 const id=primaryMap(key)
 if(id==='factory')return en?'Factory':'工厂'
 if(id==='end-of-the-line'&&en)return 'End of the Line'
 return uiText(entries.find(m=>m.key===id)?.name??id)
}

export function Region({current,entries,en,open}:{current:string;entries:MapEntry[];en:boolean;open:(k:string)=>void}){
 const [show,toggle]=useState(false)
 const hover=useRef(intent()).current
 useEffect(()=>hover.cancel,[hover,show,current])
 function hints(key:string){
  const hint=()=>hover.hint(()=>{
   const native=sceneKey(primaryMap(key))
   if(native&&key!==base)warmMap(native)
  })
  return {onPointerEnter:hint,onPointerLeave:hover.cancel,onFocus:hint,onBlur:hover.cancel}
 }
 const trigger=useRef<HTMLButtonElement>(null)
 const picker=useRef<HTMLDivElement>(null)
 const base=primaryMap(current),modes=mapModes(base),maps=primaryEntries(entries)
 const title=(id:string)=>regionName(maps,id,en)
 useEffect(()=>{
  if(!show)return
  const outside=(e:PointerEvent)=>{
   if(!picker.current?.contains(e.target as Node))toggle(false)
  }
  document.addEventListener('pointerdown',outside,true)
  return ()=>document.removeEventListener('pointerdown',outside,true)
 },[show])
 function close(){toggle(false);trigger.current?.focus()}
 return <>
 <div ref={picker} className="regionPicker" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))toggle(false)}}
  onKeyDown={e=>{
   if(e.key==='Escape'&&show){e.preventDefault();e.stopPropagation();close()}
   if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){
    e.preventDefault();e.stopPropagation()
    const items=[...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role=option]')]
    const i=items.indexOf(e.target as HTMLButtonElement)
    const index=e.key==='Home'?0:e.key==='End'?items.length-1:
     i<0?Math.max(0,maps.findIndex(m=>m.key===base)):(i+(e.key==='ArrowUp'?-1:1)+items.length)%items.length
    toggle(true)
    requestAnimationFrame(()=>items[index]?.focus())
   }
  }}>
  <button ref={trigger} type="button" className="mapCapsule" id="region" aria-haspopup="listbox" aria-expanded={show} aria-controls="region-list" onClick={()=>toggle(!show)}>
   <strong>{title(base)}</strong><ChevronDown/>
  </button>
  <div data-dropdown="" role="listbox" aria-label={en?'Map':'地图'} id="region-list" className="regionList scroll" hidden={!show}>
   {maps.map(m=><button key={m.key} {...hints(m.key)} data-map={m.key} role="option" tabIndex={-1} aria-selected={base===m.key} onClick={()=>{close();if(base!==m.key)open(m.key)}}>
    {title(m.key)}{base===m.key&&<Check/>}
   </button>)}
  </div>
 </div>
 {modes.length>1&&<div className="regionMode" role="group" aria-label={en?'Map mode':'地图模式'}>
  {modes.map(id=><button key={id} data-mode={id} aria-pressed={id===current} onClick={()=>{if(id!==current)open(id)}}>{modeLabel(id,en)}</button>)}
 </div>}
 </>
}
