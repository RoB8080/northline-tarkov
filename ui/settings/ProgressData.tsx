import {useRef,useState} from 'react'
import {Checkbox} from '../components/ui/checkbox'
import {Button} from '../components/ui/button'
import {Dialog} from '../components/ui/dialog'
import {Textarea} from '../components/ui/field'
import {SettingRow} from './primitives'
import {capabilities,gameSync,exportProgress,importProgress} from '../platform'
import {saveSnapshot,snapshot} from '../platform/storage'
import {combine,differences,type Snapshot} from '../portable-progress'
import {modeName,modes} from '../profile'
import {languageNames} from '../locale'
import './progress-data.css'

async function capture(){
 const logs=capabilities.desktop?Object.fromEntries(await Promise.all(modes.map(async m=>[m,await gameSync.progress(m,false)]))):{}
 return {logs,value:snapshot(undefined,logs)}
}
type Preview={before:Snapshot;incoming:Snapshot}
export function ProgressData({en,onImported}:{en:boolean;onImported?:()=>void}){
 const ref=useRef<HTMLInputElement>(null)
 const area=useRef<HTMLTextAreaElement>(null)
 const [dialog,open]=useState<'export'|'import'>()
 const [busy,setBusy]=useState(false)
 const [code,setCode]=useState('')
 const [preview,show]=useState<Preview>()
 const [applySettings,setApplySettings]=useState(false)
 const [replace,setReplace]=useState(false)
 const [message,tell]=useState('')
 const text=(zh:string,english:string)=>en?english:zh
 const writing=dialog==='import'
 const next=preview&&combine(preview.before,preview.incoming,replace,applySettings)
 function edit(value:string){setApplySettings(false);setCode(value);show(undefined);tell('')}
 async function run(fn:()=>Promise<void>){
  setBusy(true);tell('')
  try{await fn()}catch{tell(text('操作失败，请检查文件和本地存储空间。','Check the file and available storage.'))}
  finally{setBusy(false)}
 }
 function start(action:'export'|'import'){
  edit('');setReplace(false);open(action)
  if(action==='export')void run(async()=>{
   const {encodeProgress}=await import('../progress-code')
   setCode(await encodeProgress((await capture()).value))
  })
 }
 async function checkCode(){
  const {decodeProgress}=await import('../progress-code')
  let incoming:Snapshot
  try{incoming=await decodeProgress(code)}catch(e){
   tell(e instanceof Error&&e.message==='newer'?text('当前版本过旧，请更新 Northline 后导入。','Update Northline to read this newer code.'):
    text('进度码无效或不完整，请重新复制。','Invalid or incomplete code. Copy it again.'))
   return
  }
  show({incoming,before:(await capture()).value})
 }
 async function apply(){
  if(!preview||!next)return
  const {logs,value}=await capture()
  if(JSON.stringify(value)!==JSON.stringify(preview.before)){
   show({...preview,before:value})
   tell(text('本机进度已变化，请重新核对。','Local progress changed. Review again.'))
   return
  }
  await saveSnapshot(next,logs,undefined,applySettings)
  onImported?.()
  location.reload()
 }
 const title=text('进度同步码','Progress code')
 return <>
  {onImported?<Button variant="secondary" id="code-import" disabled={busy} onClick={()=>start('import')}>{text('导入进度码','Import code')}</Button>:<>
  <SettingRow label={title} value={text('同步三档进度，可选语言、模式和地图偏好。','Transfer three profiles with optional language, mode and map settings.')}>
   <Button id="code-export" disabled={busy} variant="secondary" onClick={()=>start('export')}>{text('导出进度码','Export code')}</Button>
   <Button id="code-import" disabled={busy} variant="secondary" onClick={()=>start('import')}>{text('导入进度码','Import code')}</Button>
  </SettingRow>
  <SettingRow label={text('进度备份','Progress backup')} value={text('包含战局历史、路线与备注，不含目录授权。','Includes raid history, routes and notes. Folder permissions stay local.')}>
   <Button disabled={busy} variant="secondary" id="backup-export" onClick={()=>void run(async()=>exportProgress((await capture()).value))}>{text('导出 JSON','Export JSON')}</Button>
   <Button disabled={busy} variant="secondary" id="backup-import" onClick={()=>ref.current?.click()}>{text('导入 JSON','Import JSON')}</Button>
   <input ref={ref} hidden type="file" accept=".json" onChange={e=>{
    const file=e.target.files?.[0]
    e.target.value=''
    if(file&&confirm(text('覆盖三种模式的进度及备份内的战局历史？','Replace all profiles and any raid history included in the backup?')))
     void run(async()=>{await importProgress(file,(await capture()).logs);location.reload()})
   }}/>
  </SettingRow>
  </>}
  {!dialog&&message&&<p role="alert">{message}</p>}
  {dialog&&<Dialog title={title} className="progressTransfer" closeLabel={text('关闭','Close')} onClose={()=>{if(!busy){open(undefined);edit('')}}}>
   <div className="transferContent">
    <p>{text('仅在自己的设备间传递。导入三档进度不会改动战局历史。','Share only between your devices. Importing all three profiles leaves raid history untouched.')}</p>
    <Textarea ref={area} aria-label={title} id="progress-code" spellCheck={false} autoComplete="off" readOnly={!writing||busy}
     placeholder={text('在此粘贴 NL: 进度码','Paste an NL: code here')} value={code} onChange={e=>edit(e.target.value)}/>
    {preview&&next&&<>
     <div className="transferActions">
      <strong>{text('预计变更','Changes')}</strong>
      <Button id="code-merge" disabled={busy} variant={!replace?'primary':'secondary'} aria-pressed={!replace} onClick={()=>setReplace(false)}>{text('合并','Merge')}</Button>
      <Button id="code-replace" disabled={busy} variant={replace?'primary':'secondary'} aria-pressed={replace} onClick={()=>setReplace(true)}>{text('覆盖','Replace')}</Button>
     </div>
     <p>{replace?text('替换三档进度，码中没有的进度会清空。','Replaces all profiles, clearing entries missing from this code.'):
      text('冲突时保留本机任务状态。合并勾选，等级和数量取较高值。','Keep local choices on conflicts. Combine checks and use higher levels and counts.')}</p>
     <table><thead><tr>{[text('模式','Mode'),text('任务','Tasks'),text('目标','Goals'),text('藏身处','Stations'),text('物资','Counts'),text('档案','Profile')].map(label=><th key={label}>{label}</th>)}</tr></thead>
      <tbody>{differences(preview.before,next).map(row=><tr key={row.mode}><th>{modeName(row.mode,en)}</th>
       <td>{row.tasks}</td><td>{row.goals}</td><td>{row.hideout}</td><td>{row.counts}</td><td>{row.profile}</td></tr>)}</tbody>
     </table>
     {preview.incoming.settings?<label className="transferPrefs">
      <Checkbox disabled={busy} checked={applySettings} onChange={setApplySettings} label={text('一并应用偏好设置','Apply preferences')}/>
      {text('一并应用偏好设置','Apply preferences')}
      <small>{modeName(preview.incoming.settings.game,en)} / <span translate="no" lang={preview.incoming.settings.language}>{languageNames[preview.incoming.settings.language]}</span>
       {preview.incoming.settings.display&&text(' / 外观、图层和布局',' / Display, layers and layout')}</small>
     </label>:<p>{text('此码不含偏好设置，将沿用本机设置。','No preferences in this code. Local settings will stay in place.')}</p>}
     <p>{text('重新同步日志时以本机记录为准。','A new log sync uses local records.')}</p>
    </>}
    {message&&<span role="status">{message}</span>}
    <div className="transferActions">
     {!writing?<><small>{code.length} {text('字符','characters')}</small>
      <Button variant="primary" id="code-copy" disabled={!code||busy} onClick={async()=>{
       try{await navigator.clipboard.writeText(code);tell(text('已复制','Copied'))}
       catch{area.current?.select();tell(text('已选中，请按 Ctrl+C 复制','Selected. Press Ctrl+C to copy.'))}
      }}>{text('复制进度码','Copy code')}</Button></>:<>
      <Button disabled={busy} variant="secondary" id="code-paste" onClick={async()=>{
       try{edit(await navigator.clipboard.readText())}catch{area.current?.focus();tell(text('请在输入框按 Ctrl+V 粘贴','Press Ctrl+V in the text box.'))}
      }}>{text('粘贴','Paste')}</Button>
      {preview?<Button id="code-confirm" variant={replace?'danger':'primary'} disabled={busy} onClick={()=>void run(apply)}>{replace?text('确认覆盖','Confirm replacement'):text('确认合并','Confirm merge')}</Button>:
       <Button id="code-preview" variant="primary" disabled={!code.trim()||busy} onClick={()=>void run(checkCode)}>{text('预览差异','Preview changes')}</Button>}
     </>}
    </div>
   </div>
  </Dialog>}
 </>
}
