import type {Clock} from './raid-clock.ts'
import type {Vec} from './types.ts'
export type Stop={id:number;name:string;x:number;z:number;y:number|null;source:string|null}
export type Leg={from:number;to:number;path:Vec[];seconds:number}
export type Loop={name:string;segments:string[]}
export type BtrData={stops:Stop[];routes:Loop[];legs:Record<string,Leg>;window:[number,number];dwell:number}
export type Sighting={raid:string;stop:number;departure:boolean;atLeft:number}
export type Layer={data:BtrData;route:Loop;clock:Clock|null;sight?:Sighting;selected:number}

export function candidates(data:BtrData,stop:number){
 return data.routes.filter(r=>r.segments.some(k=>data.legs[k].from===stop))
}
export function left(clock:Clock|null,t:number){
 return clock?Math.max(0,clock.paused??clock.end-t)/1000:0
}
export function phase(data:BtrData,clock:Clock|null,t:number){
 if(!clock)return '等待开局'
 const remaining=left(clock,t)
 if(!remaining)return '战局结束'
 if(remaining>data.window[0])return '等待刷新'
 return remaining>=data.window[1]?'预计刷新窗口':'等待目击校准'
}
export function observe(data:BtrData,clock:Clock|null,t:number,stop:number,departure:boolean):Sighting|undefined{
 const atLeft=left(clock,t)
 if(!clock||!atLeft||!candidates(data,stop).length)return
 return {raid:clock.id,stop,departure,atLeft}
}
function onRoad(path:Vec[],progress:number){
 const d=path.at(-1)![2]*progress
 let lo=0,hi=path.length-1
 while(hi>lo+1){
  const mid=(lo+hi)>>1
  if(path[mid][2]<d)lo=mid
  else hi=mid
 }
 const a=path[lo],b=path[hi],k=(d-a[2])/(b[2]-a[2]||1)
 return {x:a[0]+(b[0]-a[0])*k,z:a[1]+(b[1]-a[1])*k}
}
export function estimate({clock,data,route,sight}:Layer,t:number){
 if(!clock||!sight||clock.id!==sight.raid)return
 const remaining=left(clock,t)
 if(!remaining)return
 const {dwell,legs}=data,keys=route.segments,n=keys.length
 let index=keys.findIndex(k=>legs[k].from===sight.stop)
 if(index<0)return
 const lap=keys.reduce((a,k)=>a+dwell+legs[k].seconds,0)
 let elapsed=(Math.max(0,sight.atLeft-remaining)+(sight.departure?dwell:0))%lap
 while(elapsed>=dwell+legs[keys[index]].seconds){
  elapsed-=dwell+legs[keys[index]].seconds
  index=(index+1)%n
 }
 const leg=legs[keys[index]],waiting=elapsed<dwell
 const pos=onRoad(leg.path,Math.max(0,elapsed-dwell)/leg.seconds)
 const eta=new Map<number,number>()
 let offset=dwell+leg.seconds-elapsed
 for(let i=1;i<=n;i++){
  const next=legs[keys[(index+i)%n]]
  if(offset>remaining)break
  eta.set(next.from,Math.ceil(offset))
  offset+=dwell+next.seconds
 }
 return {...pos,waiting,from:leg.from,to:leg.to,departIn:Math.ceil(Math.max(0,dwell-elapsed)),eta}
}
