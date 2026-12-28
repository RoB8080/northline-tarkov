import {useExiting} from './motion'
import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {History,Play,Pause,Trash2,Check,ChevronRight,X} from 'lucide-react'
import {type Game,modeName} from './profile'
import type {Clock} from './raid-clock'
import type {Position,Result,Goal,State,Log,Task} from './types'
import {names} from './map-names'
import {temporaryPins} from './temp-pins'
import {useLocale} from './Language'
import {uiText,taskName} from './i18n'
import {begin,observePoint,persist,readRaids,recordPlan,snapshot,type Raid} from './raid-record'
import './raid-history.css'

export function useRecords(mode:Game,clock:Clock|null,sample:{raid:string;point:Position}|undefined,log:Log,state:State,tasks:Task[]){
 const active=useRef<{raid:Raid;done:Set<string>;checked:Set<string>;synced:boolean}|null>(null)
 const [revision,refresh]=useState(0),[error,fail]=useState(false)
 const [replay,play]=useState<Raid>()
 const [saved,stamp]=useState('')
 function write(r:Raid,remove=false){
  try{
   persist(localStorage,r.mode,r.id,remove?undefined:snapshot(r,Date.now(),temporaryPins(r.map)))
   refresh(n=>n+1);fail(false);stamp(remove?'':r.id)
  }catch{fail(true)}
 }
 const previousMode=useRef(mode)
 useLayoutEffect(()=>{
  const changed=previousMode.current!==mode
  previousMode.current=mode
  const prev=active.current
  if(prev&&(prev.raid.mode!==mode||prev.raid.id!==clock?.id)){
   write(prev.raid)
   active.current=null
  }
  if(changed||!clock||!Object.hasOwn(names,clock.raidMapId))return
  const done=new Set([...log.done,...Object.keys(state.tasks).filter(id=>state.tasks[id]==='done')])
  const checked=new Set(log.objectives)
  const synced=!!log.at||log.status==='ok'
  const session=active.current??={raid:readRaids(localStorage,mode).find(row=>row.id===clock.id&&row.map===clock.raidMapId)??begin(clock.id,clock.raidMapId,mode,Date.now()),done:new Set(done),checked:new Set(checked),synced}
  const r=session.raid
  if(sample?.raid===r.id)observePoint(r,sample.point,Date.now())
  if(!session.synced&&synced){
   for(const id of log.done)session.done.add(id)
   for(const id of log.objectives)session.checked.add(id)
   session.synced=true
  }
  for(const task of tasks){
   const id=task.id,completed=done.has(id)&&!session.done.has(id)
   const linked=task.goals.some(g=>checked.has(g.id)&&!session.checked.has(g.id))
   if(completed&&!r.done.includes(id))r.done.push(id)
   if((completed||linked)&&!r.tasks.includes(id))r.tasks.push(id)
  }
 },[mode,clock,sample,log,state,tasks])
 const plan=(map:string,goals:Goal[],route?:Result)=>{
  const r=active.current?.raid
  if(r?.map===map)recordPlan(r,goals,route)
 }
 return {mode,revision,error,saved,clock,play,replay:replay?.mode===mode?replay:undefined,plan,
  archive:()=>{if(active.current)write(active.current.raid)},remove:(r:Raid)=>write(r,true)}
}
export type Records=ReturnType<typeof useRecords>
const date=(n:number)=>new Date(n).toLocaleString('sv-SE',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'})
const duration=(n:number)=>[Math.floor(n/60000),Math.floor(n/1000)%60].map(x=>String(x).padStart(2,'0')).join(':')
export function Archive({book,close,enter}:{book:Records;close:()=>void;enter:(r:Raid)=>void}){
 const en=useLocale()==='en'
 const rows=readRaids(localStorage,book.mode)
 const [confirm,ask]=useState('')
 return <section className="mapDock archive scroll" inert={useExiting()}>
  <h2><History size={16}/>{en?'Raid history':'战局历史'}<small>{modeName(book.mode,en)}</small><button aria-label={en?'Close':'关闭'} onClick={close}><X size={15}/></button></h2>
  {book.clock&&<button className="saveRaid" onClick={book.archive}>{book.saved===book.clock.id?(en?'Saved / Update':'已存档 / 更新'):(en?'Archive this raid':'存档本局')}</button>}
  {book.error&&<p role="alert">{en?'Storage unavailable':'保存失败，请检查存储空间'}</p>}
  {!rows.length&&<p>{en?'No raids recorded':'暂无战局记录'}</p>}
  {rows.map(r=><div className="raidRow" key={r.id}>
   <button onClick={()=>enter(r)}><span><b>{uiText(names[r.map])}</b><small>{date(r.start)} / {duration(r.duration)}</small></span><ChevronRight size={15}/></button>
   <button aria-label={en?'Delete':'删除'} onClick={()=>{if(confirm===r.id){book.remove(r);ask('')}else ask(r.id)}}>{confirm===r.id?(en?'Confirm':'确认'):<Trash2 size={14}/>}</button>
  </div>)}
 </section>
}
export function ReplayBar({raid:r,tasks,exit,step,seek}:{raid:Raid;tasks:Task[];exit:()=>void;step:number;seek:(n:number)=>void}){
 const en=useLocale()==='en',[playing,run]=useState(false)
 const count=r.points.length
 useEffect(()=>{
  if(!playing)return
  if(step>=count){run(false);return}
  const timer=setTimeout(()=>seek(step+1),850)
  return ()=>clearTimeout(timer)
 },[playing,step,count])
 return <>
 <div className="replayBar"><span><History size={15}/>{en?'Raid replay':'战局回放中'}</span><button onClick={exit}>{en?'Exit replay':'退出回放'} <X size={14}/></button></div>
 <section className="mapDock archive scroll">
  <h2>{uiText(names[r.map])}<small>{modeName(r.mode,en)}</small></h2>
  <p>{date(r.start)} – {date(r.end).slice(-5)} / {duration(r.duration)}</p>
  <h3>{en?'Track':'截图轨迹'}<small>{step} / {count}</small></h3>
  {count>0&&<div className="raidScrub"><button aria-label={en?'Play / Pause':'播放 / 暂停'} onClick={()=>{if(step===count)seek(1);run(!playing)}}>{playing?<Pause size={14}/>:<Play size={14}/>}</button>
   <input aria-label={en?'Sample':'轨迹样本'} type="range" min={1} max={count} value={step} onChange={e=>{run(false);seek(+e.target.value)}}/>
   <small>{duration((r.points[step-1]?.[3]??0)*1000)}</small></div>}
  <h3>{en?'Temporary pins':'临时标点'}<small>{r.pins.length}</small></h3>
  {r.pins.map(p=><div className="replayTask" key={p.id}><b style={{color:p.color}}>#{p.id}</b>{p.note||(en?'Tactical point':'战术点')}</div>)}
  <h3>{en?'Tasks':'关联任务'}<small>{en?'Completed':'完成'} {r.done.length} / {r.tasks.length}</small></h3>
  {r.tasks.map(id=>{const t=tasks.find(a=>a.id===id);return <div key={id} className="replayTask">{r.done.includes(id)&&<Check size={14}/>}{t?taskName(id,t.name):en?'Archived task':'历史任务'}</div>})}
 </section></>
}
