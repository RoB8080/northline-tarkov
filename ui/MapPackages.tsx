import {useEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {Check,Download,FolderOpen,RefreshCw,Trash2,X,HardDrive} from 'lucide-react'
import {locale} from './i18n'
import {regionName} from './Region'
import type {MapEntry} from './types'
import {ensurePack,packMessage,transferLabel,mb,type MapCore,type Transfer} from './packs'
import './packages.css'

type Row={key:string;ready:boolean;size:number;bytes:number;local:boolean}
type List={configured:boolean;embedded:boolean;rows:Row[]}
export type ManagerProps={core?:MapCore;entries:MapEntry[];updated:(key:string)=>void}

export function MapPackages({core,entries,updated}:ManagerProps){
 const en=locale()==='en'
 const dialog=useRef<HTMLDialogElement>(null)
 const [info,set]=useState<List>()
 const [failure,fail]=useState('')
 const [busy,mark]=useState('')
 const [progress,report]=useState<Transfer>()
 const [confirm,ask]=useState('')
 const job=useRef<AbortController|null>(null)
 const title=en?'Map packages':'地图数据包'
 async function refresh(){
  try{set(await core?.invoke<List>('pack_list'))}catch{fail('disk')}
 }
 useEffect(()=>{if(core?.Channel)void refresh();return ()=>job.current?.abort()},[core])
 if(!core?.Channel||info?.embedded)return null
 const rows=info?.rows??[]
 const ready=rows.filter(r=>r.ready).length
 const used=rows.reduce((n,r)=>n+r.size,0)
 async function run(key:string,remove=false){
  if(!core||job.current)return
  if(remove&&confirm!==key){ask(key);return}
  const ctrl=job.current=new AbortController()
  ask('');mark(key);report(undefined);fail('')
  try{
   if(remove)await core.invoke('pack_delete',{key})
   else {await ensurePack(core,key,key!=='*',ctrl.signal,report);updated(key)}
  }catch(e){fail(String(e))}
  finally{await refresh();job.current=null;mark('');report(undefined)}
 }
 const summary=ready+' / '+rows.length+(en?' available':' 可用')+'　'+mb(used)
 return <>
  <div className="versionPanel"><div><h2>{title}</h2><div className="versionLine">{info?summary:failure?packMessage(failure,en):'…'}</div></div>
   <button id="manage-maps" onClick={()=>{ask('');if(!job.current)fail('');void refresh();dialog.current?.showModal();dialog.current?.querySelector<HTMLElement>("strong")?.focus()}}><HardDrive/>{en?'Manage':'管理'}</button></div>
  {createPortal(<dialog ref={dialog} className="packDialog" aria-label={title}>
   <div className="packHead"><strong tabIndex={-1}>{title}</strong><span>{summary}</span>
    <button aria-label={en?'Close':'关闭'} onClick={()=>dialog.current?.close()}><X/></button></div>
   <div className="packActions">
    {busy?<><span role="status">{progress?transferLabel(progress)+'　'+Math.floor(progress.bytes/progress.total*100)+'%':en?'Checking…':'校验中…'}</span>
     <button onClick={()=>job.current?.abort()}>{en?'Cancel':'取消'}</button></>:
     <><button className="packAll" disabled={!info?.configured||ready===rows.length} onClick={()=>void run('*')}><Download/>{en?'Download all':'下载全部'}</button>
      <button onClick={()=>void core.invoke('pack_folder').catch(()=>fail('disk'))}><FolderOpen/>{en?'Open cache':'打开缓存'}</button></>}
   </div>
   {progress&&<progress max={progress.total} value={progress.bytes}/>}
   {(failure||info&&!info.configured&&ready<rows.length)&&<div role="status" className="packNote">{packMessage(failure||'offline',en)}</div>}
   <div className="packRows">{rows.map(r=>{
    const name=regionName(entries,r.key,en)
    const label=r.ready?(r.local?(en?'Local':'本地'):(en?'Cached':'已缓存')):r.size?(en?'Incomplete':'待修复'):(en?'Not installed':'未下载')
    const action=r.ready?(en?'Redownload':'重新下载'):(en?'Download':'下载')
    return <div key={r.key} className="packRow">
     <strong>{name}</strong><span data-ready={r.ready}>{label}</span>
     <span className="packSize" title={(en?'Cache ':'缓存 ')+mb(r.size)}>{mb(r.size||r.bytes)}</span>
     <button title={action} aria-label={action+' '+name} disabled={!!busy||!info?.configured||r.ready&&r.local} onClick={()=>void run(r.key)}>{r.ready?<RefreshCw/>:<Download/>}</button>
     <button title={confirm===r.key?(en?'Confirm deletion':'确认删除'):(en?'Delete cache':'删除缓存')} aria-label={(confirm===r.key?(en?'Confirm deletion ':'确认删除'):(en?'Delete ':'删除'))+name} disabled={!!busy||!r.size} onClick={()=>void run(r.key,true)}>{confirm===r.key?<Check/>:<Trash2/>}</button>
    </div>
   })}</div>
  </dialog>,document.body)}
 </>
}
