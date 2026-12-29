import type {Clock} from './raid-clock.ts'
import type {Vec} from './types.ts'
export type Stop={english?:string;id:number;name:string;x:number;z:number;y:number|null;source:string|null}
export type Leg={spline?:number;from:number;to:number;path:Vec[];seconds:number}
export type Loop={name:string;segments:string[]}
export type BtrData={native?:boolean;reserved?:boolean;stops:Stop[];routes:Loop[];legs:Record<string,Leg>;window:[number,number];dwell:number}
export type Sighting={raid:string;stop:number;departure:boolean;atLeft:number}
export type Layer={data:BtrData;route?:Loop;roads:Leg[];routes:Loop[];clock:Clock|null;sight?:Sighting;selected:number}

export function pairKey(a:number,b:number){return Math.min(a,b)+'|'+Math.max(a,b)}
function reverseLeg({from,to,path,seconds}:Leg):Leg{
 const length=path.at(-1)![2]
 return {from:to,to:from,seconds,path:path.slice().reverse().map(([x,z,d])=>[x,z,Math.round((length-d)*100)/100])}
}

// One cache per road network. Rebase the distance along the reverse traversal.
export function roadCache(solve:(a:number,b:number)=>Leg){
 const cache=new Map<string,Leg>()
 return (from:number,to:number)=>{
  const key=pairKey(from,to)
  let road=cache.get(key)
  if(!road){
   road=solve(from,to)
   cache.set(key,road)
  }
  return road.from===from?road:reverseLeg(road)
 }
}

// Previously published packs can contain independently solved return trips.
export function alignRoads(data:BtrData):BtrData{
 const legs={...data.legs}
 const cached=roadCache((a,b)=>legs[a+'-'+b])
 for(const [id,{from,to}] of Object.entries(legs))legs[id]=cached(from,to)
 return {...data,legs}
}

export function visibleRoads(data:BtrData,routes:Loop[]){
 const roads=new Map<string,Leg>()
 for(const r of routes)for(const k of r.segments){
  const leg=data.legs[k]
  const id=leg.spline===undefined?pairKey(leg.from,leg.to):String(leg.spline)
  if(!roads.has(id))roads.set(id,leg)
 }
 return [...roads.values()]
}

export {roadUnion as uniqueEdges} from './btr-network.ts'

// Use the same candidate for the estimated vehicle, its ETA and the route.
// A manual single selection alone never creates a sighting.
export function patrolPlan(data:BtrData,routes:Loop[],sight?:Sighting){
 if(data.reserved)return {roads:visibleRoads(data,[{name:'',segments:Object.keys(data.legs)}]),route:undefined}
 const route=sight?routes.find(r=>r.segments.some(k=>data.legs[k].from===sight.stop)):
  routes.length===1?routes[0]:undefined
 return {route,roads:visibleRoads(data,route?[route]:routes)}
}

export function toggleRoute(visible:Loop[],route:Loop){
 return visible.includes(route)?visible.filter(r=>r!==route):[...visible,route]
}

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
 const prev=path[Math.max(0,lo-1)],next=path[Math.min(path.length-1,hi+1)]
 const dx=(b[0]-prev[0])*(1-k)+(next[0]-a[0])*k,dz=(b[1]-prev[1])*(1-k)+(next[1]-a[1])*k
 return {x:a[0]+(b[0]-a[0])*k,z:a[1]+(b[1]-a[1])*k,y:a[3]==null?undefined:a[3]+(b[3]-a[3])*k,yaw:Math.atan2(-dx,dz)}
}
export function estimate({clock,data,route,sight}:Layer,t:number){
 if(!route||!clock||!sight||clock.id!==sight.raid)return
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
 return {...pos,stale:sight.atLeft-remaining>lap,arrival:Math.ceil(dwell+leg.seconds-elapsed),waiting,from:leg.from,to:leg.to,departIn:Math.ceil(Math.max(0,dwell-elapsed)),eta}
}

/** Display the measured stops and the gap to each sampled road endpoint.
 * Do not extend the timed legs or change distances used by the estimator. */
export function anchoredRoads(roads:Leg[],stops:Stop[]){
 return roads.map(({from,to,path})=>{
  const points=path.slice()
  for(const [start,id] of [[true,from],[false,to]] as const){
   const stop=stops.find(s=>s.id===id),end=start?points[0]:points.at(-1)
   if(!stop||!end)continue
   const n=Math.ceil(Math.hypot(end[0]-stop.x,end[1]-stop.z))
   const link=Array.from({length:n},(_,i)=>[stop.x+(end[0]-stop.x)*i/n,stop.z+(end[1]-stop.z)*i/n])
   if(start)points.unshift(...link)
   else points.push(...link.reverse())
  }
  return {path:points}
 })
}
