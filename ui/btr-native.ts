import {capabilities} from './platform/native.ts'
import type {BtrData,Leg} from './btr.ts'
import type {Vec} from './types.ts'
type Point=[number,number,number]
type Segment={id:number;from:string;to:string;kind:string;lengthM:number;points:Point[]}
type Network={enabled:boolean;stations:{id:string;name:string;xyz:Point}[];segments:Segment[];loops:{lap:{id:number;reverse:boolean}[]}[]}
type Source={schema:number;maps:Record<string,Network>}
const index=(id:string)=>Number(id.slice(1))
export function fromSplines(src:Source,key:string,config:BtrData):BtrData{
 const map=src.maps[key==='streets-of-tarkov'?'streets':key]
 if(src.schema!==1||!map)throw Error('Unknown spline schema')
 const stops=map.stations.map(s=>{
  const id=index(s.id),[x,y,z]=s.xyz
  return {id,x,y,z,name:config.stops.find(a=>a.id===id)?.name??s.name,english:s.name,source:s.id}
 })
 const segments=new Map(map.segments.map(s=>[s.id,s]))
 const legs:Record<string,Leg>={}
 function read(id:number,reverse:boolean){
  const k=id+(reverse?'r':'f')
  if(legs[k])return k
  const s=segments.get(id)
  if(!s)throw Error('Missing BTR segment')
  const points=reverse?s.points.slice().reverse():s.points
  let d=0
  const path:Vec[]=points.map(([x,y,z],i)=>{
   const prev=points[i-1]
   if(prev)d+=Math.hypot(x-prev[0],y-prev[1],z-prev[2])
   return [x,z,d,y]
  })
  legs[k]={spline:id,from:index(reverse?s.to:s.from),to:index(reverse?s.from:s.to),path,seconds:s.lengthM/(key==='woods'?7.5:7)}
  return k
 }
 const routes=map.enabled?map.loops.map((l,i)=>({name:'R'+(i+1),segments:l.lap.map(r=>read(r.id,r.reverse))})):[]
 if(!map.enabled)for(const s of map.segments)if(s.kind==='station')read(s.id,false)
 return {...config,stops,routes,legs,native:true,reserved:!map.enabled}
}
let source:Promise<Source>|undefined
export async function loadSplines(key:string,config:BtrData){
 if(capabilities.web)return config
 source??=fetch('./btr-local/btr-routes.json').then(res=>res.json())
 return fromSplines(await source,key,config)
}
