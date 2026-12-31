import {PackageCard,transferring as active,type Removal} from './PackageCard'
import {Button} from './components/ui/button'
import {useEffect,useRef,useState} from 'react'
import {SettingActionRow} from './settings/primitives'
import {Download,FolderOpen,RefreshCw,Archive,FolderInput,FileArchive,ExternalLink} from 'lucide-react'
import {locale} from './i18n'
import {regionName} from './Region'
import type {MapEntry} from './types'
import {mapSummary,orderedPacks,type MapRow as Row,ensurePack,packMessage,telemetry,mb,type MapCore,type Transfer} from './packs'
import './packages.css'

type List={pool?:boolean;configured:boolean;embedded:boolean;rows:Row[];external?:"custom"|"adjacent";checkedAt:number;cleanupBytes:number;recovery:boolean}
export type ManagerProps={core?:MapCore;entries:MapEntry[];updated:(key:string)=>void}
export function MapPackages({core,entries,updated,visible,onAvailable}:ManagerProps&{visible:boolean;onAvailable:(value:boolean)=>void}){
 const en=locale()==='en',tr=(z:string,e:string)=>en?e:z
 const [info,set]=useState<List>()
 const [failure,fail]=useState('')
 const [busy,mark]=useState('')
 const [confirm,ask]=useState<Removal>()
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
 const rows=orderedPacks((info?.rows??[]).map(r=>jobs[r.key]?.state==='ready'?{...r,ready:true,size:r.bytes,partial:0,update:false}:r))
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
  if(!core||!info?.configured||r.local)return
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
  if((cmd==='pack_clean'||cmd==='pack_delete')&&args.key&&!info?.rows.some(row=>row.key===args.key&&!row.local))return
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
 const recovery=info?.recovery&&<Button variant="secondary" title={tr('下载与恢复','Recovery')} onClick={()=>void command('open_credit',{id:'recovery'})}><ExternalLink/>{tr('恢复页','Recovery')}</Button>
 return <div className="packManager" hidden={!visible}>
  {info?.pool&&<GameData core={core} en={en} onUpdate={setDataUpdate}/>}
  <div className="packHead"><strong>{title}</strong><span>{info?summary:'…'}</span></div>
  <div className="packMeta"><span>{source}</span>
    <span>{info?.checkedAt?tr('上次检查 ','Checked ')+new Date(info.checkedAt).toLocaleString(en?'en-GB':'zh-CN',{dateStyle:'short',timeStyle:'short'}):tr('尚未检查','Not checked')}</span>
  </div>
  <div className="packActions">
   <Button variant="secondary" disabled={blocked||!info?.configured} onClick={()=>void command('pack_check')}><RefreshCw className={busy==='pack_check'?'packSpin':''}/>{tr('检查地图更新','Check map updates')}</Button>{recovery}
   {confirm&&!confirm.key?<div className="packConfirm"><span>{confirm.name}　{mb(confirm.size)}{tr('？','?')}</span>
    <Button variant="secondary" onClick={()=>ask(undefined)}>{tr('取消','Cancel')}</Button>
    <Button variant="destructive" className="danger" disabled={blocked} onClick={()=>void command(confirm.cmd,{key:confirm.key||null})}>{tr('确认删除','Confirm deletion')}</Button></div>:
    picker?<><Button variant="secondary" onClick={()=>void command('pack_import',{folder:false})}><FileArchive/>ZIP</Button><Button variant="secondary" onClick={()=>void command('pack_import',{folder:true})}><FolderInput/>{tr('地图目录','Maps folder')}</Button><Button variant="secondary" onClick={()=>pick(false)}>{tr('取消','Cancel')}</Button></>:
    busy==='pack_import'?<span>{tr('导入本地包','Importing')}　{input&&telemetry(input,en)}</span>:
    running||paused.length?<><span role="status">{running?tr('下载中','Downloading'):tr('已暂停','Paused')}　{total>0&&telemetry({bytes:done,total},en)}　{total>0&&Math.floor(100*done/total)+'%'}</span>
    {paused.length>0&&<Button variant="default" className="packAll" onClick={()=>paused.forEach(start)}>{tr('全部继续','Resume all')}</Button>}
    {running&&<Button variant="secondary" onClick={()=>controls.current.forEach((_,k)=>stop(k,'pause'))}>{tr('全部暂停','Pause all')}</Button>}
    <Button variant="secondary" onClick={()=>{for(const k of Object.keys(model.current)){stop(k,'cancel');change(k)}group([]);void refresh()}}>{tr('全部取消','Cancel all')}</Button></>:
    <>{missing.length>0&&<Button variant="primary" className="packAll" disabled={blocked||!info?.configured} onClick={()=>{group(missing.map(r=>r.key));missing.forEach(start)}}><Download/>{missing.every(r=>r.update)?tr('更新 '+missing.length+' 张地图','Update '+missing.length+' maps'):missing.some(r=>r.update)?tr('下载或更新 '+missing.length+' 张地图','Download or update '+missing.length+' maps'):tr('全部下载','Download all')}</Button>}
     {!info?.pool&&!info?.external&&<Button variant="secondary" disabled={blocked} onClick={()=>pick(true)}><Archive/>{tr('导入本地包','Import')}</Button>}
     <Button variant="secondary" onClick={()=>void command('pack_folder')}><FolderOpen/>{tr('打开目录','Open folder')}</Button>
     {!!info?.cleanupBytes&&<Button variant="secondary" disabled={blocked} onClick={()=>ask({cmd:'pack_clean',name:tr('清理历史与残留','Clear old files and partials'),size:info!.cleanupBytes,key:''})}>{tr('清理历史','Clean up')} {mb(info.cleanupBytes)}</Button>}</>}
   </div>
   {(failure||info&&!info.configured&&missing.length>0)&&<div role="status" className="packNote">{packMessage(failure||'offline',en)}</div>}
   {visible&&<div className="packGrid">{rows.map(r=>{
    const k=r.key,key=r.keys?.find(id=>entries.some(entry=>entry.key===id))??k
    return <PackageCard key={k} row={r} en={en} name={regionName(entries,key,en)}
     transfer={input?.key===k?input:jobs[k]} configured={!!info?.configured} busy={!!busy} blocked={blocked}
     confirm={confirm?.key===k?confirm:undefined} ask={ask} remove={a=>void command(a.cmd,{key:a.key})}
     stop={mode=>stop(k,mode)} download={()=>{group(a=>running?[...new Set([...a,k])]:[k]);start(r)}}/>
   })}</div>}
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
  disabled={busy} run={()=>void run()} action={<><RefreshCw className={busy?'packSpin':''}/>{install?(en?'Refresh task & item data':'刷新任务与物品数据'):(en?'Check task & item data':'检查任务与物品数据')}</>}/>
}
