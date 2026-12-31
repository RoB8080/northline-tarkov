import {Dialog} from './components/ui/dialog'
import {FirBadge} from './FirBadge'
import {description,goalMapHint} from './objectives'
import {Popover} from './components/ui/popover'
import {AlertDialog} from './components/ui/alert-dialog'
import {Textarea} from './components/ui/field'
import {SegmentedControl} from './components/ui/tabs'
import {Button} from './components/ui/button'
import {Select} from './components/ui/select'
import {lazy,Suspense,useEffect,useMemo,useRef,useState} from 'react'
import {Check,ChevronRight,Clock3,Ellipsis,History,MapPin,NotebookPen,Play,Trash2,Waypoints} from 'lucide-react'
import {useLocale} from './Language'
import {names} from './map-names'
import {uiText,taskName} from './i18n'
import {chains,readRaids,type Raid,type RecordPin} from './raid-record'
import type {Records} from './RaidHistory'
import type {Task} from './types'
import './raids.css'

const WikiGuide=lazy(()=>import('./WikiGuide').then(m=>({default:m.WikiGuide})))
const duration=(ms?:number)=>ms==null?'—':[Math.floor(ms/60000),Math.floor(ms/1000)%60].map(x=>String(x).padStart(2,'0')).join(':')
const time=(ms:number)=>new Date(ms).toLocaleString('sv-SE').slice(0,19)
function Notes({row,book,label}:{row:Raid;book:Records;label:string}){
 const [value,set]=useState(row.note??'')
 const dirty=useRef<string|undefined>(undefined)
 function flush(){
  if(dirty.current!==undefined){book.edit(row,{note:dirty.current});dirty.current=undefined}
 }
 useEffect(()=>{const timer=setTimeout(flush,450);return ()=>clearTimeout(timer)},[value])
 useEffect(()=>{window.addEventListener('pagehide',flush);return ()=>{window.removeEventListener('pagehide',flush);flush()}},[])
 return <Textarea maxLength={1200} aria-label={label} placeholder={label} value={value} onBlur={flush} onChange={e=>{dirty.current=e.target.value;set(e.target.value)}}/>
}

export function Raids({book,tasks,visible,enter}:{book:Records;tasks:Task[];visible:boolean;enter:(r:Raid,point?:RecordPin['world'])=>void}){
 const en=useLocale()==='en',t=(zh:string,eng:string)=>en?eng:zh
 const [map,pick]=useState(''),[host,setHost]=useState(''),[result,setResult]=useState('')
 const [selected,select]=useState('')
 const rows=useMemo(()=>readRaids(localStorage,book.mode),[book.mode,book.revision])
 const taskIndex=useMemo(()=>new Map(tasks.map(task=>[task.id,task])),[tasks])
 const [detail,showTask]=useState('')
 const current=taskIndex.get(detail)
 useEffect(()=>{if(!visible)showTask('')},[visible])
 const groups=chains(rows)
 const matches=(r:Raid)=>(!map||r.map===map)&&(!host||host===r.host)&&(!result||result===(r.result||'unset'))
 const shown=groups.filter(g=>g.some(matches))
 const group=shown.find(g=>g.some(r=>r.id===selected&&matches(r)))??shown[0]
 const r=group?.find(a=>a.id===selected&&matches(a))??group?.find(matches)
 const name=(m:string)=>uiText(names[m]??m)
 const outcomes:Record<string,string>={alive:t('生还','Survived'),dead:t('阵亡','Died'),unset:t('未标记','Unmarked')}
 const hosts:Record<string,string>={online:t('联网','Online'),local:t('本地','Local')}
 const all=t('全部','All')
 const segment=(label:string,items:Record<string,string>,current:string,set:(v:string)=>void)=>
  <div className="raidChoice"><span>{label}</span><SegmentedControl className="raidSeg" label={label} options={Object.entries(items)} value={current} onChange={set}/></div>
 const total=(g:Raid[])=>g.reduce((n,x)=>n+x.duration,0)
 const span=(g:Raid[])=>(g.every(x=>x.complete)?'':'~')+duration(total(g))
 const more=t('更多操作','More actions')
 const remove=group?.length>1?t('删除本段','Delete segment'):t('删除战局','Delete raid')
 const blank=t('暂无记录','No entries')
 const heading=t('战局','Raids')
 return <main className="raidsPage" hidden={!visible}>
  <div className="raidFilters">
   <h2><History/>{heading}</h2>
   <Select label={t('地图','Map')} value={map} onChange={pick}
    options={[{value:'',label:t('全部地图','All maps')},...Object.keys(names).map(value=>({value,label:name(value)}))]}/>
   {segment(t('连接方式','Connection'),{'':all,...hosts},host,setHost)}
   {segment(t('战果筛选','Raid outcome'),{'':all,...outcomes},result,setResult)}
   {book.clock&&<Button variant="primary" className="saveNow" onClick={book.archive}>{book.saved===book.clock.id?t('更新存档','Update raid'):t('存档本局','Save raid')}</Button>}
   <small>{t('总局数','Raids')} <b>{shown.length}</b>　{t('平均时长','Avg time')} <b>{shown.length?duration(shown.reduce((n,g)=>n+total(g),0)/shown.length):'—'}</b></small>
  </div>
  {book.error&&<p role="alert">{t('保存失败，请检查存储空间','Storage unavailable')}</p>}
  {!r?<div className="raidBlank"><History size={30}/><h2>{rows.length?t('没有符合条件的战局','No matching raids'):t('暂无战局记录','No raids yet')}</h2>{(map||host||result)&&<Button variant="secondary" onClick={()=>{pick('');setHost('');setResult('')}}>{t('清空筛选','Clear filters')}</Button>}{rows.length?t('试试其他筛选条件','Try different filters'):t('战局结束后自动存档，也可在战局中手动保存。','Raids are archived when they end. You can also save during a raid.')}</div>:
  <div className="raidColumns">
   <div className="raidTimeline scroll">{shown.map(g=>{
    const a=group===g?r:g.find(matches)!
    return <Button variant="ghost" key={g[0].id} aria-pressed={group===g} data-result={a.result} onClick={()=>select(a.id)}>
     <span><strong>{g.map(v=>name(v.map)).join(' → ')}</strong><b>{span(g)}</b></span>
     <span>{time(g[0].start)}<em>{hosts[a.host??'']??'—'}</em></span>
     <span><em>{outcomes[a.result??'unset']}</em><MapPin/>{g.flatMap(x=>x.pins).length}<NotebookPen/>{g.flatMap(x=>x.tasks).length}</span>
    </Button>
   })}</div>
   <div className="raidReport scroll" key={r.id}>
    <div className="raidHead">
     <div><h1>{name(r.map)}</h1><div className="raidMeta">
      <time>{time(r.start).slice(0,10)}</time>
      {r.host&&<span>{r.host==='local'?t('本地托管','Local hosting'):t('联网托管','Online hosting')}</span>}
     </div></div>
     <Button variant="secondary" className="raidPlay" onClick={()=>enter(r)}><Play size={15}/>{t('在 3D 地图中回放','Replay in 3D')}</Button>
     {visible&&<Popover align="end" label={more} className="recordMenu" trigger={<Button variant="ghost" id="raid-more" aria-label={more}><Ellipsis size={18}/></Button>}>
      <AlertDialog trigger={<Button variant="ghost" id="raid-delete"><Trash2 size={15}/>{remove}</Button>}
       title={remove+(en?'?':'？')} description={name(r.map)+' / '+time(r.start)+' '+t('删除后无法恢复。','This cannot be undone.')}
       cancelLabel={t('取消','Cancel')} confirmLabel={t('确认删除','Delete')} onConfirm={()=>book.remove(r)}/>
     </Popover>}
    </div>
    {group.length>1&&<section className="raidTransit"><h2><Waypoints/>{t('转场路线','Transit route')}</h2>
     {group.map((a,i)=><span key={a.id}>{i>0&&<ChevronRight size={14}/>}<Button variant="ghost" aria-pressed={a.id===r.id} onClick={()=>{select(a.id);if(!matches(a)){pick('');setHost('');setResult('')}enter(a)}}>{name(a.map)}</Button></span>)}
    </section>}
    <section className="raidOutcome">
     <h2>{t('战果','Outcome')}<small>{t('由玩家手动记录','Recorded manually')}</small></h2>
     <SegmentedControl className="raidSeg" label={t('战果','Outcome')} options={Object.entries(outcomes)} value={r.result??'unset'}
      onChange={v=>book.edit(r,{result:v==='unset'?undefined:v as Raid['result']})}/>
    </section>
    <section><h2><Clock3/>{t('时间轴','Timeline')}</h2>
     <div className="raidTimes">{[[t('开局时间','Started'),time(r.start).slice(11)],[t('匹配等待','Matchmaking'),duration(r.wait)],[t('准备总耗时','Preparation'),duration(r.prepare)],[t('估算在局时长','Est. raid time'),span([r])]].map(([label,value])=><div key={label}>{label}<strong>{value}</strong></div>)}</div>
     {!r.complete&&<p className="raidWarn">{t('缺少完整结束记录，时长为估算值。','End record incomplete. Duration is approximate.')}</p>}
    </section>
    <div className="raidLists"><section><h2><MapPin/>{t('当局标点','Pins')}<small>{r.pins.length}</small></h2>
     {!r.pins.length&&<p>{blank}</p>}
     {r.pins.map(p=><Button variant="ghost" key={p.id} onClick={()=>enter(r,p.world)}>
      <b style={{color:p.color}}>#{p.id}</b><span>{p.note||t('战术点','Tactical point')}</span><ChevronRight/>
     </Button>)}
    </section><section><h2><NotebookPen/>{t('任务变动','Task activity')}<small>{r.tasks.length}</small></h2>
     {!r.tasks.length&&<p>{blank}</p>}
     {r.tasks.map(id=>{
      const task=taskIndex.get(id)
      return <Button variant="ghost" key={id} disabled={!task} onClick={()=>showTask(id)}>
       <span>{task?taskName(id,task.name):t('历史任务','Archived task')}</span>
       {task&&<small>{task.trader}</small>}
       {r.done.includes(id)&&<Check className="raidDone" aria-label={t('已完成','Completed')}/>}
       {task&&<ChevronRight/>}
      </Button>
     })}
    </section></div>
    <section><h2>{t('战局备注','Raid notes')}<small>{t('自动保存','Autosave')}</small></h2><Notes key={r.id} row={r} book={book} label={t('记录路线、物资或下次计划','Routes, loot or plans for next time')}/></section>
   </div>
  </div>}
  {visible&&current&&<Dialog title={current.name} className="raidTaskDetail" closeLabel={t('关闭','Close')} onClose={()=>showTask('')}>
   <div className="raidChecklist">
    <h3>{current.trader} / {t('任务目标','Objectives')}</h3>
    {current.goals.map(g=>{
     const text=description(g.id,en)??uiText(g.type)
     const hint=goalMapHint(current.maps,g.maps,text,en)
     return <div key={g.id}><span>{text}{g.optional&&t('（可选）',' (Optional)')}</span>
      {hint&&<small>{hint}</small>}{g.fir&&<FirBadge/>}{!!g.count&&<b>×{g.count}</b>}
     </div>
    })}
   </div>
   <Suspense fallback={<p role="status">{t('加载中…','Loading…')}</p>}>
    <WikiGuide expanded taskId={current.id} taskName={current.name} link={current.wikiLink}/>
   </Suspense>
  </Dialog>}
 </main>
}
