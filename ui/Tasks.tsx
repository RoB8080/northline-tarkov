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
import {clean,condition,layout,matches,stage,type Stage,type Mode,type Filter} from './questGraph'
import {TraderAvatar} from './TraderAvatar'
import {QuestTree} from './QuestTree'
import {floorName} from './model'
import type {Bundle,Task,Status,Log,Goal} from './types'
const statusName={active:'进行中',done:'已完成',pending:'未接取'}
const action:Record<string,string>={shoot:'消灭目标',visit:'到达指定地点',giveItem:'提交物品',findItem:'找到物品',findQuestItem:'搜寻任务物品',giveQuestItem:'上交任务物品',extract:'成功撤离',plantItem:'放置物品',mark:'放置信标',skill:'提升技能',taskStatus:'完成指定任务',useItem:'使用物品',traderLevel:'提升商人等级',playerLevel:'提升等级',experience:'获得经验',buildWeapon:'组装武器',plantQuestItem:'放置任务物品',globalVariable:'满足任务条件',sellItem:'出售物品',traderStanding:'提升商人声望',dialogue:'对话'}
type Props=ObjectiveControls&{game:import('./profile').Game;back?:()=>void;jump?:{id:string};levels:Levels;side:string;tasks:Task[];names:Record<string,string>;get:(id:string)=>Status;change:(id:string,s:Status)=>void;log:Log;open:(key:string,uid?:string,preview?:string)=>void;maps:string[];sync:Sync;hidden:boolean}
const stages={active:'进行中',available:'可接取',locked:'未解锁',done:'已完成'}
type JournalMode=Mode|'frontier'
const modes={frontier:'推进前沿',all:'全图',ll:'好感 × 深度',trader:'商人 × 深度',matrix:'商人 × 好感',clusters:'依赖链簇'}
function flip<T,>(values:T[],v:T){return values.includes(v)?values.filter(x=>x!==v):[...values,v]}
function Multi({label,options,chosen,change}:{label:string;options:[string,string,number][];chosen:string[];change:(v:string[])=>void}){
 const [open,set]=useState(false)
 return <div className="multi" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))set(false)}} onKeyDown={e=>{if(e.key==='Escape'){set(false);e.currentTarget.querySelector('button')?.focus()}}}>
 <Button aria-label={uiText(label+'筛选')} aria-expanded={open} onClick={()=>set(!open)}>{uiText(label)}　{uiText(chosen.length||'全部')} ▾</Button>
 {open&&<div className="multiList"><Button variant="ghost" onClick={()=>change([])}>{uiText("清空")} {uiText(label)} {uiText("选择")}</Button>
 {options.map(([k,n,count])=><label key={k}><input type="checkbox" checked={chosen.includes(k)} onChange={()=>change(flip(chosen,k))}/>{label==='商人'&&<TraderAvatar name={n}/>}{uiText(n)}<small>{count}</small></label>)}</div>}</div>
}
export function Tasks(props:Props){
 const {tasks,names,get,change,log,hidden,sync}=props
 const [filter,update]=useState<Filter>(clean),[tree,toggle]=useState(true)
 const [mode,switchMode]=useState<JournalMode>('frontier'),[expanded,expand]=useState(false)
 const [history,showHistory]=useState(false),[isolates,showIsolates]=useState(false)
 const [target,aim]=useState('')
 const base=useMemo(()=>layout(tasks),[tasks])
 const statuses=tasks.map(t=>get(t.id)).join(',')
 const projection=useMemo(()=>target||mode==='frontier'?project(base,get,history,isolates,target):undefined,[base,target,mode,history,isolates,statuses])
 const graph=useMemo(()=>projection?.graph??(mode==='frontier'||mode==='all'?base:layout(tasks,mode,expanded)),[projection,base,mode,tasks,expanded])
 const [id,select]=useState(()=>{
  const active=Array.from(graph.cells.values(),c=>c.task).filter(t=>get(t.id)==='active')
  return (active.find(t=>graph.parents(t).length&&graph.children.get(t.id)?.length)
   ??active.find(t=>graph.parents(t).length||graph.children.get(t.id)?.length)??active[0]??tasks[0]).id
 })
 const [focus,recenter]=useState(0)
 const [more,openMore]=useState(false)
 useEffect(()=>{
  if(!props.jump||!base.cells.has(props.jump.id))return
  update({...clean,stages:['active','available','locked','done']})
  aim('');select(props.jump.id);toggle(false);recenter(n=>n+1)
 },[props.jump])
 const stagesById=useMemo(()=>new Map(tasks.map(t=>[t.id,stage(t,get)])),[tasks,statuses])
 const {list,counts}=useMemo(()=>{
  const counts={active:0,available:0,locked:0,done:0}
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
 const facets=useMemo(()=>({
  maps:[...new Set(tasks.flatMap(t=>t.maps))].map(k=>[k,names[k]||k,tasks.filter(t=>t.maps.includes(k)).length] as [string,string,number]),
  traders:[...new Set(tasks.map(t=>t.trader))].sort().map(k=>[k,k,tasks.filter(t=>t.trader===k).length] as [string,string,number])
 }),[tasks,names])
 const current=tree&&!graph.cells.has(id)&&graph.cells.size
  ?(Array.from(graph.cells.values()).find(c=>match.has(c.task.id))||graph.cells.values().next().value!).task
  :base.cells.get(id)!.task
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
   else if(base.singles.includes(base.cells.get(next)!.task))showIsolates(true)
   else if(get(next)==='done')showHistory(true)
   else aim(next)
  }
  select(next);recenter(n=>n+1)
 }
 function apply(delta:Partial<Filter>){
  const f={...filter,...delta};update(f)
  if(!matches(current,f,get)){
   const first=tasks.find(t=>matches(t,f,get))
   if(first)go(first.id)
  }
 }
 function viewButton(k:JournalMode){return <Button key={k} data-mode={k} aria-pressed={!target&&mode===k} onClick={()=>{
  if(k==='clusters'&&!current.parents.length&&!base.children.get(current.id)?.length)expand(true)
  openMore(false);aim('');select(current.id);switchMode(k);recenter(n=>n+1)
 }}>{uiText(modes[k])}</Button>}
 const locked=log.done.includes(current.id)
 const set=(s:Status)=>{if(!locked)change(current.id,s)}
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
 <WindowRows className="scroll" rows={list} height={56} inset={12} current={list.findIndex(t=>t.id===current.id)} revision={focus} empty={<p className="pad">{uiText("无匹配任务")}</p>} render={t=><Button key={t.id} data-id={t.id} className={'record '+stagesById.get(t.id)} aria-pressed={current.id===t.id} onClick={()=>go(t.id)}><TraderAvatar name={t.trader}/><span className="questTitle" title={t.name}>{t.name}<small>{t.trader}　{uiText(stages[stagesById.get(t.id)!])}</small></span>{get(t.id)==='done'?<Check/>:<ChevronRight/>}</Button>}/>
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
 {tree&&!graph.cells.size?<div className="pad"><Button onClick={()=>showHistory(true)}>{uiText("显示历史")}</Button><Button onClick={()=>showIsolates(true)}>{uiText("显示独立任务")}</Button></div>:tree?<QuestTree
  levels={props.levels} projection={projection}
  history={history} isolates={isolates} onHistory={()=>showHistory(!history)} onIsolates={()=>showIsolates(!isolates)}
  onFocus={()=>{aim(target?'':current.id);select(target||current.id);recenter(n=>n+1)}}
  expanded={expanded} fold={()=>{if(expanded&&graph.singles.includes(current))go(graph.lanes[0].first);expand(!expanded)}} {...{graph,match,current,focus,get,select,locked,set,detail:()=>toggle(false)}}/>:
 <Detail key={current.id} {...{props,current,locked,set,go,parents:base.parents(current),children:base.children.get(current.id)!}}/>}
 </article>
 </main>
}
import {WikiGuide} from './WikiGuide'
function Detail({props,current:t,locked,set,go,parents,children}:{props:Props;current:Task;locked:boolean;set:(s:Status)=>void;go:(id:string)=>void;parents:Task[];children:Task[]}){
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
 const keys=[...new Set([...t.keys.flatMap(k=>k.items),...t.goals.flatMap(g=>g.keys)])]
 const label=(m:string)=>names[m]||m
 function chips(rows:Task[],before:boolean){
  if(!rows.length)return null
  return <div className="links"><small>{uiText(before?'前置任务':'后续任务')}</small>
   {rows.map(u=>{
    const rule=(before?t:u).parents.find(p=>p.id===(before?u.id:t.id))
    return <Button key={u.id} className={'chip '+get(u.id)} onClick={()=>go(u.id)}><i/>{uiText(u.name)}
     {rule&&condition(rule.status)!=='完成'&&<small>{uiText("需")}{uiText(condition(rule.status))}</small>}<ArrowRight/></Button>
   })}</div>
 }
 return <div className="brief scroll">
 <div className="sheet">
 <div className="dossier"><div><div className="brow"><TraderAvatar name={t.trader}/>{t.trader}　/　 LV {t.level||1}</div><h1>{uiText(t.name)}</h1>
 <p><MapPin/>{uiText(t.maps.map(label).join('、')||'不限地图')} <span>+{(t.xp||0).toLocaleString()} EXP</span></p></div>
 <div><SegmentedControl className="taskStatus" label={locale()==='en'?'Task status':'任务状态'} value={get(t.id)} onChange={set}
  options={(['pending','active','done'] as const).map(s=>[s,uiText(statusName[s]),{disabled:locked}])}/>
 {locked&&<p>{uiText("日志已完成")}</p>}</div></div>
 <WikiGuide link={t.wikiLink}/>
 <div className="cols">
 <div><h2><Crosshair/>{uiText("任务目标")} <small>{t.goals.length}</small></h2>
 {t.goals.map(g=><div className="objective" key={g.id}>
 <input className="objectiveCheck" type="checkbox" aria-label={description(g.id,locale()==='en')??uiText(action[g.type]||g.type)} checked={goalDone(log,t.id,g.id)||locked&&!g.optional} disabled={locked||props.verified.objectives.includes(g.id)} onChange={()=>props.toggleGoal(g.id,t.id)}/><div>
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
