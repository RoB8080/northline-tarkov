import {useLayoutEffect,useRef,useState} from 'react'

// Native top-layer dialogs (feedback, quick search) and portalled Base UI
// surfaces own Escape themselves. Block the same event from reaching the map,
// even if a dialog unmounts before the window's bubble handler.
const layers=new Set<()=>void>()
const handled=new WeakSet<KeyboardEvent>()
export function layerActive(event?:KeyboardEvent){
 return layers.size>0||!!event&&(event.defaultPrevented||handled.has(event))
}
export function dismissLayers(){
 for(const close of [...layers].reverse())close()
}
const mark=(e:KeyboardEvent)=>{if(e.key==='Escape')handled.add(e)}
export function useLayer(active:boolean,close:()=>void){
 const latest=useRef(close)
 useLayoutEffect(()=>{latest.current=close})
 useLayoutEffect(()=>{
  if(!active)return
  const dismiss=()=>latest.current()
  layers.add(dismiss)
  window.addEventListener('keydown',mark,true)
  return ()=>{
   layers.delete(dismiss)
   if(!layers.size)window.removeEventListener('keydown',mark,true)
  }
 },[active])
}
export function usePopup(change?:(value:boolean)=>void){
 const [open,set]=useState(false)
 const onOpenChange=(value:boolean)=>{set(value);change?.(value)}
 useLayer(open,()=>onOpenChange(false))
 return {open,onOpenChange}
}
