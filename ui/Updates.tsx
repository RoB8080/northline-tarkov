import {openFeedback} from './feedback'
import {locale,uiText} from './i18n'
import {useEffect,useRef,useState} from 'react'
import {Download,RefreshCw,MessageSquarePlus} from 'lucide-react'
import {SettingActionRow} from './settings/primitives'
import {supportLinks,bolt} from './support-links'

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
 async function openCredit(id:'data'|'wiki'|'afdian'|'coffee'|'kofi'){
  setLinkError('')
  try{await core?.invoke('open_credit',{id})}
  catch{setLinkError('无法打开默认浏览器')}
 }
 return {info,phase,latest,progress,check,install,linkError,openCredit:core?openCredit:undefined}
}

export type Updates=ReturnType<typeof useUpdates>
export function AppUpdate({updates:u}:{updates:Updates}){
 const {info,phase,progress,latest}=u
 const downloading=phase==='installing',ready=phase==='available'
 const percent=progress.total?Math.min(100,Math.floor((progress.bytes||0)*100/progress.total)):undefined
 const status=!info.configured?'尚未配置发布源':phase==='checking'?'检查中…':phase==='current'?'已是最新版本':
  phase==='failed'?'更新未完成，请重试':phase==='finished'?(info.portable?(locale()==='en'?'Restarting':'正在重启'):'已启动安装程序'):downloading?
   (progress.verifying?'校验安装包…':percent===undefined?((progress.bytes||0)/1048576).toFixed(1)+' MiB':percent+'%'):''
 const en=locale()==='en'
 const edition=info.portable===undefined?'':info.portable?(en?'Portable':'便携版'):(en?'Installed':'安装版')
 return <>
  <SettingActionRow label={en?'App update':'应用更新'} badge={<span className="settingBadge">{edition} v{info.version}{(ready||downloading)&&' → v'+latest}</span>}
   value={status?<span role="status">{uiText(status)}</span>:null}
   id="check-update" disabled={!info.configured||downloading||phase==='checking'||phase==='finished'}
   run={ready?u.install:u.check} action={<>{ready||downloading?<Download/>:<RefreshCw/>}{ready?(en?'Update app':'更新应用'):downloading?(en?'Updating app':'正在更新应用'):(en?'Check for app updates':'检查应用更新')}</>}/>
  {downloading&&<progress aria-label={uiText("更新下载进度")} max={100} value={percent}/>}
 </>
}

export function About({updates:u}:{updates:Updates}){
 const en=locale()==='en'
 return <>
  <SettingActionRow label="Northline" badge={<span className="settingBadge">v{u.info.version}</span>}/>
  <SettingActionRow label={en?'Feedback':'问题反馈'} run={()=>openFeedback()} action={<><MessageSquarePlus/>{en?'Send feedback':'提交反馈'}</>}/>
  {supportLinks.length>0&&<SettingActionRow label={en?'Support Northline':'支持 Northline'}
   description={en?'All features are free and open source. Optional one-time donations help cover development and domain costs.':'Northline 永久免费开源。赞助自愿，无自动续费，仅用于补贴开发与域名开销。'}>
   {supportLinks.map(link=><a key={link.id} href={link.href} target="_blank" rel="noopener noreferrer" onClick={e=>{if(u.openCredit){e.preventDefault();void u.openCredit(link.id)}}}>
    {link.id==='afdian'&&<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d={bolt}/></svg>}{en?link.en:link.zh}</a>)}
  </SettingActionRow>}
  <SettingActionRow label={uiText("数据致谢")}>
   <a href="https://tarkov.dev" target="_blank" rel="noopener noreferrer"
    onClick={e=>{if(u.openCredit){e.preventDefault();void u.openCredit('data')}}}>tarkov.dev ↗</a>
   <a href="https://escapefromtarkov.fandom.com/wiki/Escape_from_Tarkov_Wiki" target="_blank" rel="noopener noreferrer"
    onClick={e=>{if(u.openCredit){e.preventDefault();void u.openCredit('wiki')}}}>Escape from Tarkov Wiki ↗</a>
   {u.linkError&&<span role="alert">{u.linkError}</span>}
  </SettingActionRow>
 </>
}
