import {Dialog} from './components/ui/dialog'
import {useEffect,useMemo,useState} from 'react'
import {ArrowRight,ChevronRight,Crosshair,KeyRound,MapPin,PackageOpen,Route,ShieldCheck} from 'lucide-react'
import {catalog,type Entry} from './item-index'
import {TraderAvatar} from './TraderAvatar'
import {Checkbox} from './components/ui/checkbox'
import {goalDone,description,type Objective} from './objectives'
import {locale,uiText} from './i18n'
import {names} from './map-names'
import {anywhere,supplies,type Briefing} from './raid-plan'
import {indexTasks,stage,stageLabel} from './questGraph'
import type {Props} from './Tasks'
import type {Task} from './types'
import './raid-brief.css'

const tr=(zh:string,en:string)=>locale()==='en'?en:zh
export function place(key:string){
 if(key===anywhere)return tr('全图通用','Any map')
 if(key==='the-lab-dark')return tr('实验室（暗场）','The Lab (Dark)')
 return uiText(names[key]??key)
}
export function RouteNote({task}:{task:Task}){
 const steps=task.goals.flatMap(g=>!g.optional&&g.transit?[g.transit]:[])
 if(!steps.length)return null
 const chain=task.transitChain
 const sorted=chain?chain.slice(1).map(to=>steps.find(e=>e.to===to)!):steps
 return <div className="routeNote">
  <h2><Route/>{tr('跨图转场','Transit route')}{steps.every(e=>e.sameRaid)&&<small>{tr('同一战局','Same raid')}</small>}</h2>
  {sorted.map((e,i)=><div key={i}>
   <strong>{place(e.from)} → {place(e.to)}</strong>
   <small>{tr('不可直排，需从','No direct queue. Enter from')} {place(e.from)}{tr('转入','')}
   {e.sameRaid&&!steps.every(s=>s.sameRaid)?tr('（同一战局）',' (same raid)'):''}</small>
   {e.pointTarget&&<small>{tr('目标与转移点不一致，实际转移点指向','Destination mismatch. Transit leads to')} {place(e.pointTarget)}</small>}
  </div>)}
 </div>
}

type PickTask=(task:Task)=>void
export function PlanRail({groups,routes,active,detail,choose,go}:{groups:Briefing[];routes:Task[];active?:Briefing;detail?:string;choose:(g:Briefing)=>void;go:PickTask}){
 const [collapsed,fold]=useState(''),[routeOpen,routesVisible]=useState(false)
 const routeFocus=routes.some(t=>t.id===detail)
 useEffect(()=>{if(detail&&!routeFocus)fold('')},[detail,routeFocus])
 function entry(t:Task,info:string){
  return <button type="button" key={t.id} data-id={t.id} className="planEntry" aria-pressed={detail===t.id} onClick={()=>go(t)}>
   <TraderAvatar name={t.trader}/><span>{t.name}<small>{info}</small></span><ChevronRight/>
  </button>
 }
 return <div className="scroll planRail">
 {routes.length>0&&<>
  <button type="button" className="planMap transitGroup" aria-expanded={routeOpen||routeFocus} onClick={()=>{if(routeFocus&&active)choose(active);routesVisible(!routeOpen&&!routeFocus)}}>
   <Route/>{tr('跨图转场','Transit')} <b>{routes.length}</b><ChevronRight/>
  </button>
  {(routeOpen||routeFocus)&&routes.map(t=>entry(t,t.transitChain?.map(place).join(' → ')??t.trader))}
 </>}
 {groups.map(g=>{
  const selected=g===active&&!routeFocus,expanded=selected&&collapsed!==g.key
  return <div key={g.key}>
   <button type="button" data-region={g.key} aria-expanded={expanded} className="planMap" onClick={()=>{
    fold(expanded&&!detail?g.key:'');choose(g)
   }}><MapPin/>{place(g.key)} <b>{g.rows.length||<Route/>}</b><ChevronRight/></button>
   {expanded&&g.rows.map(({task,goals})=>entry(task,task.trader+' / '+goals.length+tr(' 个目标',goals.length===1?' objective':' objectives')))}
  </div>
 })}
 </div>
}

function goalLabel(g:Objective){
 return description(g.id,locale()==='en')??(g.items.map(v=>uiText(v)).join(' / ')||tr('查看目标','View objective'))
}

export function RaidBrief({props,group,go}:{props:Props;group:Briefing;go:PickTask}){
 const {log,verified,toggleGoal,game}=props
 const {keys,items,gear}=useMemo(()=>supplies(group),[group])
 const [labels,save]=useState<Map<string,Entry>>()
 useEffect(()=>{
  let live=true
  catalog(game).then(data=>{if(live)save(new Map(data.items.map(e=>[e.id,e])))}).catch(()=>{})
  return ()=>{live=false}
 },[game])
 const en=locale()==='en'
 const label=(id:string,fallback?:string)=>labels?.get(id)?.name[en?1:0]??description(id+' Name',en)??uiText(fallback||id)
 const unlocks=useMemo(()=>new Set(props.tasks.flatMap(t=>t.parents.filter(p=>p.status.includes('complete')).map(p=>p.id))),[props.tasks])
 const total=group.rows.reduce((n,row)=>n+row.goals.length,0)
 return <div className="raidBrief">
  <div className="raidHeading">
   <h1>{place(group.key)} <span>{tr('本局出征简报','Raid brief')}</span></h1>
   <small>{group.rows.length} {tr('项任务',group.rows.length===1?'task':'tasks')} / {total} {tr('个目标',total===1?'objective':'objectives')}</small>
  </div>
  <div className="raidColumns">
   <div className="scroll raidChecks">
    <h2><Crosshair/>{group.rows.length?tr('未完成目标','Open objectives'):tr('跨图转场','Transit route')}</h2>
    {group.rows.map(({task:t,goals})=><div className="briefTask" key={t.id}>
     <button type="button" data-brief={t.id} onClick={()=>go(t)}>
      <TraderAvatar name={t.trader}/><strong>{t.name}</strong>
      {t.kappaRequired&&<small>Kappa</small>}{unlocks.has(t.id)&&<small>{tr('解锁后续','Unlocks')}</small>}<ChevronRight/>
     </button>
     {goals.map(g=><div key={g.id} className="planGoal">
      <Checkbox label={goalLabel(g)} checked={goalDone(log,t.id,g.id)} disabled={verified.objectives.includes(g.id)} onChange={()=>toggleGoal(g.id,t.id)}/>
      <span>{goalLabel(g)}</span>{(g.count??1)>1&&<b>×{g.count}</b>}
     </div>)}
    </div>)}
    {group.departures.map(t=><button type="button" className="departure" key={t.id} onClick={()=>go(t)}>
     <Route/><span>{tr('可顺路发起转场','Transit available')}　{t.transitChain?.slice(0,2).map(place).join(' → ')}<strong>{t.name}</strong></span><ChevronRight/>
    </button>)}
   </div>
   <div className="kitPanel">
    <div className="scroll kitList">
     <h2><PackageOpen/>{tr('本局必带备品','Raid loadout')}</h2>
     {!!keys.size&&<><h3><KeyRound/>{tr('钥匙','Keys')}</h3>
     {[...keys].map(([name,id])=><div className="kitKey" key={name}>{label(id,name)}</div>)}</>}
     {!!items.length&&<><h3><PackageOpen/>{tr('消耗品与任务物品','Supplies and quest items')}</h3>
     {items.map(({ids,labels,count})=><div key={ids.join('|')}><span>{ids.map((id,i)=>label(id,labels[i])).join(tr(' 或 ',' or '))}</span><b>×{count}</b></div>)}</>}
     {!!gear.length&&<><h3><ShieldCheck/>{tr('武器与穿戴限制','Weapon and gear restrictions')}</h3>
      {gear.flatMap(({task,goals})=>goals.map(g=><button type="button" className="kitRule" key={task.id+g.id} onClick={()=>go(task)}>{goalLabel(g)}</button>))}</>}
     {!keys.size&&!items.length&&!gear.length&&<p>{tr('未列出必带物品','No required gear listed')}</p>}
    </div>
    {props.maps.includes(group.key)&&<button type="button" className="openBriefMap" onClick={()=>props.open(group.key)}>
     <MapPin/>{en?'Open '+place(group.key)+' in 3D':'在 3D 地图中打开'+place(group.key)}<ArrowRight/>
    </button>}
   </div>
  </div>
 </div>
}

export function Nearby({base,current,get,go,close}:{base:ReturnType<typeof indexTasks>;current:Task;get:Props['get'];go:(id:string)=>void;close:()=>void}){
 function node(t:Task){
  return <button type="button" key={t.id} onClick={()=>{close();go(t.id)}}>{t.name}<small>{t.trader} / {uiText(stageLabel(t,stage(t,get)))}</small></button>
 }
 function branch(before:boolean){
  const related=(t:Task)=>before?base.parents(t):base.children.get(t.id)??[]
  return <div><h3>{before?tr('前置任务','Prerequisites'):tr('后续任务','Follow-ups')}</h3>
   {!related(current).length&&<small>{tr('未列出关联任务','No linked tasks')}</small>}
   {related(current).map(t=><div className="branch" key={t.id}>{node(t)}
    {related(t).length>0&&<details><summary>{tr('再看一层','One more step')} ({related(t).length})</summary>{related(t).map(node)}</details>}
   </div>)}
  </div>
 }
 return <Dialog className="nearby" title={tr('任务链','Task chain')} closeLabel={tr('关闭','Close')} onClose={close}>
   <div className="nearGrid scroll">{branch(true)}<ArrowRight/><div className="nearFocus"><TraderAvatar name={current.trader}/>{current.name}</div><ArrowRight/>{branch(false)}</div>
 </Dialog>
}
