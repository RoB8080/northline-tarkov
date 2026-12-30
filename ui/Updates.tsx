import {openFeedback} from './feedback'
import {locale,uiText} from './i18n'
import {useEffect,useRef,useState} from 'react'
import {Download,RefreshCw,MessageSquarePlus} from 'lucide-react'
import {Button} from './components/ui/button'

type Progress={bytes?:number;total?:number;verifying?:boolean}
type Core={invoke:<T>(name:string,args?:object)=>Promise<T>;Channel?:new()=>{onmessage:(p:Progress)=>void}}
type Info={version:string;configured:boolean;portable?:boolean}
type Phase='idle'|'checking'|'current'|'available'|'installing'|'finished'|'failed'
declare const __APP_VERSION__:string

export function useUpdates(core?:Core){
 const [info,setInfo]=useState<Info>({version:__APP_VERSION__,configured:false})
 const [phase,setPhase]=useState<Phase>('idle')
 const [latest,setLatest]=useState('')
 const [progress,report]=useState<Progress>({})
 const busy=useRef(false)
 async function check(){
  if(!core||busy.current)return
  busy.current=true
  setPhase('checking')
  try{
   const next=await core.invoke<string|null>('check_update')
   setLatest(next||'')
   setPhase(next?'available':'current')
  }catch{setPhase('failed')}
  finally{busy.current=false}
 }
 useEffect(()=>{
  if(!core)return
  let mounted=true
  void core.invoke<Info>('update_info').then(v=>{
   if(!mounted||!v?.version)return
   setInfo(v)
   if(v.configured)void check()
  }).catch(()=>{})
  return ()=>{mounted=false}
 },[core])
 async function install(){
  if(!core?.Channel||busy.current||!latest||!info.configured)return
  busy.current=true
  setPhase('installing');report({})
  try{
   const progress=new core.Channel()
   progress.onmessage=report
   await core.invoke('install_update',{version:latest,progress})
   setPhase('finished')
  }catch{setPhase('failed')}
  finally{busy.current=false}
 }
 const [linkError,setLinkError]=useState('')
 async function openCredit(id:'data'|'license'|'afdian'|'coffee'|'kofi'){
  setLinkError('')
  try{await core?.invoke('open_credit',{id})}
  catch{setLinkError('无法打开默认浏览器')}
 }
 return {info,phase,latest,progress,check,install,linkError,openCredit:core?openCredit:undefined}
}

export type Updates=ReturnType<typeof useUpdates>
export function VersionPanel({updates:u}:{updates:Updates}){
 const {info,phase,progress,latest}=u
 const downloading=phase==='installing',ready=phase==='available'
 const percent=progress.total?Math.min(100,Math.floor((progress.bytes||0)*100/progress.total)):undefined
 const status=!info.configured?'尚未配置发布源':phase==='checking'?'检查中…':phase==='current'?'已是最新版本':
  phase==='failed'?'更新未完成，请重试':phase==='finished'?(info.portable?(locale()==='en'?'Restarting':'正在重启'):'已启动安装程序'):downloading?
   (progress.verifying?'校验安装包…':percent===undefined?((progress.bytes||0)/1048576).toFixed(1)+' MiB':percent+'%'):''
 return <div className="versionPanel">
  <div><h2>{uiText("应用版本与更新")}</h2><div className="versionLine" role="status">
    <b>{info.portable?(locale()==='en'?'Portable ':'便携版 '):''}v{info.version}{(ready||downloading)&&' → v'+latest}</b>{uiText(status)}</div></div>
  <div className="versionActions"><Button id="check-update" disabled={!info.configured||downloading||phase==='checking'||phase==='finished'}
    onClick={ready?u.install:u.check}>{ready||downloading?<Download/>:<RefreshCw/>}{uiText(ready?'立即更新':downloading?'更新中':'检查更新')}</Button><button className="settingsFeedback" onClick={()=>openFeedback()}><MessageSquarePlus/>{locale()==='en'?'Send feedback':'问题反馈'}</button></div>
  <div className="credits">
   <span>{uiText("数据与底图致谢")}</span>
   <a href="https://tarkov.dev" target="_blank" rel="noopener noreferrer"
    onClick={e=>{if(u.openCredit){e.preventDefault();void u.openCredit('data')}}}>tarkov.dev ↗</a>
   <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/" target="_blank" rel="noopener noreferrer"
    onClick={e=>{if(u.openCredit){e.preventDefault();void u.openCredit('license')}}}>Northline (CC BY-NC-SA 4.0)</a>
   {u.linkError&&<span role="alert">{u.linkError}</span>}
  </div>
  {downloading&&<progress aria-label={uiText("更新下载进度")} max={100} value={percent}/>}
 </div>
}
