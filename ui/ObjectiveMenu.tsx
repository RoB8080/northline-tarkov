import {layerActive} from './components/ui/layers'
import {Star,EyeOff,MessageSquarePlus} from 'lucide-react'
import {keyOf,flip,type RaidTools} from './raid-marks'
import type {Goal} from './types'
import {useEffect,useRef,useState} from 'react'
import {Check,FileText,ChevronRight} from 'lucide-react'
import {description,goalDone} from './objectives'
import {taskPlace} from './places'
import {levelTag} from './marker-level'
import type {Journal} from './TaskPeek'
export type Action={point?:Goal;task:string;id:string;name:string}
export type Menu={x:number;y:number;items:Action[]}
export function ObjectiveMenu({menu,q,close,en,done,tools,report}:{tools:RaidTools;report:(a:Action)=>void;menu:Menu;q:Journal;close:(value:undefined)=>void;en:boolean;done:(a:Action)=>void}){
 const ref=useRef<HTMLDivElement>(null)
 const multi=menu.items.length>1
 const locations=menu.items.some(a=>a.point?.uid!==menu.items[0].point?.uid)
 const [choice,select]=useState(multi?-1:0)
 const [top,move]=useState(0)
 useEffect(()=>{
  function outside(e:Event){if(!ref.current?.contains(e.target as Node))close(undefined)}
  function escape(e:KeyboardEvent){if(e.key==='Escape'&&!layerActive(e))close(undefined)}
  window.addEventListener('pointerdown',outside,true)
  window.addEventListener('keydown',escape)
  window.addEventListener('wheel',outside,true)
  return ()=>{window.removeEventListener('pointerdown',outside,true);window.removeEventListener('keydown',escape);window.removeEventListener('wheel',outside,true)}
 },[close])
 const action=menu.items[choice]
 const priority=action&&tools.marks.priority.includes(keyOf(action))
 const summary=(a:Action)=>description(a.id,en)??a.name
 const x=Math.min(menu.x,innerWidth-(multi?292:252)),y=Math.max(64,Math.min(menu.y,innerHeight-(multi?Math.min(300,menu.items.length*32+40):202)-12))
 return <div ref={ref} className="goalMenu" style={{left:x,top:y}} onContextMenu={e=>e.preventDefault()}>
 {multi&&<div className="goalChoice" onScroll={()=>select(-1)}><small>{en?'Select objective':'选择目标'}</small>
 {menu.items.map((a,i)=>{
  const pick=(el:HTMLElement)=>{select(i);move(Math.min(el.getBoundingClientRect().top-y,innerHeight-y-176))}
  const location=a.point&&locations?taskPlace(a.point,en)+' '+levelTag(a.point.floor):''
  return <button key={JSON.stringify([a.point?.uid,a.task,a.id])} title={[a.name,location,summary(a)].filter(Boolean).join(' / ')} aria-expanded={choice===i} onFocus={e=>pick(e.currentTarget)} onMouseEnter={e=>pick(e.currentTarget)} onClick={e=>pick(e.currentTarget)}>
  <b>{location?(a.point?.priority?'★ ':'')+(i+1)+' '+location:a.name}</b><span>{summary(a)}</span><ChevronRight size={14}/></button>
 })}</div>}
 {action&&<div className="goalAction" style={multi?{position:'absolute',top,[x+532>innerWidth?'right':'left']:'100%'}:{}}>
 {!multi&&<small title={summary(action)}>{summary(action)}</small>}
 {!action.point?.preview&&<><button onClick={()=>{if(!goalDone(q.log,action.task,action.id))done(action);close(undefined)}}><Check size={15}/>{en?'Mark done':'完成此目标'}</button>
 <button onClick={()=>{tools.patch({priority:flip(tools.marks.priority,keyOf(action))});close(undefined)}}><Star size={15}/>{priority?(en?'Unpin':'取消优先'):(en?'Prioritize':'设为优先')}</button>
 <button onClick={()=>{tools.hide(action,en?'Hidden for raid':'本局已隐藏');close(undefined)}}><EyeOff size={15}/>{en?'Hide now':'本局隐藏'}</button></>}
 <button onClick={()=>{close(undefined);q.show(action.task)}}><FileText size={15}/>{en?'Task details':'任务详情'}</button>
 <button onClick={()=>{close(undefined);report(action)}}><MessageSquarePlus size={15}/>{en?'Report issue':'反馈问题'}</button>
 </div>}
 </div>
}
export function UndoGoal({action,q,en,close}:{action:Action;q:Journal;en:boolean;close:(value:undefined)=>void}){
 const [paused,pause]=useState(false)
 useEffect(()=>{if(!paused){const id=setTimeout(()=>close(undefined),4800);return()=>clearTimeout(id)}},[paused,action,close])
 if(!goalDone(q.log,action.task,action.id))return null
 return <div role="status" className="goalUndo" onMouseEnter={()=>pause(true)} onMouseLeave={()=>pause(false)}>
 <Check size={16}/>{en?'Objective complete':'目标已完成'}
 <button onClick={()=>{q.toggleGoal(action.id,action.task);close(undefined)}}>{en?'Undo':'撤销'}</button></div>
}
