import {MapPackages,type ManagerProps} from './MapPackages'
import {Coating} from './Coating'
import {locale,uiText} from './i18n'
import {VersionPanel,type Updates} from './Updates'
import {OverlaySettings,type Hud} from './WindowHud'
import {useEffect,useState} from 'react'

import {Button} from './components/ui/button'
import './paths.css'

type Info={logs:string[];screens:string;manualLogs:boolean;manualScreens:boolean;logsReady:boolean;screensReady:boolean}
type Invoke=<T>(command:string,args?:object)=>Promise<T>

export function Paths({invoke,reset,hud,updates,...manager}:ManagerProps&{updates:Updates;hud:Hud;invoke?:Invoke;reset:()=>void}){
 const [screens,monitors]=useState<{id:string;width:number;height:number}[]>([])
 const [tray,setTray]=useState<boolean>()
 useEffect(()=>{if(invoke)void invoke<boolean>('close_preference').then(setTray).catch(()=>fail(uiText('读取失败')))},[invoke])
 async function toggleTray(){
  if(!invoke||tray===undefined)return
  wait(true);fail('')
  try{setTray(await invoke<boolean>('close_preference',{enabled:!tray}))}
  catch{fail(locale()==='en'?'Could not save preference':'偏好保存失败')}
  finally{wait(false)}
 }
 const empty={logs:[],screens:'',manualLogs:false,manualScreens:false,logsReady:false,screensReady:false}
 useEffect(()=>{if(invoke){void refresh();void invoke<typeof screens>('displays').then(monitors).catch(e=>fail(String(e))) }},[invoke])
 const [info,set]=useState<Info>(),[busy,wait]=useState(false),[error,fail]=useState('')
 async function refresh(field?:'logs'|'screens',automatic=false){
  if(!invoke)return
  wait(true);fail('')
  try{
   const next=await invoke<Info>(field?'change_path':'path_settings',field?{field,automatic}:undefined)
   if(field&&JSON.stringify(info)!==JSON.stringify(next))reset()
   set(next)
  }catch(e){fail(String(e))}
  finally{wait(false)}
 }
 return <main className="consolePage scroll"><div className="accountGrid settingsPage" id="paths">
   <div className="settingsLeft"><Coating settings/><div className="directories"><h2>{uiText("游戏目录")}</h2>
   {(['logs','screens'] as const).map(field=>{
    const infoNow=info||empty
    const logs=field==='logs',manual=logs?infoNow.manualLogs:infoNow.manualScreens,ready=logs?infoNow.logsReady:infoNow.screensReady
    const value=logs?infoNow.logs.join('\n'):infoNow.screens
    const example=logs?'D:\\Battlestate Games\\EFT\\Logs':'%USERPROFILE%\\Documents\\Escape from Tarkov\\Screenshots'
    return <section key={field}>
     <strong>{uiText(logs?'战局日志':'游戏截图')}</strong>
     {invoke&&<span data-ready={ready}>{uiText(ready?(manual?'手动指定':'自动识别'):'目录不可用')}</span>}
     <output className="pathValue">{value||((locale()==='en'?'Example':'路径示例')+' / '+example)}</output>
     <Button id={'pick-'+field} disabled={busy||!invoke} onClick={()=>void refresh(field)}>{uiText("选择文件夹")}</Button>
     <Button disabled={busy||!invoke} onClick={()=>void refresh(field,true)}>{uiText(manual?'恢复自动识别':'重新检测')}</Button>
    </section>
   })}
   <p role="status">{uiText(error||(busy?'读取中…':''))}</p></div>
   <OverlaySettings hud={hud} windowOnly monitors={screens} closeOption={invoke&&<div>{locale()==='en'?'Minimize to tray on close':'关闭主窗时最小化到托盘'}<Button id="close-tray" aria-label={locale()==='en'?'Minimize to tray on close':'关闭主窗时最小化到托盘'} disabled={busy||tray===undefined} aria-pressed={!!tray} onClick={toggleTray}>{uiText(tray?'已开启':'已关闭')}</Button></div>}/><MapPackages {...manager}/><VersionPanel updates={updates}/></div>
   <OverlaySettings hud={hud}/>
  </div></main>
}
