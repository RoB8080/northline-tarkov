import {Dialog} from './components/ui/dialog'
import {useContext,useEffect,useMemo,useState,type ReactNode} from 'react'
import {ArrowRight,ChevronRight,Crosshair,KeyRound,MapPin,PackageOpen,Backpack,BriefcaseBusiness,Route,ShieldCheck} from 'lucide-react'
import {ItemSlot,ItemIndex} from './ItemSlot'
import type {ItemContext} from './ItemHoverCard'
import {FirBadge} from './FirBadge'
import {WindowRows} from './WindowRows'
import {mapModes,modeLabel} from './map-modes'
import {Button} from './components/ui/button'
import {TraderAvatar} from './TraderAvatar'
import {Checkbox} from './components/ui/checkbox'
import {goalDone,description,type Objective} from './objectives'
import {locale,uiText} from './i18n'
import {names} from './map-names'
import {anywhere,supplies,transit,type Group,type Selection,type Briefing,type Supply} from './raid-plan'
import {indexTasks,stage,stageLabel} from './questGraph'
import type {Props} from './Tasks'
import type {Task} from './types'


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
   <small>{tr('不可直排，需从','No direct queue. Enter from ')}{place(e.from)}{tr('转入','')}
   {e.sameRaid&&!steps.every(s=>s.sameRaid)?tr('（同一战局）',' (same raid)'):''}</small>
   {e.pointTarget&&<small>{tr('目标与转移点不一致，实际转移点指向','Destination mismatch. Transit leads to')} {place(e.pointTarget)}</small>}
  </div>)}
 </div>
}

type PickTask=(task:Task)=>void
function restrictions(goals:Objective[],key:string,en:boolean){
 const variants=mapModes(key)
 if(variants.length<2)return ''
 const modes=variants.filter(m=>goals.some(g=>!g.optional&&g.maps.includes(m)))
 return modes.length===1?modeLabel(modes[0],en):''
}

type Row={group:Group;task?:Task}
export function TaskRail({groups,selection,review,choose,get,revision}:{
 groups:Group[];selection:Selection;review:Set<string>;choose:(s:Selection)=>void;get:Props['get'];revision:number
}){
 const [folded,fold]=useState<string[]>([])
 const en=locale()==='en'
 useEffect(()=>{fold(old=>old.includes(selection.key)?old.filter(k=>k!==selection.key):old)},[selection.key,selection.id,revision])
 const rows=useMemo(()=>groups.flatMap<Row>(group=>{
  const head=group.key==='flat'?[]:[{group}]
  return folded.includes(group.key)?head:[...head,...group.tasks.map(task=>({group,task}))]
 }),[groups,folded])
 return <WindowRows className="scroll planRail" rows={rows} height={50} revision={revision}
  current={rows.findIndex(({group,task})=>group.key===selection.key&&(task?.id??'')===selection.id)}
  empty={<p className="pad">{uiText('无匹配任务')}</p>} render={({group,task:t})=>{
   const {key,brief,tasks}=group
   const selected=key===selection.key
   if(t){
    const note=review.has(t.id)?tr('待核对','Review'):uiText(stageLabel(t,stage(t,get)))
    const mode=restrictions(group.brief?.rows.find(r=>r.task===t)?.goals??t.goals,key,en)
    return <button type="button" key={key+':'+t.id} data-id={t.id} data-group={key} className="planEntry" aria-pressed={selected&&selection.id===t.id} onClick={()=>choose({key,id:t.id})}>
     <TraderAvatar name={t.trader}/><span title={t.name}>{t.name}<small>{[t.trader,note,mode].filter(Boolean).join(' / ')}</small></span><ChevronRight/>
    </button>
   }
   const open=!folded.includes(key)
   const toggle=()=>fold(old=>open?[...old,key]:old.filter(k=>k!==key))
   const title=key===transit?tr('跨图转场','Transit'):key.startsWith('trader:')?key.slice(7):place(key)
   return <div key={key} className="planMap" data-active={selected}>
    <button type="button" data-region={key} onClick={()=>brief?choose({key,id:''}):toggle()}>
     {key===transit?<Route/>:brief?<MapPin/>:null}{title}<b>{tasks.length||<Route/>}</b>
    </button>
    {!!tasks.length&&<button type="button" aria-expanded={open} aria-label={title} onClick={toggle}><ChevronRight/></button>}
   </div>
  }}/>
}

function goalLabel(g:Objective){
 return description(g.id,locale()==='en')??(g.items.map(v=>uiText(v)).join(' / ')||tr('查看目标','View objective'))
}

export function RaidBrief({props,group,go,tree}:{props:Props;group:Briefing;go:PickTask;tree:ReactNode}){
 const {log,verified,toggleGoal,game}=props
 const {keys,items,gear}=useMemo(()=>supplies(group),[group])
 const regular=items.filter(row=>row.kind==='regular'),quest=items.filter(row=>row.kind==='quest')
 const labels=useContext(ItemIndex)
 const en=locale()==='en'
 const label=(id:string,fallback?:string)=>labels.get(id)?.name[en?1:0]??props.data?.recipes?.questNames[id]?.[en?1:0]??description(id+' Name',en)??uiText(fallback||id)
 const unlocks=useMemo(()=>new Set(props.tasks.flatMap(t=>t.parents.filter(p=>p.status.includes('complete')).map(p=>p.id))),[props.tasks])
 function supply(id:string,count:number,fallback:string|undefined,context:ItemContext){
  const name=label(id,fallback)
  return id?<ItemSlot id={id} name={name} count={count} {...context} item={labels.get(id)} onClick={()=>props.showItem({id,name,kind:context.kind??'regular'})}/>:<span>{name}</span>
 }
 function supplyRow({ids,labels,count,sources,kind,inMapPickup,pin}:Supply){
  const context={kind,inMapPickup,sources:[...sources.values()],location:pin&&{...pin,map:group.key}}
  return <div key={kind+':'+ids.join('|')} className="kitSupply">
   <div>{ids.map((id,i)=><div key={id}>
    {i>0&&<small>{tr('或','or')}</small>}
    {supply(id,count,labels[i],context)}
   </div>)}</div>
   <b>×{count}</b>
  </div>
 }
 const total=group.rows.reduce((n,row)=>n+row.goals.length,0)
 return <div className="raidBrief">
  <div className="raidHeading">
   <div><h1>{place(group.key)}</h1>
    <small>{group.rows.length} {tr('项任务',group.rows.length===1?'task':'tasks')} / {total} {tr('个目标',total===1?'objective':'objectives')}</small>
   </div>
   {tree}
   {props.maps.includes(group.key)&&<Button variant="primary" className="openBriefMap" onClick={()=>props.open(group.key)}>
    <MapPin/>{en?'Open '+place(group.key)+' in 3D':'在 3D 地图中打开'+place(group.key)}<ArrowRight/>
   </Button>}
  </div>
  <div className="raidColumns">
   <div className="scroll raidChecks">
    <h2><Crosshair/>{group.rows.length||!group.departures.length?tr('未完成目标','Open objectives'):tr('跨图转场','Transit route')}</h2>
    {group.rows.map(({task:t,goals})=><div className="briefTask" key={t.id}>
     <button type="button" data-brief={t.id} onClick={()=>go(t)}>
      <TraderAvatar name={t.trader}/><strong>{t.name}</strong>
      {t.kappaRequired&&<small>Kappa</small>}{unlocks.has(t.id)&&<small>{tr('解锁后续','Unlocks')}</small>}<ChevronRight/>
     </button>
     {goals.map(g=><div key={g.id} className="planGoal">
      <Checkbox label={goalLabel(g)} checked={goalDone(log,t.id,g.id)} disabled={verified.objectives.includes(g.id)} onChange={()=>toggleGoal(g.id,t.id)}/>
      <span>{goalLabel(g)}</span>{g.fir&&<FirBadge/>}{restrictions([g],group.key,en)&&<small>{restrictions([g],group.key,en)}</small>}{(g.count??1)>1&&<b>×{g.count}</b>}
     </div>)}
    </div>)}
    {group.departures.map(t=><button type="button" className="departure" key={t.id} onClick={()=>go(t)}>
     <Route/><span>{tr('可顺路发起转场','Transit available')}　{t.transitChain?.slice(0,2).map(place).join(' → ')}<strong>{t.name}</strong></span><ChevronRight/>
    </button>)}
   </div>
   <div className="kitPanel">
    <div className="scroll kitList">
     <h2><PackageOpen/>{tr('需携带物品','Items to Bring')}</h2>
     {!!keys.size&&<><h3><KeyRound/>{tr('钥匙','Keys')}</h3>
     {[...keys].map(([key,{id,label:name,sources}])=><div className="kitKey" key={key}>{supply(id,1,name,{sources:[...sources].map(name=>({name}))})}</div>)}</>}
     {!!regular.length&&<><h3><Backpack/>{tr('普通物品（背包）','Regular Items (Bag)')}</h3>
      {regular.map(supplyRow)}</>}
     {!!quest.length&&<><h3 className="kitInventory"><BriefcaseBusiness/>{tr('任务物品栏','Task Inventory')}</h3>
      <p className="kitHint">{tr('若已转存任务仓库，出发前移回随身任务物品栏','Move from off-raid task stash to in-raid inventory before deploying')}</p>
      {quest.map(supplyRow)}</>}
     {!!gear.length&&<><h3><ShieldCheck/>{tr('武器与穿戴限制','Gear Restrictions')}</h3>
      {gear.flatMap(({task,goals})=>goals.map(g=><button type="button" className="kitRule" key={task.id+g.id} onClick={()=>go(task)}>{goalLabel(g)}</button>))}</>}
     {!keys.size&&!items.length&&!gear.length&&<p>{tr('未列出必带物品','No required gear listed')}</p>}
    </div>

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
