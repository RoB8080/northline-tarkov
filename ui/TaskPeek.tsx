import {goalDone} from './objectives'
import {taskPlace} from './places'
import {locale as placeLocale} from './i18n'
import {useExiting} from './motion'
import {useLayoutEffect,useRef,useState,type MutableRefObject} from 'react'
import {ArrowRight,ChevronDown,Crosshair,KeyRound,X} from 'lucide-react'
import {TraderAvatar} from './TraderAvatar'
import {useLocale} from './Language'
import {uiText} from './i18n'
import {floorName} from './model'
import {modeName,type Game} from './profile'
import {cardPosition,description,materials,type Objective,type ObjectiveControls} from './objectives'
import type {Goal,Log,Status,Task} from './types'
import './task-peek.css'

export type Journal=ObjectiveControls&{game:Game;tasks:Task[];log:Log;get:(id:string)=>Status;show:(id:string)=>void}
export type Placement={points:Goal[];x:number;y:number;half:number}
export type MoveCard=(uid:string)=>[number,number,number]|undefined

export function TaskPeek({quests:q,placement,close,locate,anchor}:{
 quests:Journal;placement:Placement;close:()=>void;locate:(p:Goal)=>void;anchor:MutableRefObject<MoveCard>
}){
 const {points}=placement
 const [index,choose]=useState(points.length===1?0:-1)
 const [more,expand]=useState(false)
 const ref=useRef<HTMLDivElement>(null)
 const point=points[index],task=q.tasks.find(t=>t.id===point?.task)
 const en=useLocale()==='en'
 useLayoutEffect(()=>{
  const el=ref.current!
  const viewport=el.parentElement!
  let last=''
  function position(){
   const pos=anchor.current((point??points[0]).uid)
   const [x,y,half]=pos??[placement.x,placement.y,placement.half]
   let left=16,right=viewport.clientWidth-16
   for(const item of viewport.querySelectorAll<HTMLElement>('.mapDock,#map-guide,.localFloors,.qa-box')){
    if(!item.offsetWidth)continue
    if(item.classList.contains('localFloors'))left=item.offsetLeft+item.offsetWidth+12
    else right=Math.min(right,item.offsetLeft-12)
   }
   const width=Math.min(320,right-left)
   if(width<=0)return
   if(el.style.width!==width+'px')el.style.width=width+'px'
   const p=cardPosition(x,y,half,width,el.offsetHeight,left,right,viewport.clientHeight-72)
   const key=p.left+'/'+p.top
   if(key!==last){last=key;el.style.left=p.left+'px';el.style.top=p.top+'px'}
  }
  position()
  const obs=new ResizeObserver(position)
  obs.observe(el);obs.observe(viewport)
  viewport.addEventListener('questmove',position)
  function escape(e:KeyboardEvent){
   if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();close()}
  }
  window.addEventListener('keydown',escape,true)
  return ()=>{obs.disconnect();viewport.removeEventListener('questmove',position);window.removeEventListener('keydown',escape,true)}
 },[point,placement,anchor,close,points])
 const here=task?.goals.filter(g=>point.objectives.includes(g.id))??[]
 const rest=task?.goals.filter(g=>!point.objectives.includes(g.id))??[]
 const keys=[...new Set([...(point?.keys??[]),...here.flatMap(g=>g.keys)])]
 const additional=task?[...new Set([...task.keys.flatMap(k=>k.items),...rest.flatMap(g=>g.keys)])].filter(k=>!keys.includes(k)):[]
 const locked=!!task&&q.verified.done.includes(task.id)
 function row(g:Objective){
  const checked=goalDone(q.log,point.task,g.id)||locked&&!g.optional
  return <div key={g.id} className="peekRow">
   <label>{!point.preview&&<input type="checkbox" className="objectiveCheck" checked={checked} disabled={locked||q.verified.objectives.includes(g.id)} onChange={()=>q.toggleGoal(g.id,point.task)}/>}
    <span>{description(g.id,en)??uiText(g.type)}{g.optional&&(en?' (optional)':'（可选）')}</span></label>
   {!!g.items.length&&<p>{g.fir?'FIR / ':''}{g.count||1} × {materials(g,en,uiText).join(en?' / ':'、')}</p>}
  </div>
 }
 function keyList(list:string[]){
  return list.length>0&&<div className="peekKeys"><KeyRound size={14}/><span>{list.map(uiText).join(en?', ':'、')}</span></div>
 }
 return <div className="taskPeek" inert={useExiting()} role="dialog" aria-label={en?'Task details':'任务详情'} ref={ref}>
  <div className="peekHeading">
   {task?<><TraderAvatar name={task.trader}/><div><strong>{task.name}</strong>
    <small>{task.trader}　{modeName(q.game,en)}　<b>{uiText(({pending:'未接取',active:'进行中',done:'已完成'})[q.get(task.id)])}</b></small></div></>
   :<div><strong>{q.tasks.find(t=>t.id===points[0].task)?.name??uiText(points[0].name)}</strong>
    <small>{en?'Locations':'任务点位'}　{points.length}</small></div>}
   <button aria-label={en?'Close':'关闭'} className="peekClose" onClick={close}><X size={17}/></button>
  </div>
  <div className="peekBody scroll">
   {task?<><button className="peekLocate" onClick={()=>locate(point)}><Crosshair size={15}/>{uiText(taskPlace(point,placeLocale()==='en'))}　{uiText(point.floor_label||floorName(point.floor))}
    <span>{en?'Focus':'定位'}</span></button>
    {here.map(row)}{keyList(keys)}
    {(rest.length>0||additional.length>0)&&<><button className="peekMore" aria-expanded={more} onClick={()=>expand(!more)}>
     {more?(en?'Show less':'收起'):(en?'All objectives':'全部目标')}　{task.goals.length}<ChevronDown size={15}/></button>
     {more&&<>{rest.map(row)}{keyList(additional)}</>}</>}
   </>:points.map((g,i)=><button className="peekChoice" key={g.uid} onClick={()=>choose(i)}>
    <strong>{g.priority?'★ ':''}{i+1}　{uiText(taskPlace(g,en))}　{uiText(g.floor_label||floorName(g.floor))}</strong>
    <small>{g.objectives.map(id=>description(id,en)).filter(Boolean).join(' / ')||uiText(g.name)}</small>
   </button>)}
  </div>
  {task&&<div className="peekActions">
   {points.length>1&&<button onClick={()=>{choose(-1);expand(false)}}>← {en?'List':'列表'}</button>}
   <button className="peekOpen" onClick={()=>q.show(task.id)}>{en?'Full details in Tasks':'在任务页查看完整详情'}<ArrowRight size={15}/></button>
  </div>}
 </div>
}
