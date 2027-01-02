import {layerActive} from './components/ui/layers'
import {placeCard} from './overlay-kit/position'
import {useLayoutEffect,useEffect,useMemo,useRef,useState} from 'react'
import type {Bundle,Goal,Task} from './types'
import type {Hit} from './overlay'
import {activeExits,type Exit} from './extracts'
import {uiText} from './i18n'
import {indexQuestZones,planZones,type Target,type Hazard} from './zones'
import './zones.css'

type Focus=Target&{x:number;y:number}
function target(h?:Hit|null):Focus|undefined{
 const a=h?.anchor
 if(!h||!a)return
 const tasks=a.members??(a.goal?[a.goal]:undefined)
 if(a.exit||a.transit||tasks)return {exit:a.exit,transit:a.transit,tasks,x:h.sx,y:h.sy}
}
export function useZoneSelection(bundle:Bundle,on:string[],enabled:boolean,en:boolean,catalog:Task[],hazards?:Hazard[],points?:Goal[],pin?:Goal){
 const [hot,hover]=useState<Focus>(),[pinned,lock]=useState<Focus>(),[row,emphasize]=useState<Exit>()
 const active=hot??pinned,exit=active?.exit
 const leave=useRef(0),card=useRef<HTMLDivElement>(null)
 const cancel=()=>clearTimeout(leave.current)
 const clearHover=()=>{cancel();hover(undefined);emphasize(undefined)}
 const reset=()=>{clearHover();lock(undefined)}
 useEffect(()=>{reset();return cancel},[bundle,enabled])
 useEffect(()=>{
  if(!active)return
  const close=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!layerActive(e))reset()}
  document.addEventListener('keydown',close)
  return ()=>document.removeEventListener('keydown',close)
 },[active])
 const entries=exit?.exits.filter(e=>on.includes(e.faction??'unknown'))
 const single=row&&entries?.includes(row)?row:undefined
 const index=useMemo(()=>indexQuestZones(catalog,bundle.data),[catalog,bundle.data])
 const plan=useMemo(()=>{
  if(!enabled)return hazards?planZones(bundle,on.filter(k=>k!=='exit-zones'),undefined,undefined,index,hazards):[]
  const tasks=points??(pin?[pin]:undefined)
  return planZones(bundle,on,active??(tasks?{tasks}:undefined),single,index,hazards)
 },[bundle,on,enabled,points,pin,active,single,index,hazards])
 function point(h:Hit|null){
  if(!enabled)return
  cancel()
  const next=target(h)
  if(next){
   hover(prev=>prev?.exit&&prev.exit===next.exit||prev?.transit&&prev.transit===next.transit||
    prev?.tasks&&prev.tasks[0]===next.tasks?.[0]?prev:next)
   emphasize(undefined)
  }else leave.current=window.setTimeout(()=>{hover(undefined);emphasize(undefined)},140)
 }
 function select(h:Hit|null){
  if(!enabled)return
  const next=target(h)
  lock(next?.exit||next?.transit?next:undefined)
  if(!next)reset()
  else if(next.tasks){cancel();hover(undefined);emphasize(undefined)}
 }
 function position(hits:Hit[],width:number,height:number){
  const panel=card.current
  if(!panel||!exit)return
  const at=hits.find(h=>h.anchor?.exit===exit)
  panel.hidden=!at
  if(!at)return
  const level=at.ghost?at.tag:undefined
  if(level!==panel.dataset.level){if(level)panel.dataset.level=level;else delete panel.dataset.level}
  const left=at.sx+panel.offsetWidth+28>width?at.sx-panel.offsetWidth-22:at.sx+22
  placeCard(panel,left,at.sy-24)
 }
 useLayoutEffect(()=>{
  const el=card.current
  if(!el||!active)return
  placeCard(el,active.x+el.offsetWidth+28>el.parentElement!.clientWidth?active.x-el.offsetWidth-22:active.x+22,active.y-24)
 },[active,entries])
 const details=enabled&&active&&exit&&entries?.length?
  <div className="lootTip exitTip areaCard" ref={card} role="group" aria-label={en?'Extraction zones':'撤离区详情'}
   onPointerEnter={cancel}
   onPointerLeave={()=>{emphasize(undefined);point(null)}} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))point(null)}}>
   {entries.map(e=>{
    const [title,...extra]=activeExits({...exit,exits:[e]},on,bundle.data.key,en)!.title.split('\n')
    return <button key={e.id+':'+e.faction} type="button" data-side={e.faction} onPointerMove={()=>emphasize(e)} onPointerLeave={()=>emphasize(undefined)}
      onFocus={()=>{cancel();emphasize(e)}} onBlur={()=>emphasize(undefined)}>
      <strong data-side={e.faction}>{uiText(title)}</strong>
      {extra.filter(Boolean).map((line,j)=><span key={j}>{uiText(line)}</span>)}
    </button>
   })}
  </div>:null
 return {plan,details,position,point,select,clearHover,reset}
}
