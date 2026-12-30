import {startTransition,useCallback,useEffect,useRef,useState} from 'react'
import {afterFirstFrame,intent} from './preheat'
import type {MapLoad} from './map-load'
import {warmFieldWorker} from './v3/runtime.mjs'
import {modes,type Game} from './profile'
import {catalog} from './item-index'

// Keep visited pages mounted as before (including their scroll/selection state).
// Loading the stash module never invokes the desktop stash reader.
const modules={
 tasks:()=>import('./Tasks').then(m=>m.Tasks),
 items:()=>import('./Items').then(m=>m.Items),
 stash:()=>import('./Stash').then(m=>m.Stash),
 profile:()=>import('./ProfilePage').then(m=>m.ProfilePage)
}
type Key=keyof typeof modules
type Panels={[K in Key]?:Awaited<ReturnType<typeof modules[K]>>}
function panelKey(tab:string){
 if(tab==='hideout')return 'items'
 return Object.hasOwn(modules,tab)?tab as Key:undefined
}

export function usePanels(page:string,load:MapLoad|undefined,game:Game,warmCatalog:(mode:Game)=>Promise<void>){
 const [panels,show]=useState<Panels>({})
 const [failed,fail]=useState<Key>()
 const pending=useRef(new Map<Key,Promise<void>>())
 const hover=useRef(intent()).current
 const warm=useCallback((tab:string)=>{
  const key=panelKey(tab)
  if(!key)return
  if(key==='items'||key==='tasks')void catalog(game).catch(()=>{})
  const active=pending.current.get(key)
  if(active)return active
  const start=performance.now()
  const result=modules[key]().then(component=>{
   performance.measure('nl:panel-'+key,{start})
   startTransition(()=>show(prev=>({...prev,[key]:component})))
  }).catch(()=>{
   pending.current.delete(key)
   fail(key)
  })
  pending.current.set(key,result)
  return result
 },[game])
 useEffect(()=>{
  void warm(page)
  return hover.cancel
 },[page,warm,hover])
 useEffect(()=>{
  if(!load||page!=='map')return
  return afterFirstFrame(load,[
   warmFieldWorker,()=>warm('tasks'),()=>warm('items'),
   ...modes.filter(m=>m!==game).map(m=>()=>warmCatalog(m))
  ])
 },[load,page,warm,game,warmCatalog])
 function hints(tab:string){
  const hint=()=>hover.hint(()=>{if(load?.snapshot().status!=='busy')void warm(tab)})
  return {onPointerEnter:hint,onFocus:hint,onBlur:hover.cancel,onPointerLeave:hover.cancel}
 }
 const active=panelKey(page)
 return {...panels,hints,waiting:active&&!panels[active],
  retry:active&&failed===active?()=>{fail(undefined);void warm(page)}:undefined}
}
