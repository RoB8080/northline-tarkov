import {desktopEvidence} from './storage'
import {browserFeed,screenAccess,type Folder} from './browser-feed'
import {nativeShell,webEdition} from './native'
import {desktopFeed,screenshotInterval} from '../desktop-feed'
import type {Game} from '../profile'
import type {Log} from '../types'
import type {ClockRow} from '../raid-clock'
export {packs} from './packs'
export {storage,exportProgress,importProgress} from './storage'
export {external} from './external'

export const shell=nativeShell()
export {capabilities} from './native'
type Observation={mapId?:string;scene:string;position?:number[]|null;phase:string;session:string;capturedAt?:number;raid?:string}
type Sync={
 progress:(game:Game,force:boolean)=>Promise<Log>
 observe:(enabled:true,session?:string)=>Promise<Observation>
 watchClock:(deliver:(rows:ClockRow[])=>void,failed:()=>void)=>{stop:()=>void;check:()=>void}
 subscribe:(fn:()=>void,source:Folder)=>()=>void
}
export type PathsInfo={logs:string[];screens:string;manualLogs:boolean;manualScreens:boolean;logsReady:boolean;screensReady:boolean}
const nativeFeed={
 progress:async(mode:Game,force:boolean)=>desktopEvidence(mode,await shell!.core.invoke<Log>('mission_progress',{mode,force}),force),
 async observe(enabled:true){
  const r=await shell!.core.invoke<Observation>('observe',{enabled})
  if(!r.session||!r.scene)return r
  return {...r,raid:r.scene.toLowerCase().replace(/(?:_preset)?\.bundle$/,'')+'@'+Date.parse(r.session.replace(' ','T'))}
 },
 watchClock:(deliver:(rows:ClockRow[])=>void,failed:()=>void)=>desktopFeed(shell!.core,deliver,failed),
 subscribe(fn:()=>void,source:Folder){
  const timer=setInterval(fn,source==='screens'?screenshotInterval:15000)
  return ()=>clearInterval(timer)
 },
 paths:(field?:Folder,automatic=false)=>shell!.core.invoke<PathsInfo>(field?'change_path':'path_settings',field?{field,automatic}:undefined)
}
export const gameSync:Sync=webEdition?browserFeed:nativeFeed
export const directories=webEdition?{kind:'browser' as const,...browserFeed}:{kind:'native' as const,...nativeFeed}

// Checking access must never request browser permissions or start a screenshot reader.
export type ScreenAccess=ReturnType<typeof screenAccess>
export function watchScreenAccess(set:(access:ScreenAccess)=>void){
 if(webEdition){
  const check=()=>set(screenAccess(browserFeed.status('screens').status))
  check()
  return browserFeed.subscribe(check)
 }
 let stopped=false,busy=false
 async function check(){
  if(busy)return
  busy=true
  try{
   const info=await nativeFeed.paths()
   if(!stopped)set(info.screensReady?'watching':'unavailable')
  }catch{if(!stopped)set('unavailable')}
  finally{busy=false}
 }
 void check()
 const timer=setInterval(check,15000)
 window.addEventListener('focus',check)
 return ()=>{stopped=true;clearInterval(timer);window.removeEventListener('focus',check)}
}
