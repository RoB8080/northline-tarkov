import {useState} from 'react'
import {RefreshCw} from 'lucide-react'
import {Button} from './components/ui/button'
import {useLocale} from './Language'
import type {Log} from './types'
import {logLabel,type Sync} from './log-sync'
import {capabilities} from './platform'
import {FolderHint} from './DesktopDownload'
import './log-sync.css'

export function LogSync({log,sync,place}:{log:Log;sync:Sync;place:'profile'|'tasks'|'map'}){
 const en=useLocale()==='en'
 const [busy,setBusy]=useState(false)
 const [scanned,setScanned]=useState(false)
 const full=place==='profile'
 if(!sync)return full?<p>{en?'Open the desktop app to scan game logs.':'请用桌面版读取游戏日志'}</p>:null
 const detail=full||scanned
 return <div className={'logSync '+place+'Sync'}>
  <div role="status">
   <span className="logCount">{busy?(en?'Scanning…':'扫描中…'):logLabel(log,en)}</span>
   {detail&&!!log.errors&&log.status!=='unreadable'&&<small>{en?'Some logs could not be read':'部分日志无法读取'}</small>}
   {detail&&log.roots?.map(path=><code key={path}>{path}</code>)}
   {full&&log.status==='ok'&&<small>{en?'Recorded events only. Manual edits stay.':'仅统计现有日志记录，保留手动设置。'}</small>}
  </div>
  {capabilities.web&&<FolderHint en={en}/>}
  <Button id={full?'profile-sync':place==='map'?'apply':'sync-log'} disabled={busy}
   onClick={async()=>{setBusy(true);try{await sync();setScanned(true)}finally{setBusy(false)}}}>
   <RefreshCw/>{en?'Sync logs':'同步日志'}
  </Button>
 </div>
}
