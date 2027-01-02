import {PageShell,PageBody,PageSidebar,PageMain} from './PageShell'
import {packs} from './platform/packs'
import {WikiGuide} from './WikiGuide'
import {ItemSlot,ItemIndex} from './ItemSlot'
import {ItemHoverCard} from './ItemHoverCard'
import {useMarket} from './use-market'
import {balance,type Catalog} from './item-index'
import {locations} from './loot-index'
import {quotes,currentNeeds,upgrades} from './craft-plan'
import {useEffect,useMemo,useState,useContext,type ReactNode} from 'react'
import './tasks.css'
import {FirBadge} from './FirBadge'
import {Nearby,TaskRail,place,RaidBrief,RouteNote} from './RaidBrief'
import {taskJournal,resolveSelection,itemKind,pendingPickup,type GroupBy,type Selection} from './raid-plan'
import {Popover} from './components/ui/popover'
import {Checkbox} from './components/ui/checkbox'
import {SearchField} from './components/ui/search-field'
import {SegmentedControl} from './components/ui/tabs'
import {WindowRows} from './WindowRows'
import {taskPlace} from './places'
import {description,goalDone,goalMapHint,inlineItemTitle,materials,type ObjectiveControls} from './objectives'
import {LogSync} from './LogSync'
import type {Sync} from './log-sync'
import {locale,uiText} from './i18n'
import {project} from './advance'
import type {Levels} from './advance'
import {ChevronRight,MapPin,GitFork,ClipboardList,KeyRound,Crosshair,ArrowRight} from 'lucide-react'
import {Button} from './components/ui/button'
import {conflictLabels,unlockDelay,type Progress} from './relations'
import type {ManualStatus,TaskPin,ItemJump} from './types'
import {stageNames as stages,indexTasks,clean,condition,layout,stage,stageFilters,filtered as isFiltered,type Mode,type Filter} from './questGraph'
import {TraderAvatar} from './TraderAvatar'
import {QuestTree} from './QuestTree'
import {floorName} from './model'
import type {Bundle,Task,Status,Log,Goal} from './types'
const statusName={active:'进行中',done:'已完成',pending:'未接取'}
const action:Record<string,string>={shoot:'消灭目标',visit:'到达指定地点',giveItem:'提交物品',findItem:'找到物品',findQuestItem:'搜寻任务物品',giveQuestItem:'上交任务物品',extract:'成功撤离',plantItem:'放置物品',mark:'放置信标',skill:'提升技能',taskStatus:'完成指定任务',useItem:'使用物品',traderLevel:'提升商人等级',playerLevel:'提升等级',experience:'获得经验',buildWeapon:'组装武器',plantQuestItem:'放置任务物品',globalVariable:'满足任务条件',sellItem:'出售物品',traderStanding:'提升商人声望',dialogue:'对话'}
export type Props=ObjectiveControls&{data?:Catalog;hideout:Record<string,number>;showMap:(map:string,item:string,door?:boolean)=>void;showItem:(item:ItemJump)=>void;game:import('./profile').Game;back?:()=>void;jump?:{id:string};levels:Levels;side:string;tasks:Task[];names:Record<string,string>;get:(id:string)=>Status;progress:Progress;change:(id:string,s:ManualStatus)=>void;log:Log;open:(key:string,destination?:string|TaskPin,preview?:string)=>void;maps:string[];sync:Sync;hidden:boolean}
type JournalMode=Mode|'frontier'
const modes={frontier:'聚焦前沿',all:'全图',ll:'好感 × 深度',trader:'商人 × 深度',matrix:'商人 × 好感',clusters:'依赖链簇'}
function flip<T,>(values:T[],v:T){return values.includes(v)?values.filter(x=>x!==v):[...values,v]}
function Multi({label,options,chosen,change}:{label:string;options:[string,string,number][];chosen:string[];change:(v:string[])=>void}){
 const name=uiText(label+'筛选')
 return <div className="multi"><Popover label={name} className="multiList"
  trigger={<Button variant="secondary" aria-label={name}>{uiText(label)}　{uiText(chosen.length||'全部')} ▾</Button>}>
  <Button variant="ghost" onClick={()=>change([])}>{locale()==='en'?'Clear selection':'清空选择'}</Button>
  {options.map(([k,n,count])=><label key={k}>
   <Checkbox label={uiText(n)} checked={chosen.includes(k)} onChange={()=>change(flip(chosen,k))}/>
   {label==='商人'&&<TraderAvatar name={n}/>}<span>{uiText(n)}</span><small>{count}</small>
  </label>)}
 </Popover></div>
}
function TaskItems({props,children}:{props:Props;children:ReactNode}){
 const {game,data,hideout,get,log,tasks}=props
 const market=useMarket(game,true)
 const index=useMemo(()=>{
  if(!data)return
  const totals=balance(data,hideout,get,log.objectives,new Set(tasks.map(t=>t.id)))
  const needs=currentNeeds(totals,upgrades(data,hideout,new Set()).materials,get)
  return {needs,byId:new Map(data.items.map(i=>[i.id,i])),spots:locations(data.spots,data.containerCounts,data.containerDelta)}
 },[data,hideout,get,log.objectives,tasks])
 const lang=locale()==='en'?1:0
 return <ItemIndex.Provider value={index?.byId??new Map()}><ItemHoverCard hidden={props.hidden} details={({id,name:fallback,kind,location})=>{
  const item=index?.byId.get(id),need=index?.needs.get(id)
  const name=item?.name[lang]??data?.recipes?.questNames[id]?.[lang]??fallback??id
  if(kind==='quest'){
   const inspect=()=>props.showItem({id,name,kind})
   const map=location&&props.maps.includes(location.map)
    ?()=>props.open(location.map,location,get(location.taskId)==='active'?undefined:location.taskId):undefined
   return {name,inspect,map}
  }
  const door=data?.doors?.[id]?.[0]?.[0],map=door??index?.spots[id]?.[0]?.[0]
  const prices=quotes(market,Date.now())
  const needs=need?[
   ...[...need.tasks].map(([k,n])=>(data?.taskNames[k]?.[lang]??k)+' ×'+n),
   ...[...need.stations].map(([k,n])=>(data?.stations[k]?.names[lang]??k)+' Lv.'+((hideout[k]??0)+1)+' ×'+n)
  ]:[]
  return {item,name,price:prices.reference(id),unit:prices.buy(id),needs,fir:need?.fir,
   inspect:()=>props.showItem({id,name,kind:'regular'}),map:map?()=>props.showMap(map,id,!!door):undefined}
 }}>{children}</ItemHoverCard></ItemIndex.Provider>
}

export function Tasks(props:Props){
 const {tasks,get,change,log,hidden,sync}=props
 const [filter,update]=useState<Filter>(clean),[tree,toggle]=useState(false)
 const en=locale()==='en'
 const [by,groupBy]=useState<GroupBy>('map'),[chain,dialog]=useState(false)
 const [wanted,pick]=useState<Selection>({key:'',id:''})
 const [mode,switchMode]=useState<JournalMode>('frontier'),[expanded,expand]=useState(false)
 const [history,showHistory]=useState(false),[isolates,showIsolates]=useState(false)
 const [target,aim]=useState('')
 const [broad,showAll]=useState(false),[pin,pinTask]=useState('')
 const base=useMemo(()=>indexTasks(tasks),[tasks])
 const [focus,recenter]=useState(0)
 const [more,openMore]=useState(false)
 useEffect(()=>{
  if(!props.jump||!base.table.has(props.jump.id))return
  update({...clean,stages:[...stageFilters]})
  aim('');pick({key:'',id:props.jump.id});toggle(false);recenter(n=>n+1)
 },[props.jump])
 const {list,counts,groups,review,facets}=useMemo(()=>taskJournal(tasks,get,log,filter,by),[tasks,get,log,filter,by])
 const selection=resolveSelection(groups,wanted,!!filter.term.trim())
 const active=groups.find(g=>g.key===selection.key)
 const match=useMemo(()=>new Set(list.map(t=>t.id)),[list])
 const filtered=isFiltered(filter)
 const projection=useMemo(()=>tree&&!hidden&&(target||mode==='frontier')?project(base,get,history,isolates,target,{
  levels:props.levels,all:broad,match:filtered?match:undefined,pin
 }):undefined,[tree,hidden,base,get,history,isolates,target,props.levels,broad,filtered,match,pin,mode])
 const graph=useMemo(()=>tree&&!hidden?projection?.graph??layout(tasks,mode==='frontier'?'all':mode,expanded):undefined,[tree,hidden,projection,mode,tasks,expanded])
 const traders=useMemo(()=>[...new Set(tasks.map(t=>t.trader))].sort().map(k=>[k,k,tasks.filter(t=>t.trader===k).length] as [string,string,number]),[tasks])
 const current=useMemo(()=>{
  if(!graph)return base.table.get(selection.id)
  const visible=Array.from(graph.cells.values(),c=>c.task)
  return graph.cells.get(wanted.id)?.task??visible.find(t=>match.has(t.id))??visible[0]??list[0]
 },[graph,wanted.id,selection.id,base,match,list])
 useEffect(()=>{
  if(hidden){openMore(false);dialog(false);return}
 },[hidden])
 useEffect(()=>{
  const back=props.back
  if(hidden||!back)return
  const key=(e:KeyboardEvent)=>{if(e.altKey&&e.key==='ArrowLeft'){e.preventDefault();back()}}
  const mouse=(e:MouseEvent)=>{if(e.button===3){e.preventDefault();if(e.type==='mouseup')back()}}
  window.addEventListener('keydown',key,true)
  window.addEventListener('mousedown',mouse,true)
  window.addEventListener('mouseup',mouse,true)
  return ()=>{
   window.removeEventListener('keydown',key,true)
   window.removeEventListener('mousedown',mouse,true)
   window.removeEventListener('mouseup',mouse,true)
  }
 },[hidden,props.back])
 if(hidden)return null
 function choose(s:Selection){
  pick(s);toggle(false);aim('');pinTask('');recenter(n=>n+1)
 }
 function goDetail(id:string){
  if(!match.has(id))update({...clean,stages:[...stageFilters]})
  choose({key:selection.key,id})
 }
 function select(id:string){pick({key:selection.key,id})}
 function go(next:string){
  if(!tree&&!match.has(next))update({...clean,stages:[...stageFilters]})
  if(target)aim(next)
  else if(graph&&!graph.cells.has(next)){
   if(mode==='clusters')expand(true)
   else if(mode==='frontier')pinTask(next)
   else aim(next)
  }
  select(next);recenter(n=>n+1)
 }
 function apply(delta:Partial<Filter>){
  const f={...filter,...delta}
  if(delta.term!==undefined)pick({key:'',id:''})
  if(isFiltered(f))switchMode('frontier')
  pinTask('');aim('');update(f)
 }
 function viewButton(k:JournalMode){return <Button key={k} data-mode={k} aria-pressed={!target&&mode===k} onClick={()=>{
  if(k==='clusters'&&current&&!current.parents.length&&!base.children.get(current.id)?.length)expand(true)
  openMore(false);aim('');pinTask('');switchMode(k);recenter(n=>n+1)
 }}>{uiText(k==='frontier'&&broad?'全部前沿':modes[k])}</Button>}
 const locked=!!current&&(log.done.includes(current.id)||!!log.failed?.includes(current.id))
 const set=(s:ManualStatus)=>{if(current&&!locked)change(current.id,s)}
 const treeButton=<Button variant="ghost" id="tree-tab" onClick={()=>{toggle(true);pinTask(current?.id??'')}}><GitFork/>{uiText('全景任务树')}</Button>
 const brief=!tree&&!selection.id&&active?.brief
 return <PageShell className="journal">
 <PageBody>
 <PageSidebar className="catalog" scroll="nested">
 {props.back&&<Button variant="secondary" id="back-map" title="Alt + ←" onClick={props.back}>← {locale()==='en'?'Back to map':'返回地图'}<kbd>Alt + ←</kbd></Button>}
 <div className="pad planHead">
  <SearchField id="task-search" placeholder={uiText("搜索任务、商人或 ID")} value={filter.term} onChange={term=>apply({term})}>
  {filtered&&<Button variant="ghost" aria-label={uiText("清除筛选")} onClick={()=>apply(clean)}>{uiText("重置")}</Button>}
 </SearchField>
 <SegmentedControl<GroupBy> label={en?'Group by':'任务分组'} value={by} onChange={v=>{
  pick(selection);groupBy(v);recenter(n=>n+1)
 }} options={[['map',en?'By Map':'按地图'],['trader',en?'By Trader':'按商人'],['flat',en?'Flat':'不分组']]}/>
 <div className="multirow">
 <Multi label="地图" chosen={filter.maps} change={maps=>apply({maps})} options={[...facets].map(([k,n])=>[k,place(k),n])}/>
 <Multi label="商人" chosen={filter.traders} change={traders=>apply({traders})} options={traders}/></div>
 <div className="stageGrid">{stageFilters.map(k=>{
  const label=uiText(k==='ended'?'已结束':stages[k])
  return <label key={k} data-stage={k}>
   <Checkbox label={label} checked={filter.stages.includes(k)} onChange={()=>apply({stages:flip(filter.stages,k)})}/>
   {label}<small>{counts[k]}</small>
  </label>
 })}</div>
 </div>
 <TaskRail {...{groups,selection,review,choose,get,revision:focus}}/>
 <LogSync log={log} sync={sync} place="tasks"/>
 </PageSidebar>
 <PageMain className="workspace" scroll="nested">
 {!brief&&<div className="viewbar">
 {!tree&&<div className="planNav">
  <strong>{uiText('任务详情')}</strong>
  {current&&<Button id="near-chain" variant="ghost" onClick={()=>dialog(true)}><GitFork/>{en?'Task chain':'查看任务链'}</Button>}
 </div>}
 {tree?<Button id="detail-tab" onClick={()=>current?goDetail(current.id):toggle(false)}><ClipboardList/>{uiText('任务详情')}</Button>:treeButton}
 {tree&&<div className="compare">{(['frontier','all'] as const).map(k=>viewButton(k))}
 <div className="moreViews" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))openMore(false)}} onKeyDown={e=>{if(e.key==='Escape'){openMore(false);e.currentTarget.querySelector('button')?.focus()}}}>
 <Button id="more-views" aria-expanded={more} aria-pressed={!target&&!['frontier','all'].includes(mode)} onClick={()=>openMore(!more)}>{uiText(target||['frontier','all'].includes(mode)?'更多视图':modes[mode])} ▾</Button>
 {more&&<div>{(['ll','trader','matrix','clusters'] as const).map(k=>viewButton(k))}</div>}</div></div>}</div>}
 {chain&&!tree&&current&&<Nearby {...{base,current,get,go}} close={()=>dialog(false)}/>}
 <TaskItems props={props}>
 {brief?<RaidBrief key={brief.key} props={props} group={brief} go={t=>go(t.id)} tree={treeButton}/>:
 graph&&!graph.cells.size?<div className="pad">{filtered?<Button onClick={()=>apply(clean)}>{uiText("清除筛选")}</Button>:<Button onClick={()=>showAll(true)}>{uiText("全部前沿")}</Button>}<Button onClick={()=>showHistory(true)}>{uiText("显示历史")}</Button><Button onClick={()=>showIsolates(true)}>{uiText("显示独立任务")}</Button></div>:graph&&current?<QuestTree
  levels={props.levels} projection={projection} progress={props.progress} broad={broad} onBroad={()=>{showAll(!broad);pinTask('')}}
  history={history} isolates={isolates} onHistory={()=>showHistory(!history)} onIsolates={()=>showIsolates(!isolates)}
  onFocus={()=>{aim(target?'':current.id);select(target||current.id);recenter(n=>n+1)}}
  expanded={expanded} fold={()=>{if(expanded&&graph.singles.includes(current))go(graph.lanes[0].first);expand(!expanded)}} {...{graph,match,current,focus,get,select,locked,set,detail:()=>goDetail(current.id)}}/>:
 !current?<div className="emptyPlan">{uiText('无匹配任务')}
  <Button variant="secondary" onClick={()=>apply(filtered?clean:{stages:['active','available']})}>{filtered?uiText('清除筛选'):en?'Include available tasks':'显示可接取任务'}</Button>
 </div>:
 <Detail key={current.id} {...{props,current,locked,set,go,parents:base.parents(current),children:base.children.get(current.id)!}}/>}
 </TaskItems>
 </PageMain>
 </PageBody>
 </PageShell>
}
function GoalText({goal,title,show,task,pending}:{task:Task;pending:Task['goals'];title:string;goal:Task['goals'][number];show:Props['showItem']}){
 const en=locale()==='en'
 const items=useContext(ItemIndex)
 const names=materials(goal,en,uiText)
 const kind=itemKind(goal)
 const map=goal.maps[0]
 const pickup=map&&pendingPickup(pending,goal,map)
 const target=goal.questItem&&(pickup|| (map?goal:task.goals.find(g=>g.questItem===goal.questItem&&g.maps.length)))
 const context=target?{
  sources:[{name:task.name,count:goal.count||1}],inMapPickup:!!pickup,
  location:{map:target.maps[0],taskId:task.id,goalId:target.id}
 }:{}
 const single=goal.questItem??goal.item??goal.markerItem
 const ids=goal.itemIds.length?goal.itemIds:typeof single==='string'?[single]:[]
 if(!names.length&&ids.length){
  const name=items.get(ids[0])?.name[en?1:0]??description(ids[0]+' Name',en)
  if(name)names.push(name)
 }
 function chip(name:string,i:number){
  const id=ids[i]
  if(!id)return <span key={i}>{name}</span>
  return <ItemSlot key={id+':'+i} id={id} name={name} detail kind={kind} {...context} item={items.get(id)} count={goal.count||1} onClick={()=>show({id,name,kind})}/>
 }
 const label=(names.length===1?inlineItemTitle(title,names[0]):title)||title
 const hint=goalMapHint(task.maps,goal.maps,label,en)
 const badge=hint&&<span className="goalMap" title={hint}>{hint}</span>
 return <div className="goalLine">
  <div className="goalTitle"><strong>{label}{goal.optional&&(en?' (Optional)':'（可选）')}</strong>
   {!names.length&&badge}
   {goal.fir&&<FirBadge/>}
   {(!!goal.count||!!goal.items.length)&&<span className="goalCount">× {goal.count||1}</span>}
  </div>
  {names.length>0&&<div className="goalAttachment">{names.length<=3?<div className="goalItems">{names.map(chip)}</div>:<details className="goalOptions">
  <summary>{en?names.length+' eligible items':'可用 '+names.length+' 种物品'}</summary>
  <WindowRows rows={names} className="goalScroll scroll" height={36} empty={null} render={chip}/>
 </details>}{badge}</div>}
 </div>
}
function Detail({props,current:t,locked,set,go,parents,children}:{props:Props;current:Task;locked:boolean;set:(s:ManualStatus)=>void;go:(id:string)=>void;parents:Task[];children:Task[]}){
 const {maps,open,names,get,log}=props
 const [spots,load]=useState<Record<string,Goal[]>>({})
 const [failed,error]=useState(false)
 const blocked=new Set(t.goals.flatMap(g=>g.transit?.pointTarget?[g.transit.to]:[]))
 const linked=maps.filter(key=>t.maps.includes(key)&&!blocked.has(key))
 useEffect(()=>{
  const abort=new AbortController()
  Promise.all(linked.map(async k=>{
   const r=await packs.marks(k,abort.signal)
   if(!r.ok)throw Error(k)
   const b:Bundle=await r.json()
   return [k,(b.marksByMode?.[props.game]??b.marks).filter(g=>g.task===t.id)] as const
  })).then(data=>{if(!abort.signal.aborted)load(Object.fromEntries(data))}).catch(()=>{if(!abort.signal.aborted)error(true)})
  return ()=>abort.abort()
 },[t.id,props.game])
 const {progress}=props
 const state=stage(t,get),winner=progress.winner.get(t.id)
 const delay=state==='locked'?unlockDelay(t,locale()==='en'):''
 const sources=progress.sources.get(t.id)??[],conflicts=progress.conflicts.get(t.id)??[]
 const pending=state==='active'?t.goals.filter(g=>!g.optional&&!goalDone(log,t.id,g.id)):[]
 const keys=[...new Set([...t.keys.flatMap(k=>k.items),...t.goals.flatMap(g=>g.keys)])]
 function chips(rows:Task[],before:boolean){
  if(!rows.length)return null
  return <div className="links"><small>{uiText(before?'前置任务':'后续任务')}</small>
   {rows.map(u=>{
    const rule=(before?t:u).parents.find(p=>p.id===(before?u.id:t.id))
    return <Button key={u.id} className={'chip '+get(u.id)} onClick={()=>go(u.id)}><i/>{uiText(u.name)}
     {rule&&(rule.status.length!==1||rule.status[0]!=='complete')&&<small>{uiText('需')}{locale()==='en'?' ':''}{condition(rule.status,locale()==='en')}</small>}<ArrowRight/></Button>
   })}</div>
 }
 return <div className="brief">
 <div className="sheet">
 <div className="dossier"><div><div className="brow"><TraderAvatar name={t.trader}/>{t.trader}　/　 LV {t.level||1}</div><h1>{uiText(t.name)}</h1>
 <p><MapPin/>{t.maps.length?t.maps.map(place).join(locale()==='en'?', ':'、'):uiText('不限地图')} <span>+{(t.xp||0).toLocaleString()} EXP</span></p></div>
 <div><SegmentedControl className="taskStatus" label={locale()==='en'?'Task status':'任务状态'} value={state==='active'||state==='done'?state:state==='available'||state==='locked'?'pending':null} onChange={set}
  options={(['pending','active','done'] as const).map(s=>[s,uiText(statusName[s]),{disabled:locked}])}/>
 {log.done.includes(t.id)&&<p>{uiText("日志已完成")}</p>}</div></div>
 {(!['active','done'].includes(state)||t.hasOtherFail)&&<div className={'relationSummary '+state}>
  <strong>{uiText(state==='inferredDone'?'已完成，来自后续推导':stages[state])}</strong>
  {delay&&<small className="unlockDelay">{delay}</small>}
  {winner&&<span>{uiText('已完成')} <Button variant="ghost" onClick={()=>go(winner.id)}>{winner.name}</Button></span>}
  {state==='failed'&&t.restartable&&<span>{uiText('可重接')}</span>}
  {sources.map(u=><Button variant="ghost" key={u.id} onClick={()=>go(u.id)}>{u.name} <ArrowRight/></Button>)}
  {state==='inferredDone'&&<small>{uiText('仅推导任务完成，子目标仍按实际记录显示')}</small>}
  {t.hasOtherFail&&<small>{uiText('另有非任务失败条件')}</small>}
 </div>}
 {!!conflicts.length&&<div className="links conflictLinks"><small>{uiText('完成将导致以下任务失败')}</small>
  {conflictLabels(conflicts).map(({id,label})=><Button variant="ghost" key={id} onClick={()=>go(id)}>{label}</Button>)}
 </div>}
 <div className="taskColumns">
 <div className="guidePane scroll"><WikiGuide expanded taskId={t.id} taskName={t.name} link={t.wikiLink}/></div>
 <div className="taskChecklist scroll">
 <RouteNote task={t}/>
 <div><h2><Crosshair/>{uiText("任务目标")} <small>{t.goals.length}</small></h2>
 {t.goals.map(g=><div className="objective" key={g.id}>
 <Checkbox className="objectiveCheck" label={description(g.id,locale()==='en')??uiText(action[g.type]||g.type)} checked={goalDone(log,t.id,g.id)||log.done.includes(t.id)&&!g.optional} disabled={locked||props.verified.objectives.includes(g.id)} onChange={()=>props.toggleGoal(g.id,t.id)}/>
 <GoalText goal={g} task={t} pending={pending} title={description(g.id,locale()==='en')??uiText(action[g.type]||g.type)} show={props.showItem}/>
 </div>)}
 </div>
 <div>{linked.length>0&&<h2><MapPin/>{uiText("地图位置")}</h2>}
 {failed&&<p className="warning">{uiText("暂时无法加载地图")}</p>}
 {linked.map(k=>{
 const title=uiText(names[k]||k),subtitle=k.toUpperCase()
 return <div key={k} className="locations">
 {t.goals.filter(g=>g.transit?.to===k).map(g=><small key={g.id} className="transferOnly">
  {locale()==='en'?'No direct queue. Enter from ':'不可直排，需从'}{place(g.transit!.from)}{locale()==='en'?'':'转入'}
 </small>)}
 <Button onClick={()=>open(k)}>{title}{title.trim().toUpperCase()!==subtitle&&<small>{subtitle}</small>}<ChevronRight/></Button>
 {!!spots[k]?.length&&<Button variant="ghost" className="viewOnMap" onClick={()=>open(k,spots[k][0].uid,state==='active'?undefined:t.id)}><MapPin size={13}/>{uiText('地图查看')}</Button>}
 {spots[k]?.map(p=><Button key={p.uid} className="spot" onClick={()=>open(k,p.uid,props.get(t.id)==='active'?undefined:t.id)}>
 <Crosshair/><span>{uiText(taskPlace(p,locale()==='en'))}　{uiText(floorName(p.floor))} {uiText(p.candidate?'候选点':'')}
 <small>X {p.x.toFixed(1)}　Z {p.z.toFixed(1)}</small></span><ArrowRight/></Button>)}
 </div>})}
 {keys.length>0&&<h2><KeyRound/>{uiText("钥匙要求")}</h2>}
 {keys.map(k=><div className="keyitem" key={k}><KeyRound/>{uiText(k)}</div>)}
 </div>
 {(parents.length>0||children.length>0)&&<footer>{chips(parents,true)}{chips(children,false)}</footer>}
 </div></div>
 </div>
 </div>
}
