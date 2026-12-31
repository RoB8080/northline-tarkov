import {saveDock} from './map-preferences'
import {resetLayout} from './overlay-kit'
import {mapLayoutKey} from './map-layout'
import {nlToast} from './motion'
import {useLocale} from './Language'
import {SettingsShell,SettingActionRow,SettingToggle,SettingSegmented,SettingDirectoryRow} from './settings/primitives'
import type {Section} from './settings/sections'
import {RotateCcw} from 'lucide-react'
import {MapPackages,type ManagerProps} from './MapPackages'
import {locale,uiText,setLocale} from './i18n'
import {AppUpdate,About,type Updates} from './Updates'
import {OverlaySettings,type Hud} from './WindowHud'
import {useEffect,useState} from 'react'

import {DeveloperSettings} from './perf/Panel'

type Info={logs:string[];screens:string;manualLogs:boolean;manualScreens:boolean;logsReady:boolean;screensReady:boolean}
type Invoke=<T>(command:string,args?:object)=>Promise<T>

export function Paths({invoke,reset,hud,updates,...manager}:ManagerProps&{updates:Updates;hud:Hud;invoke?:Invoke;reset:()=>void}){
 const language=useLocale(),en=language==='en'
 const [page,select]=useState<Section>('window')
 const [available,setAvailable]=useState(false)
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
 return <SettingsShell en={en} active={page} select={select} hasUpdates={available||updates.phase==='available'}>
  {page==='window'&&<>
   <SettingSegmented label={en?'Display language':'显示语言'} selected={language} options={[['zh-CN','简体中文'],['en','English']] as const} change={setLocale}/>
   <SettingToggle label={en?'Minimize to tray on close':'关闭主窗时最小化到托盘'} id="close-tray" on={!!tray} disabled={busy||tray===undefined}
    description={en?'Keep Northline running in the system tray when you close its window.':'关闭窗口后，应用会继续在系统托盘运行。'} change={toggleTray}/>
   <SettingActionRow label={en?'Map toolbar layout':'地图工具栏布局'}
    description={en?'Restore the toolbar to its default position. You can drag the grip to dock it on either side.':'恢复工具栏的默认位置。拖动手柄可在左右两侧停靠。'}
    id="reset-map-layout" action={<><RotateCcw/>{en?'Restore default layout':'恢复默认布局'}</>}
    run={()=>{resetLayout(mapLayoutKey);saveDock(false);nlToast(en?'Layout restored':'已恢复默认布局','success')}}/>
  </>}
  {page==='keys'&&<OverlaySettings hud={hud} section="keys"/>}
  {page==='paths'&&(['logs','screens'] as const).map(field=>{
   const current=info||empty,logs=field==='logs'
   const path=logs?current.logs.join('\n'):current.screens
   const example=logs?'D:\\Battlestate Games\\EFT\\Logs':'%USERPROFILE%\\Documents\\Escape from Tarkov\\Screenshots'
   return <SettingDirectoryRow key={field} field={field} label={logs?(en?'Raid logs':'战局日志目录'):(en?'Game screenshots':'游戏截图目录')}
    path={path||((en?'Example':'路径示例')+' / '+example)} manual={logs?current.manualLogs:current.manualScreens}
    ready={info&&(logs?info.logsReady:info.screensReady)} busy={busy||!invoke} change={auto=>void refresh(field,auto)}/>
  })}
  {page==='minimap'&&<OverlaySettings hud={hud} section="minimap" monitors={screens}/>}
  {(error||busy)&&['paths','window','minimap'].includes(page)&&<p role="status">{uiText(error||'读取中…')}</p>}
  {page==='maps'&&<AppUpdate updates={updates}/>}
  {/* Keep transfer channels alive across section changes. */}
  <MapPackages {...manager} visible={page==='maps'} onAvailable={setAvailable}/>
  {page==='about'&&<About updates={updates}/>}
  {page==='developer'&&<DeveloperSettings en={en} invoke={invoke}/>}
 </SettingsShell>
}
