import {primaryMap} from './map-modes.ts'
import type {ClockRow} from './raid-clock.ts'

export const screenshotInterval=500
// Local override only. Directory access is checked separately and never synced.
const locationKey='northline.screenshot-position.v1'
export function readLocationEnabled(store:Pick<Storage,'getItem'>){
 try{const saved=store.getItem(locationKey);return saved===null||saved==='1'}catch{return false}
}
export function saveLocationEnabled(store:Pick<Storage,'setItem'>,enabled:boolean){
 try{store.setItem(locationKey,enabled?'1':'0');return true}catch{return false}
}

export function locationStatus(enabled:boolean,ready:boolean,clock:{id:string;raidMapId:string}|null,view:string,
 sample?:{raid:string;point:object|null}){
 if(!enabled)return 'off'
 if(!ready)return 'unavailable'
 if(!clock)return 'waiting'
 if(!sameCoordinates(clock.raidMapId,view))return 'mismatch'
 if(sample?.raid!==clock.id)return 'waiting'
 return sample.point===null?'mismatch':'located'
}
export const locationLabels={
 off:['已关闭','Off'],unavailable:['目录不可用','Folder unavailable'],waiting:['等待本局截图','Awaiting screenshot'],
 located:['已定位','Located'],mismatch:['地图不匹配','Map mismatch']
} as const
export const locationHints={
 off:['在「视图」中开启截图定位。','Turn on Screenshot position in View.'],
 unavailable:['请到「设置」的「游戏目录」选择截图目录。','Choose your screenshots folder in Settings under Game directories.'],
 waiting:['在本局截图即可标记位置和朝向。','Take a screenshot in this raid to mark your position and direction.'],
 located:['再次截图即可更新位置和朝向。','Showing your last screenshot position and direction. Take another to update it.'],
 mismatch:['切回本局地图即可查看位置。','Return to the raid map to see your position. It is hidden on this map.']
} as const
export function sameCoordinates(raid:string|undefined,view:string){
 return !!raid&&primaryMap(raid)===primaryMap(view)
}

type Core={
 invoke:<T>(command:string,args?:object)=>Promise<T>
 Channel?:new()=>{onmessage:(data:ClockRow[])=>void}
}

// Rust sends changes immediately and repeats the clock rows every ~3.2s while idle.
// A new generation invalidates old callbacks and any in-flight startup snapshot.
export function desktopFeed(core:Core,deliver:(rows:ClockRow[])=>void,failed:()=>void,now=()=>performance.now()){
 let stopped=false,generation=0,next=0
 function check(){
  if(stopped||now()<next)return
  const id=++generation
  let pushed=false
  next=now()+(core.Channel?6500:1500)
  const current=()=>!stopped&&id===generation
  const retry=()=>{
   if(!current()||pushed)return
   next=now()+1500
   failed()
  }
  void core.invoke<ClockRow[]>('raid_clock').then(rows=>{
   if(current()&&!pushed)deliver(rows)
  }).catch(retry)
  if(core.Channel){
   const channel=new core.Channel()
   channel.onmessage=rows=>{
    if(!current())return
    pushed=true
    next=now()+6500
    deliver(rows)
   }
   void core.invoke('subscribe_clock',{channel}).catch(()=>{
    if(current())next=now()+1500
   })
  }
 }
 check()
 return {check,stop(){stopped=true}}
}
