import {Button} from './components/ui/button'
import {Checkbox} from './components/ui/checkbox'
import {SearchField} from './components/ui/search-field'
import {SegmentedControl} from './components/ui/tabs'
import {useState} from 'react'
import {MapPin,ChevronDown,ChevronLeft,ChevronRight,Star} from 'lucide-react'
import {stage,stageGroup} from './questGraph'
import {uiText} from './i18n'
import {description,goalDone,materials,pointIndex} from './objectives'
import {spawnLevel} from './sections'
import {levelTag} from './marker-level'
import type {Journal} from './TaskPeek'
import type {Goal} from './types'
import {type RaidTools} from './raid-marks'

export function LocalObjectives({q,en,tools,marks,sites,jump}:{
 q:Journal;en:boolean;tools:RaidTools;marks:Goal[]
 sites:Parameters<typeof spawnLevel>[0];jump:(p:Goal,highlight:boolean)=>void
}){
 const [term,search]=useState(''),[all,browse]=useState(false),[closed,fold]=useState<string[]>([])
 const [locations,setLocations]=useState<Record<string,string>>({})
 const {hidden,priority,preview}=tools.marks
 const rows=q.tasks.flatMap(t=>{
  const points=marks.filter(p=>p.task===t.id)
  if(!points.length&&!t.maps.includes(tools.map))return []
  const state=stage(t,q.get)
  const goals=t.goals.flatMap(g=>{
   const linked=points.filter(p=>p.objectives.includes(g.id))
   if(!linked.length&&g.maps.length&&!g.maps.includes(tools.map))return []
   const k=t.id+':'+g.id
   const label=description(g.id,en)??(g.items.length?materials(g,en,uiText).join(' / '):uiText(g.type))
   return [{g,k,label,linked,star:priority.includes(k)}]
  }).sort((a,b)=>Number(b.star)-Number(a.star))
  return [{t,goals,state,rank:(goals.some(g=>g.star)?4:0)+(preview.includes(t.id)?3:0)+(state==='active'?2:stageGroup(t,state)==='available'?1:0)}]
 }).sort((a,b)=>b.rank-a.rank)
 const visible=rows.filter(({t,rank,goals})=>term?(t.name+t.trader+goals.map(g=>g.label).join(' ')).toLowerCase().includes(term.toLowerCase()):all||rank)
 const restore=(key?:string)=>tools.patch({hidden:hidden.filter(k=>!!key&&k!==key)})
 return <>
 <SearchField placeholder={en?'Search tasks…':'搜本图任务…'} value={term} onChange={search}>
  <SegmentedControl label={en?'Task scope':'任务范围'} value={all?'all':'active'} onChange={key=>browse(key==='all')}
   options={[['active',en?'Active':'可做'],['all',en?'All':'全部']]}/>
 </SearchField>
 <div className="missionlist scroll">
 {visible.map(({t,state,goals})=>{
  const viewing=preview.includes(t.id),active=state==='active',expanded=!closed.includes(t.id)
  return <section key={t.id} className="localMission">
   <div className="mission">{!active&&<Button variant="ghost" className="viewOnMap" aria-pressed={viewing} onClick={()=>tools.patch({preview:viewing?preview.filter(k=>k!==t.id):[...preview,t.id]})}><MapPin size={13}/>{viewing?(en?'Hide':'关闭'):uiText('地图查看')}</Button>}
   <button className="taskname" aria-expanded={expanded} onClick={()=>fold(expanded?[...closed,t.id]:closed.filter(id=>id!==t.id))}><span className="questTitle" title={t.name}>{t.name}</span><small>{t.trader}</small><ChevronDown size={13}/></button></div>
   {expanded&&goals.map(({g,k,label,linked,star})=>{
    if(hidden.includes(k))return null
    const checked=goalDone(q.log,t.id,g.id)
    const index=pointIndex(linked,locations[k])
    const p=linked[index]
    function locate(step:-1|0|1=0){
     const next=linked[pointIndex(linked,p?.uid,step)]
     if(!next)return
     if(!active&&!viewing)tools.patch({preview:[...preview,t.id]})
     if(next!==p)setLocations(prev=>({...prev,[k]:next.uid}))
     jump(next,active&&!checked&&linked.length>1)
    }
    const f=p&&spawnLevel(sites,p)
    return <div key={k} data-star={star} data-checked={active&&checked} className="localGoal" onContextMenu={e=>{
     e.preventDefault()
     if(active&&!checked)tools.show({x:e.clientX,y:e.clientY,items:[{task:t.id,id:g.id,name:t.name,point:p}]})
    }}>
     {active&&<Checkbox label={label} className="objectiveCheck" checked={checked} disabled={q.verified.objectives.includes(g.id)} onChange={()=>q.toggleGoal(g.id,t.id)}/>}
     <button className="goalJump" title={label} disabled={!p} onClick={()=>locate()}>
      {star&&<Star size={12} fill="currentColor"/>}<span>{label}</span><small>{!p?(en?'Any':'全图'):f?.bid?levelTag(f.floor):'↗'}</small>
     </button>
     {linked.length>1&&<div className="goalPoints" role="group" aria-label={label}>
      <button aria-label={en?'Previous location':'上一处'} onClick={()=>locate(-1)}><ChevronLeft size={14}/></button>
      <span aria-live="polite">{index+1}/{linked.length}</span>
      <button aria-label={en?'Next location':'下一处'} onClick={()=>locate(1)}><ChevronRight size={14}/></button>
     </div>}
    </div>
   })}
   {expanded&&!goals.length&&<small>{en?'No objectives here':'本图暂无具体目标'}</small>}
  </section>
 })}
 {!visible.length&&<p>{en?'No matching quests':'无匹配任务'}</p>}</div>
 {!!hidden.length&&<details className="hiddenGoals"><summary>{en?'Hidden':'已隐藏'} ({hidden.length}) <button onClick={()=>restore()}>{en?'Show all':'全部显示'}</button></summary>
 {rows.flatMap(r=>r.goals.filter(g=>hidden.includes(g.k)).map(g=><button key={g.k} onClick={()=>restore(g.k)}><span>{g.label}</span>{en?'Show':'显示'}</button>))}</details>}
 </>
}
