import {Popover} from './components/ui/popover'
import {Checkbox} from './components/ui/checkbox'
import {SearchField} from './components/ui/search-field'
import {SegmentedControl} from './components/ui/tabs'
import {WindowRows} from './WindowRows'
import {goalDone} from './objectives'
import {taskPlace} from './places'
import {locale as placeLocale} from './i18n'
import {description,materials,type ObjectiveControls} from './objectives'
import {LogSync} from './LogSync'
import type {Sync} from './log-sync'
import {locale,uiText} from './i18n'
import {project} from './advance'
import type {Levels} from './advance'
import {useEffect,useMemo,useState} from 'react'
import {Search,ChevronRight,Check,MapPin,GitFork,FolderOpen,ClipboardList,KeyRound,Crosshair,PackageOpen,ArrowRight} from 'lucide-react'
import {Button} from './components/ui/button'
import {completed,unlockDelay,type Progress} from './relations'
import type {ManualStatus} from './types'
import {stageNames as stages,indexTasks,clean,condition,layout,matches,stage,type Stage,type Mode,type Filter} from './questGraph'
import {TraderAvatar} from './TraderAvatar'
import {QuestTree} from './QuestTree'
import {floorName} from './model'
import type {Bundle,Task,Status,Log,Goal} from './types'
const statusName={active:'进行中',done:'已完成',pending:'未接取'}
const action:Record<string,string>={shoot:'消灭目标',visit:'到达指定地点',giveItem:'提交物品',findItem:'找到物品',findQuestItem:'搜寻任务物品',giveQuestItem:'上交任务物品',extract:'成功撤离',plantItem:'放置物品',mark:'放置信标',skill:'提升技能',taskStatus:'完成指定任务',useItem:'使用物品',traderLevel:'提升商人等级',playerLevel:'提升等级',experience:'获得经验',buildWeapon:'组装武器',plantQuestItem:'放置任务物品',globalVariable:'满足任务条件',sellItem:'出售物品',traderStanding:'提升商人声望',dialogue:'对话'}
type Props=ObjectiveControls&{game:import('./profile').Game;back?:()=>void;jump?:{id:string};levels:Levels;side:string;tasks:Task[];names:Record<string,string>;get:(id:string)=>Status;progress:Progress;change:(id:string,s:ManualStatus)=>void;log:Log;open:(key:string,uid?:string,preview?:string)=>void;maps:string[];sync:Sync;hidden:boolean}
const allStages=Object.keys(stages) as Stage[]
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
 const [filter,update]=useState<Filter>(clean),[tree,toggle]=useState(true)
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
  update(clean)
  aim('');select(props.jump.id);toggle(false);recenter(n=>n+1)
 },[props.jump])
 const stagesById=useMemo(()=>new Map(tasks.map(t=>[t.id,stage(t,get)])),[tasks,get])
 const {list,counts}=useMemo(()=>{
  const counts=Object.fromEntries(allStages.map(s=>[s,0])) as Record<Stage,number>
  const all={...filter,stages:Object.keys(counts) as Stage[]}
  const list=tasks.filter(t=>{
   if(!matches(t,all,get))return false
   const s=stagesById.get(t.id)!
   counts[s]++
   return filter.stages.includes(s)
  }).sort((a,b)=>Number(get(b.id)==='active')-Number(get(a.id)==='active'))
  return {list,counts}
 },[tasks,filter,stagesById])
 const match=useMemo(()=>new Set(list.map(t=>t.id)),[list])
 const filtered=!!(filter.term.trim()||filter.maps.length||filter.traders.length||filter.stages!==clean.stages)
 const projection=useMemo(()=>target||mode==='frontier'?project(base,get,history,isolates,target,{
  levels:props.levels,all:broad,match:filtered?match:undefined,pin
 }):undefined,[base,get,history,isolates,target,props.levels,broad,filtered,match,pin,mode])
 const graph=useMemo(()=>projection?.graph??layout(tasks,mode==='frontier'?'all':mode,expanded),[projection,mode,tasks,expanded])
 const facets=useMemo(()=>({
  maps:[...new Set(tasks.flatMap(t=>t.maps))].map(k=>[k,names[k]||k,tasks.filter(t=>t.maps.includes(k)).length] as [string,string,number]),
  traders:[...new Set(tasks.map(t=>t.trader))].sort().map(k=>[k,k,tasks.filter(t=>t.trader===k).length] as [string,string,number])
 }),[tasks,names])
 const current=useMemo(()=>{
  if(!tree||graph.cells.has(id)||!graph.cells.size)return base.table.get(id)??list[0]??tasks[0]
  const visible=Array.from(graph.cells.values(),c=>c.task)
  return visible.find(t=>get(t.id)==='active'&&match.has(t.id))??visible.find(t=>match.has(t.id))??visible[0]
 },[tree,graph,id,base,list,tasks,get,match])
 useEffect(()=>{
  if(hidden){openMore(false);return}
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
 function go(next:string){
  if(target)aim(next)
  else if(!graph.cells.has(next)){
   if(mode==='clusters')expand(true)
   else if(mode==='frontier')pinTask(next)
   else aim(next)
  }
  select(next);recenter(n=>n+1)
 }
 function apply(delta:Partial<Filter>){
  const f={...filter,...delta}
  const hasTerm=(v:Filter)=>!!(v.maps.length||v.traders.length||v.term.trim())
  if(hasTerm(f)&&filter.stages===clean.stages&&!delta.stages)f.stages=allStages
  if(!hasTerm(f)&&f.stages===allStages)f.stages=clean.stages
  if(hasTerm(f))switchMode('frontier')
  pinTask('');aim('');update(f)
  if(!matches(current,f,get)){
   const first=tasks.find(t=>matches(t,f,get))
   if(!hasTerm(f)&&f.stages===clean.stages)select('')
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
 <div className="pad"><h2><FolderOpen/> {uiText("任务目录")} <small>{list.length} / {tasks.length}</small></h2>
 <SearchField id="task-search" placeholder={uiText("搜索任务、商人或 ID")} value={filter.term} onChange={term=>apply({term})}>
  <Button variant="ghost" aria-label={uiText("清除筛选")} onClick={()=>apply(clean)}>{uiText("重置")}</Button>
 </SearchField>
 <div className="multirow">
 <Multi label="地图" chosen={filter.maps} change={maps=>apply({maps})} options={facets.maps}/>
 <Multi label="商人" chosen={filter.traders} change={traders=>apply({traders})} options={facets.traders}/></div>
 <div className="stageGrid">{(Object.keys(stages) as Stage[]).map(k=><Button key={k} data-stage={k} aria-pressed={filter.stages.includes(k)} onClick={()=>apply({stages:flip(filter.stages,k)})}>
 <span className="checkBox" aria-hidden="true">{filter.stages.includes(k)&&<Check/>}</span>{uiText(stages[k])}<small>{counts[k]}</small></Button>)}</div>
 </div>
 <WindowRows className="scroll" rows={list} height={56} inset={12} current={list.findIndex(t=>t.id===current.id)} revision={focus} empty={<p className="pad">{uiText("无匹配任务")}</p>} render={t=><Button key={t.id} data-id={t.id} className={'record '+stagesById.get(t.id)} aria-pressed={current.id===t.id} onClick={()=>go(t.id)}><TraderAvatar name={t.trader}/><span className="questTitle" title={t.name}>{t.name}<small>{t.trader}　{uiText(stages[stagesById.get(t.id)!])}</small></span>{completed(get(t.id))?<Check/>:<ChevronRight/>}</Button>}/>
 <LogSync log={log} sync={sync} place="tasks"/>
 </aside>
 <article className="workspace">
 <div className="viewbar">
 <SegmentedControl label={locale()==='en'?'Task view':'任务视图'} value={tree?'tree':'detail'} onChange={mode=>{toggle(mode==='tree');if(mode==='tree')go(current.id)}}
  options={[['tree',<><GitFork/>{uiText("全景任务树")}</>,{id:'tree-tab'}],['detail',<><ClipboardList/>{uiText("任务详情")}</>,{id:'detail-tab'}]]}/>
 {tree&&<div className="compare">{(['frontier','all'] as const).map(k=>viewButton(k))}
 <div className="moreViews" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))openMore(false)}} onKeyDown={e=>{if(e.key==='Escape'){openMore(false);e.currentTarget.querySelector('button')?.focus()}}}>
 <Button id="more-views" aria-expanded={more} aria-pressed={!target&&!['frontier','all'].includes(mode)} onClick={()=>openMore(!more)}>{uiText(target||['frontier','all'].includes(mode)?'更多视图':modes[mode])} ▾</Button>
 {more&&<div>{(['ll','trader','matrix','clusters'] as const).map(k=>viewButton(k))}</div>}</div></div>}</div>
 {tree&&!graph.cells.size?<div className="pad">{filtered?<Button onClick={()=>apply(clean)}>{uiText("清除筛选")}</Button>:<Button onClick={()=>showAll(true)}>{uiText("全部前沿")}</Button>}<Button onClick={()=>showHistory(true)}>{uiText("显示历史")}</Button><Button onClick={()=>showIsolates(true)}>{uiText("显示独立任务")}</Button></div>:tree?<QuestTree
  levels={props.levels} projection={projection} progress={props.progress} broad={broad} onBroad={()=>{showAll(!broad);pinTask('')}}
  history={history} isolates={isolates} onHistory={()=>showHistory(!history)} onIsolates={()=>showIsolates(!isolates)}
  onFocus={()=>{aim(target?'':current.id);select(target||current.id);recenter(n=>n+1)}}
  expanded={expanded} fold={()=>{if(expanded&&graph.singles.includes(current))go(graph.lanes[0].first);expand(!expanded)}} {...{graph,match,current,focus,get,select,locked,set,detail:()=>toggle(false)}}/>:
 <Detail key={current.id} {...{props,current,locked,set,go,parents:base.parents(current),children:base.children.get(current.id)!}}/>}
 </article>
 </main>
}
import {WikiGuide} from './WikiGuide'
function Detail({props,current:t,locked,set,go,parents,children}:{props:Props;current:Task;locked:boolean;set:(s:ManualStatus)=>void;go:(id:string)=>void;parents:Task[];children:Task[]}){
 const {maps,open,names,get,log}=props
 const [spots,load]=useState<Record<string,Goal[]>>({})
 const [failed,error]=useState(false)
 const linked=maps.filter(key=>t.maps.includes(key))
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
 const delay=unlockDelay(t,locale()==='en')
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
 return <div className="brief scroll">
 <div className="sheet">
 <div className="dossier"><div><div className="brow"><TraderAvatar name={t.trader}/>{t.trader}　/　 LV {t.level||1}</div><h1>{uiText(t.name)}</h1>
 <p><MapPin/>{uiText(t.maps.map(label).join('、')||'不限地图')} <span>+{(t.xp||0).toLocaleString()} EXP</span></p></div>
 <div><SegmentedControl className="taskStatus" label={locale()==='en'?'Task status':'任务状态'} value={state==='active'||state==='done'?state:state==='available'||state==='locked'?'pending':null} onChange={set}
  options={(['pending','active','done'] as const).map(s=>[s,uiText(statusName[s]),{disabled:locked}])}/>
 {log.done.includes(t.id)&&<p>{uiText("日志已完成")}</p>}</div></div>
 <div className={'relationSummary '+state}>
  <strong>{uiText(state==='inferredDone'?'已完成，来自后续推导':stages[state])}</strong>
  {delay&&<small className="unlockDelay">{delay}</small>}
  {winner&&<span>{uiText('已完成')} <Button variant="ghost" onClick={()=>go(winner.id)}>{winner.name}</Button></span>}
  {state==='failed'&&t.restartable&&<span>{uiText('可重接')}</span>}
  {sources.map(u=><Button variant="ghost" key={u.id} onClick={()=>go(u.id)}>{u.name} <ArrowRight/></Button>)}
  {state==='inferredDone'&&<small>{uiText('仅推导任务完成，子目标仍按实际记录显示')}</small>}
  {t.hasOtherFail&&<small>{uiText('另有非任务失败条件')}</small>}
 </div>
 {!!conflicts.length&&<div className="links conflictLinks"><small>{uiText('完成将导致以下任务失败')}</small>
  {conflicts.map(u=><Button variant="ghost" key={u.id} onClick={()=>go(u.id)}>{u.name}</Button>)}
 </div>}
 <WikiGuide link={t.wikiLink}/>
 <div className="cols">
 <div><h2><Crosshair/>{uiText("任务目标")} <small>{t.goals.length}</small></h2>
 {t.goals.map(g=><div className="objective" key={g.id}>
 <Checkbox className="objectiveCheck" label={description(g.id,locale()==='en')??uiText(action[g.type]||g.type)} checked={goalDone(log,t.id,g.id)||log.done.includes(t.id)&&!g.optional} disabled={locked||props.verified.objectives.includes(g.id)} onChange={()=>props.toggleGoal(g.id,t.id)}/><div>
 <strong>{description(g.id,locale()==='en')??uiText(action[g.type]||g.type)} {uiText(g.optional?'（可选）':'')}</strong>
 {g.maps.length>0&&<p>{uiText(g.maps.map(label).join('、'))}</p>}
 {g.items.length>0&&<p>{uiText(g.items.length===1?materials(g,locale()==='en',uiText)[0]:'可用 '+g.items.length+' 种物品')}</p>}
 {g.fir===true&&<em>{uiText("FIR 局内拾取")}</em>}
 {g.fir===false&&<small>{uiText("无需 FIR")}</small>}
 </div><span>{g.count?'× '+g.count:''}</span>
 </div>)}
 {t.goals.some(g=>g.items.length)&&<h2><PackageOpen/>{uiText("物品需求")}</h2>}
 {t.goals.filter(g=>g.items.length).map(g=><div key={g.id} className="material"><div><strong>{uiText(action[g.type])} {g.count||1} {uiText("件")}</strong>{g.fir&&<em>FIR</em>}</div>
 <div>{materials(g,locale()==='en',uiText).map(k=><span key={k}>{k}</span>)}</div></div>)}
 </div>
 <div>{linked.length>0&&<h2><MapPin/>{uiText("地图位置")}</h2>}
 {failed&&<p className="warning">{uiText("暂时无法加载地图")}</p>}
 {linked.map(k=><div key={k} className="locations">
 <Button onClick={()=>open(k)}>{uiText(label(k))} <small>{k.toUpperCase()}</small><ChevronRight/></Button>
 {props.get(t.id)!=='active'&&!!spots[k]?.length&&<Button className="previewTask" onClick={()=>open(k,spots[k][0].uid,t.id)}>{locale()==='en'?'Preview on map':'地图临时看'}</Button>}
 {spots[k]?.map(p=><Button key={p.uid} className="spot" onClick={()=>open(k,p.uid,props.get(t.id)==='active'?undefined:t.id)}>
 <Crosshair/><span>{uiText(taskPlace(p,placeLocale()==='en'))}　{uiText(floorName(p.floor))} {uiText(p.candidate?'候选点':'')}
 <small>X {p.x.toFixed(1)}　Z {p.z.toFixed(1)}</small></span><ArrowRight/></Button>)}
 </div>)}
 {keys.length>0&&<h2><KeyRound/>{uiText("钥匙要求")}</h2>}
 {keys.map(k=><div className="keyitem" key={k}><KeyRound/>{uiText(k)}</div>)}
 </div></div>
 {(parents.length>0||children.length>0)&&<footer>{chips(parents,true)}{chips(children,false)}</footer>}
 </div>
 </div>
}
