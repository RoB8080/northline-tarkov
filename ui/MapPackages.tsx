import {Button} from './components/ui/button'
import {useEffect,useRef,useState} from 'react'
import {SettingActionRow} from './settings/primitives'
import {Download,FolderOpen,RefreshCw,X,Pause,Play,Archive,FolderInput,FileArchive,ExternalLink,LoaderCircle} from 'lucide-react'
import {locale} from './i18n'
import {regionName} from './Region'
import type {MapEntry} from './types'
import {mapSummary,removable,type MapRow as Row,ensurePack,packMessage,telemetry,phase,fraction,mb,type MapCore,type Transfer} from './packs'
import './packages.css'

type List={pool?:boolean;configured:boolean;embedded:boolean;rows:Row[];external?:"custom"|"adjacent";checkedAt:number;cleanupBytes:number;recovery:boolean}
export type ManagerProps={core?:MapCore;entries:MapEntry[];updated:(key:string)=>void}
type Action={key:string;cmd:string;size:number;name:string}
const active=(t?:Transfer)=>!!t&&!['paused','ready','error'].includes(t.state??'')
export function MapPackages({core,entries,updated,visible,onAvailable}:ManagerProps&{visible:boolean;onAvailable:(value:boolean)=>void}){
 const en=locale()==='en',tr=(z:string,e:string)=>en?e:z
 const [info,set]=useState<List>()
 const [failure,fail]=useState('')
 const [busy,mark]=useState('')
 const [confirm,ask]=useState<Action>()
 const [picker,pick]=useState(false)
 const [jobs,draw]=useState<Record<string,Transfer>>({})
 const model=useRef<Record<string,Transfer>>({})
 const controls=useRef(new Map<string,AbortController>())
 const resume=useRef(new Set<string>())
 const [batch,group]=useState<string[]>([])
 const [input,report]=useState<Transfer>()
 const seq=useRef(0)
 const title=tr('地图包管理','Map packages')
 async function refresh(){
  const n=++seq.current
  try{const data=await core?.invoke<List>('pack_list');if(n===seq.current)set(data)}catch{fail('disk')}
 }
 useEffect(()=>{if(core?.Channel)void refresh();return ()=>{resume.current.clear();for(const c of controls.current.values())c.abort()}},[core])
 const [dataUpdate,setDataUpdate]=useState(false)
 const available=(!!info?.pool&&dataUpdate)||!!info?.rows.some(row=>row.update&&!row.local&&jobs[row.key]?.state!=='ready')
 useEffect(()=>onAvailable(available),[available,onAvailable])
 useEffect(()=>{if(!visible){ask(undefined);pick(false)}},[visible])
 if(!core?.Channel)return visible?<p>{tr('请在桌面版管理地图包。','Use the desktop app to manage map packages.')}</p>:null
 // IPC completion may precede the next inventory refresh by several downloads.
 const rows=(info?.rows??[]).map(r=>jobs[r.key]?.state==='ready'?{...r,ready:true,size:r.bytes,partial:0,update:false}:r)
 const {ready,used,missing}=mapSummary(rows)
 const summary=(info?.embedded||info?.external?tr('可用 ','Available '):tr('已下载 ','Downloaded '))+ready+' / '+rows.length+'　'+mb(used)
 const source=info?.external==='custom'?tr('自定义地图目录（只读）','Custom maps folder (read-only)'):info?.external?tr('程序旁 maps 目录（只读）','Local maps folder (read-only)'):info?.embedded?tr('内置地图可更新，删除缓存后恢复内置版本','Deleting cached updates restores built-in maps'):tr('本机缓存','Local cache')
 const running=Object.values(jobs).some(active)
 const paused=rows.filter(r=>jobs[r.key]?.state==='paused')
 const done=batch.reduce((a,k)=>a+(jobs[k]?.bytes||0),0),total=batch.reduce((a,k)=>a+(jobs[k]?.total||0),0)
 function change(k:string,p?:Transfer){
  if(p)model.current[k]=p
  else delete model.current[k]
  draw({...model.current})
 }
 function start(r:Row){
  const k=r.key
  if(!core)return
  const pending=controls.current.get(k)
  if(pending){
   if(pending.signal.aborted)resume.current.add(k)
   return
  }
  const ctrl=new AbortController()
  controls.current.set(k,ctrl)
  change(k,{bytes:model.current[k]?.bytes??r.partial??0,total:r.bytes,state:controls.current.size>2?'queued':'connecting'})
  fail('');pick(false);ask(undefined)
  void ensurePack(core,k,true,ctrl.signal,p=>change(k,p)).then(()=>{
   change(k,{state:"ready",bytes:r.bytes,total:r.bytes})
   updated(k)
  }).catch(e=>{
   if(!ctrl.signal.aborted)change(k,{...model.current[k],state:'error',error:String(e)})
  }).finally(()=>{
   controls.current.delete(k)
   if(!controls.current.size)void refresh().then(()=>{
    for(const [key,p] of Object.entries(model.current))if(p.state==='ready')change(key)
   })
   if(resume.current.delete(k))start(r)
  })
 }
 function stop(k:string,mode:string){
  const ctrl=controls.current.get(k)
  if(!ctrl)return
  if(mode==='restart')resume.current.add(k)
  else resume.current.delete(k)
  if(mode==='cancel')group(b=>b.filter(key=>key!==k))
  ctrl.abort(mode)
  change(k,mode==='cancel'?undefined:{...model.current[k],state:'paused'})
 }
 async function command(cmd:string,args:Record<string,unknown>={}){
  if(!core?.Channel||busy)return
  mark(cmd);fail('');ask(undefined);pick(false)
  try{
   if(cmd==='pack_import'){
    const progress=new core.Channel()
    progress.onmessage=p=>report(p)
    args.progress=progress
   }
   await core.invoke(cmd,args)
   if(['pack_delete','pack_clean','pack_import','pack_check'].includes(cmd)){
    model.current={};draw({});group([])
   }
   if(cmd==='pack_import'||cmd==='pack_delete')updated('*')
  }catch(e){if(e!=='cancel')fail(String(e))}
  finally{await refresh();mark('');report(undefined)}
 }
 const blocked=!!busy||running
 const recovery=info?.recovery&&<button title={tr('下载与恢复','Recovery')} onClick={()=>void command('open_credit',{id:'recovery'})}><ExternalLink/>{tr('恢复页','Recovery')}</button>
 return <div className="packManager" hidden={!visible}>
  {info?.pool&&<GameData core={core} en={en} onUpdate={setDataUpdate}/>}
  <div className="packHead"><strong>{title}</strong><span>{info?summary:'…'}</span></div>
  <div className="packMeta"><span>{source}</span>
    <span>{info?.checkedAt?tr('上次检查 ','Checked ')+new Date(info.checkedAt).toLocaleString(en?'en-GB':'zh-CN',{dateStyle:'short',timeStyle:'short'}):tr('尚未检查','Not checked')}</span>
    <button disabled={blocked||!info?.configured} onClick={()=>void command('pack_check')}><RefreshCw className={busy==='pack_check'?'packSpin':''}/>{tr('检查更新','Check for updates')}</button>{recovery}</div>
   <div className="packActions">
   {confirm?<div className="packConfirm"><span>{confirm.name}　{mb(confirm.size)}{tr('？','?')}</span>
    <button onClick={()=>ask(undefined)}>{tr('取消','Cancel')}</button>
    <Button variant="destructive" className="danger" disabled={blocked} onClick={()=>void command(confirm.cmd,{key:confirm.key||null})}>{tr('确认删除','Confirm deletion')}</Button></div>:
    picker?<><button onClick={()=>void command('pack_import',{folder:false})}><FileArchive/>ZIP</button><button onClick={()=>void command('pack_import',{folder:true})}><FolderInput/>{tr('地图目录','Maps folder')}</button><button onClick={()=>pick(false)}>{tr('取消','Cancel')}</button></>:
    busy==='pack_import'?<span>{tr('导入本地包','Importing')}　{input&&telemetry(input,en)}</span>:
    running||paused.length?<><span role="status">{running?tr('下载中','Downloading'):tr('已暂停','Paused')}　{total>0&&telemetry({bytes:done,total},en)}　{total>0&&Math.floor(100*done/total)+'%'}</span>
    {paused.length>0&&<Button variant="default" className="packAll" onClick={()=>paused.forEach(start)}>{tr('全部继续','Resume all')}</Button>}
    {running&&<button onClick={()=>controls.current.forEach((_,k)=>stop(k,'pause'))}>{tr('全部暂停','Pause all')}</button>}
    <button onClick={()=>{for(const k of Object.keys(model.current)){stop(k,'cancel');change(k)}group([]);void refresh()}}>{tr('全部取消','Cancel all')}</button></>:
    <><Button variant="default" className="packAll" disabled={blocked||!info?.configured||!missing.length} onClick={()=>{group(missing.map(r=>r.key));missing.forEach(start)}}><Download/>{missing.some(r=>r.update)?tr('全部更新','Update all'):tr('全部下载','Download all')}</Button>
     {!info?.pool&&!info?.external&&<button disabled={blocked} onClick={()=>pick(true)}><Archive/>{tr('导入本地包','Import')}</button>}
     <button onClick={()=>void command('pack_folder')}><FolderOpen/>{tr('打开目录','Open folder')}</button>
     {!!info?.cleanupBytes&&<button disabled={blocked} onClick={()=>ask({cmd:'pack_clean',name:tr('清理历史与残留','Clear old files and partials'),size:info!.cleanupBytes,key:''})}>{tr('清理历史','Clean up')} {mb(info.cleanupBytes)}</button>}</>}
   </div>
   {(failure||info&&!info.configured&&missing.length>0)&&<div role="status" className="packNote">{packMessage(failure||'offline',en)}</div>}
   <div className="packRows">{rows.map(r=>{
    const k=r.key,name=regionName(entries,k,en)
    const p=r.local?undefined:input?.key===k?input:jobs[k]??(r.partial?{state:'paused',bytes:r.partial,total:r.bytes} as Transfer:undefined)
    const state=p?(p.state||'downloading'):r.local?'local':r.update?'update':r.ready?'cached':r.size?'error':'idle'
    const label=p?phase(p,en):r.local?tr('外部只读','External'):r.update?tr('有更新','Update'):r.builtin?tr('内置','Built-in'):r.ready?tr('已就绪','Ready'):r.size?tr('待修复','Repair'):tr('未下载','Not installed')
    const action=state==='paused'?tr('继续','Resume'):state==='error'?tr('重试','Retry'):r.update?tr('更新','Update'):r.ready?tr('重下','Redownload'):tr('下载','Download')
    const remove=state==='paused'?tr('清除断点','Clear partial'):tr('删除','Delete')
    const hint=p?.error?packMessage(p.error,en):p&&!['ready','queued','connecting'].includes(state)?telemetry(state==='downloading'?p:{...p,speed:0},en):mb(r.size+(r.partial??0))
    return <div key={k} className="packRow" data-state={state}>
     <strong>{name}</strong><span>{state==='connecting'&&<LoaderCircle className="packSpin"/>}{label}
     {state==='paused'?<small>{tr('断点','Resumable')}</small>:state==='downloading'&&p?.resumed?<small>{tr('续传','Resumed')}</small>:null}</span>
     <span className="packSize" title={hint}>{hint}</span>
     {active(p)?<>
     <button disabled={!['downloading','retrying'].includes(state)} aria-label={state==='retrying'?tr('立即重试','Retry now'):tr('暂停','Pause')} onClick={()=>stop(k,state==='retrying'?'restart':'pause')}>{state==='retrying'?<RefreshCw/>:<Pause/>}</button>
     <button disabled={['verifying','installing','importing'].includes(state)} aria-label={tr('取消','Cancel')} onClick={()=>stop(k,'cancel')}><X/></button></>:
     <><Button variant="ghost" title={action} aria-label={action+' '+name} disabled={!!busy||!info?.configured||r.local} onClick={()=>{group(a=>running?[...new Set([...a,k])]:[k]);start(r)}}>{state==='paused'?<Play/>:action}</Button>
     <Button variant="ghost" data-danger="" title={remove} aria-label={remove+' '+name} disabled={blocked||(!removable(r)&&!p?.bytes)||r.local} onClick={()=>ask({key:k,name:remove+' '+name,size:state==='paused'?p!.bytes:(r.stored??r.size)+(r.partial||0),cmd:state==='paused'?'pack_clean':'pack_delete'})}>{remove}</Button></>}
     {p&&state!=='ready'&&<i className="packTrack" style={{transform:'scaleX('+Math.max(state==='error' ? .025 : 0,fraction(p))+')'}}/>}
    </div>
   })}</div>
 </div>
}

function GameData({core,en,onUpdate}:{core:MapCore;en:boolean;onUpdate:(flag:boolean)=>void}){
 type Status={generation:string;update:boolean;ready:boolean}
 const [data,set]=useState<Status>()
 const generation=useRef(0)
 const [busy,mark]=useState(false)
 const [message,show]=useState('')
 useEffect(()=>{
  const id=++generation.current
  void core.invoke<Status>('data_status').then(s=>{if(id===generation.current)set(s)})
   .catch(e=>{if(id===generation.current)show(packMessage(String(e),locale()==='en'))})
  return ()=>{generation.current++}
 },[core])
 useEffect(()=>onUpdate(!!data?.update),[data?.update,onUpdate])
 const install=data?.update||data?.ready===false
 async function run(){
  generation.current++
  mark(true)
  try{
   await core.invoke(install?'data_get':'data_check')
   const next=await core.invoke<Status>('data_status')
   set(next)
   if(install){
    const channel=new BroadcastChannel('northline-store')
    channel.postMessage(next.generation)
    channel.close()
    location.reload()
   }else show(next.update?(en?'Update available':'有新版本'):(en?'Up to date':'已是最新'))
  }catch(e){show(packMessage(String(e),en))}
  finally{mark(false)}
 }
 return <SettingActionRow label={en?'Game data':'游戏数据'}
  description={en?'Tasks, items and spawns':'任务、物品与刷新点'} value={message||null}
  disabled={busy} run={()=>void run()} action={<><RefreshCw className={busy?'packSpin':''}/>{install?(en?'Update and reload':'更新并刷新'):(en?'Check':'检查更新')}</>}/>
}
