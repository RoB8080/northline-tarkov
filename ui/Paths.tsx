import {saveDock} from './map-preferences'
import {resetLayout} from './overlay-kit'
import {mapLayoutKey} from './map-layout'
import {nlToast} from './motion'
import {Language} from './Language'
import {MapPackages,type ManagerProps} from './MapPackages'
import {supportLinks,bolt} from './support-links'
import {locale,uiText} from './i18n'
import {VersionPanel,type Updates} from './Updates'
import {OverlaySettings,type Hud} from './WindowHud'
import {useEffect,useState} from 'react'

import {Button} from './components/ui/button'
import './paths.css'
import {DeveloperSettings} from './perf/Panel'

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
   <div className="settingsLeft"><div className="directories"><h2>{uiText("游戏目录")}<Language/></h2>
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
   <aside className="settingsRight">
    <div className="mapLayoutReset">
     <h2>{locale()==='en'?'Map layout':'地图布局'}</h2>
     <p>{locale()==='en'?'Drag the toolbar grip to dock left or right. Press H to hide or restore controls.':'拖动手柄可在左右两侧停靠。按 H 隐藏或恢复控件。'}</p>
     <Button id="reset-map-layout" onClick={()=>{resetLayout(mapLayoutKey);saveDock(false);nlToast(locale()==='en'?'Layout restored':'已恢复默认布局','success')}}>{locale()==='en'?'Restore default layout':'恢复默认布局'}</Button>
    </div><OverlaySettings hud={hud}/>
    {supportLinks.length>0&&<div className="supportPanel">
     <h2>{locale()==='en'?'Support Northline':'支持 Northline'}</h2>
     <div>{supportLinks.map(({id,href,en,zh})=><a key={id} href={href} target="_blank" rel="noopener noreferrer" onClick={e=>{if(updates.openCredit){e.preventDefault();void updates.openCredit(id)}}}>
      {id==='afdian'&&<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d={bolt}/></svg>}{locale()==='en'?en:zh}</a>)}</div>
     <p>{locale()==='en'?'Northline stays free and open source. All features are free. Optional one-time donations help cover development and domain costs.':'Northline 永久免费开源，所有功能免费使用。赞助完全自愿，无自动续费，仅用于补贴开发与域名开销。'}</p>
    </div>}
   </aside>
   <DeveloperSettings en={locale()==='en'} invoke={invoke}/>
  </div></main>
}
