import {Art} from './ItemArt'
import {FirBadge} from './FirBadge'
import {Nearby,PlanRail,place,RaidBrief,RouteNote} from './RaidBrief'
import {raidPlan,type Briefing} from './raid-plan'
import {Popover} from './components/ui/popover'
import {Checkbox} from './components/ui/checkbox'
import {SearchField} from './components/ui/search-field'
import {SegmentedControl} from './components/ui/tabs'
import {WindowRows} from './WindowRows'
import {goalDone} from './objectives'
import {taskPlace} from './places'
import {locale as placeLocale} from './i18n'
import {description,inlineItemTitle,materials,type ObjectiveControls} from './objectives'
import {LogSync} from './LogSync'
import type {Sync} from './log-sync'
import {locale,uiText} from './i18n'
import {project} from './advance'
import type {Levels} from './advance'
import {useEffect,useMemo,useState} from 'react'
import {Search,ChevronRight,Check,MapPin,GitFork,FolderOpen,ClipboardList,KeyRound,Crosshair,ArrowRight} from 'lucide-react'
import {Button} from './components/ui/button'
import {completed,conflictLabels,unlockDelay,type Progress} from './relations'
import type {ManualStatus} from './types'
import {stageNames as stages,indexTasks,clean,condition,layout,matches,stage,stageLabel,stageFilters,journalRows,filtered as isFiltered,type Mode,type Filter} from './questGraph'
import {TraderAvatar} from './TraderAvatar'
import {QuestTree} from './QuestTree'
import {floorName} from './model'
import type {Bundle,Task,Status,Log,Goal} from './types'
const statusName={active:'进行中',done:'已完成',pending:'未接取'}
const action:Record<string,string>={shoot:'消灭目标',visit:'到达指定地点',giveItem:'提交物品',findItem:'找到物品',findQuestItem:'搜寻任务物品',giveQuestItem:'上交任务物品',extract:'成功撤离',plantItem:'放置物品',mark:'放置信标',skill:'提升技能',taskStatus:'完成指定任务',useItem:'使用物品',traderLevel:'提升商人等级',playerLevel:'提升等级',experience:'获得经验',buildWeapon:'组装武器',plantQuestItem:'放置任务物品',globalVariable:'满足任务条件',sellItem:'出售物品',traderStanding:'提升商人声望',dialogue:'对话'}
export type Props=ObjectiveControls&{showItem:(item:{id:string;name:string})=>void;game:import('./profile').Game;back?:()=>void;jump?:{id:string};levels:Levels;side:string;tasks:Task[];names:Record<string,string>;get:(id:string)=>Status;progress:Progress;change:(id:string,s:ManualStatus)=>void;log:Log;open:(key:string,uid?:string,preview?:string)=>void;maps:string[];sync:Sync;hidden:boolean}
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
export function Tasks(props:Props){
 const {tasks,names,get,change,log,hidden,sync}=props
 const [filter,update]=useState<Filter>(clean),[tree,toggle]=useState(false)
 const en=locale()==='en'
 const [scope,view]=useState<'plan'|'all'|'ready'|'review'>('plan')
 const [map,pick]=useState(''),[detail,show]=useState(false),[chain,dialog]=useState(false)
 const plan=useMemo(()=>raidPlan(tasks,get,log,new Set(Object.keys(names))),[tasks,get,log,names])
 const active=plan.groups.find(g=>g.key===map)??plan.groups[0]
 const planning=scope==='plan'&&!filter.term.trim()
 const brief=planning&&!detail&&!tree
 const review=scope==='review'&&!filter.term.trim()
 useEffect(()=>{
  if(review&&!plan.review.length){view('plan');show(false);select('')}
 },[review,plan.review.length])
 const [mode,switchMode]=useState<JournalMode>('frontier'),[expanded,expand]=useState(false)
 const [history,showHistory]=useState(false),[isolates,showIsolates]=useState(false)
 const [target,aim]=useState('')
 const [broad,showAll]=useState(false),[pin,pinTask]=useState('')
 const base=useMemo(()=>indexTasks(tasks),[tasks])
 const [id,select]=useState('')
 const [focus,recenter]=useState(0)
 const [more,openMore]=useState(false)
 useEffect(()=>{
  if(!props.jump||!base.table.has(props.jump.id))return
  view('all');show(true);update({...clean,stages:[...stageFilters]})
  aim('');select(props.jump.id);toggle(false);recenter(n=>n+1)
 },[props.jump])
 const {list,counts,stagesById}=useMemo(()=>journalRows(review?plan.review:tasks,filter,get),[tasks,filter,get,review,plan])
 const available=useMemo(()=>journalRows(tasks,clean,get).counts.available,[tasks,get])
 const match=useMemo(()=>new Set(list.map(t=>t.id)),[list])
 const filtered=isFiltered(filter)
 const projection=useMemo(()=>tree&&!hidden&&(target||mode==='frontier')?project(base,get,history,isolates,target,{
  levels:props.levels,all:broad,match:filtered?match:undefined,pin
 }):undefined,[tree,hidden,base,get,history,isolates,target,props.levels,broad,filtered,match,pin,mode])
 const graph=useMemo(()=>tree&&!hidden?projection?.graph??layout(tasks,mode==='frontier'?'all':mode,expanded):undefined,[tree,hidden,projection,mode,tasks,expanded])
 const facets=useMemo(()=>({
  maps:[...new Set(tasks.flatMap(t=>t.maps))].map(k=>[k,names[k]||k,tasks.filter(t=>t.maps.includes(k)).length] as [string,string,number]),
  traders:[...new Set(tasks.map(t=>t.trader))].sort().map(k=>[k,k,tasks.filter(t=>t.trader===k).length] as [string,string,number])
 }),[tasks,names])
 const current=useMemo(()=>{
  if(!planning&&!graph&&!match.has(id)&&list.length)return list[0]
  if(!graph||graph.cells.has(id)||!graph.cells.size)return base.table.get(id)??list[0]??tasks[0]
  const visible=Array.from(graph.cells.values(),c=>c.task)
  return visible.find(t=>get(t.id)==='active'&&match.has(t.id))??visible.find(t=>match.has(t.id))??visible[0]
 },[planning,graph,id,base,list,tasks,get,match])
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
 function choose(g:Briefing){
  pick(g.key);show(false);toggle(false);select('');aim('');pinTask('')
 }
 function switchScope(s:typeof scope){
  view(s);toggle(false);show(false);select('');aim('');pinTask('')
  update({...clean,stages:s==='ready'?['available']:s==='all'?[...stageFilters]:clean.stages})
 }
 function go(next:string){
  if(!planning&&!tree&&!match.has(next)){
   view('all');update({...clean,stages:[...stageFilters]})
  }
  show(true)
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
  if(delta.term!==undefined){show(false);select('')}
  if(isFiltered(f))switchMode('frontier')
  pinTask('');aim('');update(f)
  if(!matches(current,f,get)){
   const first=tasks.find(t=>matches(t,f,get))
   if(!isFiltered(f))select('')
   else if(first){select(first.id);recenter(n=>n+1)}
  }
 }
 function viewButton(k:JournalMode){return <Button key={k} data-mode={k} aria-pressed={!target&&mode===k} onClick={()=>{
  if(k==='clusters'&&!current.parents.length&&!base.children.get(current.id)?.length)expand(true)
  openMore(false);aim('');pinTask('');select(current.id);switchMode(k);recenter(n=>n+1)
 }}>{uiText(k==='frontier'&&broad?'全部前沿':modes[k])}</Button>}
 const locked=log.done.includes(current.id)||!!log.failed?.includes(current.id)
 const set=(s:ManualStatus)=>{if(!locked)change(current.id,s)}
 return <main className="journal">
 <aside className="catalog">
 {props.back&&<Button variant="secondary" id="back-map" title="Alt + ←" onClick={props.back}>← {locale()==='en'?'Back to map':'返回地图'}<kbd>Alt + ←</kbd></Button>}
 <div className="pad planHead">
  <SearchField id="task-search" placeholder={uiText("搜索任务、商人或 ID")} value={filter.term} onChange={term=>apply({term})}>
  <Button variant="ghost" aria-label={uiText("清除筛选")} onClick={()=>switchScope(scope)}>{uiText("重置")}</Button>
 </SearchField>
 <SegmentedControl label={en?'Task list':'任务分组'} value={planning?'plan':'all'} onChange={switchScope}
  options={[['plan',en?'Raid plan':'本局计划',{id:'plan-tab'}],['all',en?'All':'全部',{id:'all-tasks'}]]}/>
 <div className="planPills">
  {plan.review.length>0&&<button className="review" aria-pressed={review} onClick={()=>switchScope(review?'plan':'review')}>{en?'Review':'待核对交付'} {plan.review.length}</button>}
  <button aria-pressed={scope==='ready'} onClick={()=>switchScope(scope==='ready'?'plan':'ready')}>{en?'Available':'可接'} {available}</button>
 </div>
 {!planning&&!review&&<><div className="multirow">
 <Multi label="地图" chosen={filter.maps} change={maps=>apply({maps})} options={facets.maps}/>
 <Multi label="商人" chosen={filter.traders} change={traders=>apply({traders})} options={facets.traders}/></div>
 <div className="stageGrid">{stageFilters.map(k=>{
  const label=uiText(k==='ended'?'已结束':stages[k])
  return <label key={k} data-stage={k}>
   <Checkbox label={label} checked={filter.stages.includes(k)} onChange={()=>apply({stages:flip(filter.stages,k)})}/>
   {label}<small>{counts[k]}</small>
  </label>
 })}</div></>}
 </div>
 {planning?<PlanRail {...plan} active={active} detail={detail?current.id:undefined} choose={choose} go={t=>go(t.id)}/>:
 <WindowRows className="scroll" rows={list} height={56} inset={12} current={list.findIndex(t=>t.id===current.id)} revision={focus} empty={<p className="pad">{uiText("无匹配任务")}</p>} render={t=><Button key={t.id} data-id={t.id} className={'record '+stagesById.get(t.id)} aria-pressed={current.id===t.id} onClick={()=>go(t.id)}><TraderAvatar name={t.trader}/><span className="questTitle" title={t.name}>{t.name}<small>{t.trader}　{uiText(stageLabel(t,stagesById.get(t.id)!))}</small></span>{completed(get(t.id))?<Check/>:<ChevronRight/>}</Button>}/>}
 <LogSync log={log} sync={sync} place="tasks"/>
 </aside>
 <article className="workspace">
 <div className="viewbar">
 {!tree&&<div className="planNav">
  {planning&&detail?<Button variant="ghost" id="back-brief" onClick={()=>{show(false);select('')}}>← {en?'Back to ':'返回'}{active?place(active.key)+(en?' brief':'本局简报'):en?'raid plan':'本局计划'}</Button>:
   <strong>{brief?(en?'Raid plan':'本局计划'):uiText('任务详情')}</strong>}
  {!brief&&(planning||!!list.length)&&<Button id="near-chain" variant="ghost" onClick={()=>dialog(true)}><GitFork/>{en?'Task chain':'查看任务链'}</Button>}
 </div>}
 {tree?<Button id="detail-tab" onClick={()=>{toggle(false);show(true);select(current.id)}}><ClipboardList/>{uiText('任务详情')}</Button>:
  <Button id="tree-tab" onClick={()=>{toggle(true);pinTask(current.id)}}><GitFork/>{uiText('全景任务树')}</Button>}
 {tree&&<div className="compare">{(['frontier','all'] as const).map(k=>viewButton(k))}
 <div className="moreViews" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))openMore(false)}} onKeyDown={e=>{if(e.key==='Escape'){openMore(false);e.currentTarget.querySelector('button')?.focus()}}}>
 <Button id="more-views" aria-expanded={more} aria-pressed={!target&&!['frontier','all'].includes(mode)} onClick={()=>openMore(!more)}>{uiText(target||['frontier','all'].includes(mode)?'更多视图':modes[mode])} ▾</Button>
 {more&&<div>{(['ll','trader','matrix','clusters'] as const).map(k=>viewButton(k))}</div>}</div></div>}</div>
 {chain&&!tree&&<Nearby {...{base,current,get,go}} close={()=>dialog(false)}/>}
 {brief?active?<RaidBrief key={active.key} props={props} group={active} go={t=>go(t.id)}/>:
 <div className="emptyPlan"><FolderOpen/><h2>{en?'No active objectives':'暂无进行中的必做目标'}</h2>
 <Button variant="outline" onClick={()=>switchScope('all')}>{en?'Browse all tasks':'浏览全部任务'}</Button></div>:
 graph&&!graph.cells.size?<div className="pad">{filtered?<Button onClick={()=>apply(clean)}>{uiText("清除筛选")}</Button>:<Button onClick={()=>showAll(true)}>{uiText("全部前沿")}</Button>}<Button onClick={()=>showHistory(true)}>{uiText("显示历史")}</Button><Button onClick={()=>showIsolates(true)}>{uiText("显示独立任务")}</Button></div>:graph?<QuestTree
  levels={props.levels} projection={projection} progress={props.progress} broad={broad} onBroad={()=>{showAll(!broad);pinTask('')}}
  history={history} isolates={isolates} onHistory={()=>showHistory(!history)} onIsolates={()=>showIsolates(!isolates)}
  onFocus={()=>{aim(target?'':current.id);select(target||current.id);recenter(n=>n+1)}}
  expanded={expanded} fold={()=>{if(expanded&&graph.singles.includes(current))go(graph.lanes[0].first);expand(!expanded)}} {...{graph,match,current,focus,get,select,locked,set,detail:()=>{toggle(false);show(true);select(current.id)}}}/>:
 !planning&&!list.length?<div className="emptyPlan">{uiText('无匹配任务')}</div>:
 <Detail key={current.id} {...{props,current,locked,set,go,parents:base.parents(current),children:base.children.get(current.id)!}}/>}
 </article>
 </main>
}
import {WikiGuide} from './WikiGuide'
function GoalText({goal,title,show}:{title:string;goal:Task['goals'][number];show:Props['showItem']}){
 const en=locale()==='en'
 const names=useMemo(()=>materials(goal,en,uiText),[goal,en])
 function chip(name:string,i:number){
  const id=goal.itemIds[i]
  if(!id)return <span key={i}>{name}</span>
  return <Button key={id+':'+i} variant="ghost" className="goalItem" title={name} onClick={()=>show({id,name})}>
   <Art item={{id}}/><span>{name}</span>
  </Button>
 }
 const label=names.length===1?inlineItemTitle(title,names[0]):title
 return <div className="goalLine">
  {(label||goal.optional)&&<strong>{label}{goal.optional&&uiText('（可选）')}</strong>}
  {names.length>0&&(names.length<=3?<div className="goalItems">{names.map(chip)}</div>:<details className="goalOptions">
  <summary>{en?names.length+' eligible items':'可用 '+names.length+' 种物品'}</summary>
  <WindowRows rows={names} className="goalScroll scroll" height={36} empty={null} render={chip}/>
 </details>)}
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
   const r=await fetch('./maps/'+k+'.json',{signal:abort.signal})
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
 const keys=[...new Set([...t.keys.flatMap(k=>k.items),...t.goals.flatMap(g=>g.keys)])]
 const label=(m:string)=>names[m]||m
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
 <p><MapPin/>{uiText(t.maps.map(label).join('、')||'不限地图')} <span>+{(t.xp||0).toLocaleString()} EXP</span></p></div>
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
 <Checkbox className="objectiveCheck" label={description(g.id,locale()==='en')??uiText(action[g.type]||g.type)} checked={goalDone(log,t.id,g.id)||log.done.includes(t.id)&&!g.optional} disabled={locked||props.verified.objectives.includes(g.id)} onChange={()=>props.toggleGoal(g.id,t.id)}/><div>
 <GoalText goal={g} title={description(g.id,locale()==='en')??uiText(action[g.type]||g.type)} show={props.showItem}/>
 {g.maps.length>0&&<p>{uiText(g.maps.map(label).join('、'))}</p>}
 {g.fir===false&&<small>{uiText("无需战局内找到")}</small>}
 </div><span>{g.fir&&<FirBadge/>}{g.count||g.items.length?'× '+(g.count||1):''}</span>
 </div>)}
 </div>
 <div>{linked.length>0&&<h2><MapPin/>{uiText("地图位置")}</h2>}
 {failed&&<p className="warning">{uiText("暂时无法加载地图")}</p>}
 {linked.map(k=><div key={k} className="locations">
 {t.goals.filter(g=>g.transit?.to===k).map(g=><small key={g.id} className="transferOnly">
  {locale()==='en'?'No direct queue. Enter from ':'不可直排，需从'}{place(g.transit!.from)}{locale()==='en'?'':'转入'}
 </small>)}
 <Button onClick={()=>open(k)}>{uiText(label(k))} <small>{k.toUpperCase()}</small><ChevronRight/></Button>
 {!!spots[k]?.length&&<Button variant="ghost" className="viewOnMap" onClick={()=>open(k,spots[k][0].uid,state==='active'?undefined:t.id)}><MapPin size={13}/>{uiText('地图查看')}</Button>}
 {spots[k]?.map(p=><Button key={p.uid} className="spot" onClick={()=>open(k,p.uid,props.get(t.id)==='active'?undefined:t.id)}>
 <Crosshair/><span>{uiText(taskPlace(p,placeLocale()==='en'))}　{uiText(floorName(p.floor))} {uiText(p.candidate?'候选点':'')}
 <small>X {p.x.toFixed(1)}　Z {p.z.toFixed(1)}</small></span><ArrowRight/></Button>)}
 </div>)}
 {keys.length>0&&<h2><KeyRound/>{uiText("钥匙要求")}</h2>}
 {keys.map(k=><div className="keyitem" key={k}><KeyRound/>{uiText(k)}</div>)}
 </div>
 {(parents.length>0||children.length>0)&&<footer>{chips(parents,true)}{chips(children,false)}</footer>}
 </div></div>
 </div>
 </div>
}
