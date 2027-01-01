import {useEffect,useReducer,useRef,useState} from 'react'
import {Button} from '../components/ui/button'
import {SettingRow} from './primitives'
import {directories, exportProgress,importProgress} from '../platform'
import {storageIssue} from '../platform/storage'
import type {Folder} from '../platform/browser-feed'

declare const __ISSUES__:string
const fields=['logs','screens'] as const
const status={
 volatile:['仅本次同步','Watching this session only'],
 idle:['未选择','Not selected'],restore:['待授权','Permission required'],watching:['只读同步中','Watching read-only'],
 snapshot:['已读取一次','Snapshot loaded'],error:['无法读取，请重新选择','Cannot read. Select again'],reading:['正在读取','Reading']
}
function useFolders(){
 const [,update]=useReducer(n=>n+1,0)
 const [failed,setFailed]=useState(false)
 useEffect(()=>directories.kind==='browser'?directories.subscribe(update):undefined,[])
 function run(promise:Promise<void>){
  setFailed(false)
  void promise.catch(e=>{if(e?.name!=='AbortError')setFailed(true)})
 }
 return {failed,run}
}
function label(field:Folder,en:boolean){
 return field==='logs'?(en?'Raid logs':'战局日志'):(en?'Screenshots':'游戏截图')
}
export function ResumeFolders({en}:{en:boolean}){
 const {run,failed}=useFolders()
 const [,update]=useReducer(n=>n+1,0)
 useEffect(()=>{
  window.addEventListener('northline-storage-error',update)
  return ()=>window.removeEventListener('northline-storage-error',update)
 },[])
 const directory=directories
 if(directory.kind!=='browser')return null
 const field=fields.find(f=>directory.status(f).status==='restore')
 if(storageIssue)return <span role="status">{en?'Storage unavailable':'无法保存，请导出备份'}</span>
 if(!field||!directory.supportsPicker())return null
 return <Button id="resume-folder" variant="secondary" onClick={()=>run(directory.pick(field,true))}>
  {failed?(en?'Retry ':'重试'):(en?'Resume ':'恢复授权 ')}{label(field,en)}
 </Button>
}
function FolderRow({field,en}:{field:Folder;en:boolean}){
 const {run,failed}=useFolders()
 const ref=useRef<HTMLInputElement>(null)
 const directory=directories
 if(directory.kind!=='browser')return null
 const dir=directory.status(field),picker=directory.supportsPicker()
 return <SettingRow label={label(field,en)} value={dir.name}
  badge={<span className="settingBadge" data-ready={dir.status==='watching'||dir.status==='snapshot'}>{failed?status.error[+en]:status[dir.status][+en]}</span>}>
  {dir.status==='restore'&&picker&&<Button variant="primary" onClick={()=>run(directory.pick(field,true))}>{en?'Resume':'恢复授权'}</Button>}
  {dir.status!=='idle'&&<Button variant="ghost" onClick={()=>run(directory.forget(field))}>{en?'Disconnect':'断开'}</Button>}
  <Button id={'pick-'+field} variant="secondary" onClick={()=>picker?run(directory.pick(field)):ref.current?.click()}>{en?'Select folder':'选择文件夹'}</Button>
  <input ref={ref} hidden type="file" multiple {...{webkitdirectory:''}} id={'files-'+field} onChange={e=>{
   const files=Array.from(e.target.files??[])
   if(files.length)run(directory.snapshot(field,files))
   e.target.value=''
  }}/>
 </SettingRow>
}
export function WebDirectories({en}:{en:boolean}){
 const directory=directories
 if(directory.kind!=='browser')return null
 return <>
  {fields.map(field=><FolderRow key={field} field={field} en={en}/>)}
  <p>{directory.supportsPicker()?(en?'While this page is open, Northline checks selected folders every 2.5 seconds. Resume access after reloading.':'页面打开期间每 2.5 秒只读检查一次，刷新后请恢复授权。'):
   (en?'This browser supports snapshots only. Select again to refresh.':'此浏览器仅支持一次性读取，更新时请重新选择目录。')}</p>
  <p>{en?'Only log events and screenshot filenames are processed locally. No files are uploaded.':'只在本机解析日志事件和截图文件名，不上传文件。'}</p>
 </>
}
export function WebData({en}:{en:boolean}){
 const ref=useRef<HTMLInputElement>(null)
 const [failed,fail]=useState(false)
 return <>
  <SettingRow label={en?'Progress backup':'进度备份'} value={en?'All three profiles. Folder permissions stay on this device.':'包含三种模式的角色进度，不含目录授权。'}>
   <Button variant="secondary" id="backup-export" onClick={()=>exportProgress()}>{en?'Export JSON':'导出 JSON'}</Button>
   <Button variant="secondary" id="backup-import" onClick={()=>ref.current?.click()}>{en?'Import JSON':'导入 JSON'}</Button>
   <input ref={ref} hidden type="file" accept=".json" onChange={async e=>{
    const file=e.target.files?.[0]
    e.target.value=''
    if(!file||!confirm(en?'Replace progress for all three profiles?':'覆盖三种模式的现有进度？'))return
    try{await importProgress(file);location.reload()}catch{fail(true)}
   }}/>
  </SettingRow>
  {failed&&<p role="alert">{en?'Cannot restore this backup':'无法恢复该备份'}</p>}
  <SettingRow label={en?'Maps':'地图包'} value={en?'Maps are verified and cached on demand in this browser.':'按需下载和校验地图包，缓存在当前浏览器中。'}/>
  <SettingRow label={en?'Northline for Windows':'Northline 桌面版'}>
   <a href={__ISSUES__.replace(/issues\/$/,'releases/latest')} target="_blank" rel="noopener noreferrer">{en?'Download desktop app':'下载桌面版'} ↗</a>
  </SettingRow>
 </>
}
