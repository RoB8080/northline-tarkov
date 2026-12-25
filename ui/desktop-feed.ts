import type {ClockRow} from './raid-clock.ts'

export const screenshotInterval=500
export const locationDefault=(desktop:boolean)=>desktop
export function sameCoordinates(raid:string|undefined,view:string){
 const shared=(id?:string)=>id==='ground-zero'||id==='ground-zero-21'
 const factory=(id?:string)=>id==='factory'||id==='night-factory'
 return raid===view||shared(raid)&&shared(view)||factory(raid)&&factory(view)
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
