import {Grid,Heap} from '../ui/grid.ts'
import {box} from '../ui/model.ts'
import type {World,Vec} from '../ui/types.ts'
import {roadCache,type BtrData,type Leg} from '../ui/btr.ts'

export type Station={name:string;x:number;y:number;z:number}
type Profile={names:string[];routes:number[][];window:[number,number];dwell:number;speed:number;approx?:Vec[]}
// Stop numbers follow maps_zh PlayerTaxi p1..p8. Lighthouse numbers are our own.
// Stop order and dwell windows: https://tarkovquestie.com/tarkov-tools/btr-tracker/{map}
// XZ estimates are snapped to paved roads below. Speeds are model parameters in m/s.
export const profiles:Record<string,Profile>={
 woods:{names:['Scav地堡','沉陷的村庄','路口','锯木厂','USEC检查站','Emercom营地','旧锯木厂','列车停放处'],
  routes:[[5,4,1,2,7,8],[5,4,3,7,8,6],[5,4,1,2,8,7,3,6],[7,8,2,1,5,4,3]],
  window:[1920,1740],dwell:120,speed:7.5},
 'streets-of-tarkov':{names:['Rodina影院','电车','市中心','倒塌的吊车','废弃Scav检查站','Pinewood酒店'],
  routes:[[1,2,6,5,4,3],[6,2,1,3,4,5],[4,3,1,2,6,5],[5,6,2,1,4]],
  window:[2100,1800],dwell:120,speed:7},
 lighthouse:{names:['北部检查站','水处理厂 1 号楼停车场','水处理厂 2 号楼停车场','村庄十字路口','建筑工地','联合国检查站','灯塔岔路','南部公路'],
  routes:[[1,2,5,6,7,8,4,3],[1,3,4,5,6,7,8,2],[3,1,2,5,6,7,8,4],[3,4,5,6,7,8,2,1]],
  window:[2370,2340],dwell:70,speed:8,
  approx:[[105,-932],[74,-608],[-157,-746],[-87,-251],[1,-185],[11,118],[-4,300],[-257,430]]}
}

function roadway(world:World,wet:Vec[][][],stops:Station[]){
 const grid=new Grid(box(world.bounds),1,1,0,0)
 const {cost,w}=grid
 for(const f of world.features){
  if(['surface_asphalt','surface_gravel','surface_dirt','surface_paving'].includes(f.kind))grid.fill(f.rings,1)
  if(f.kind.startsWith('road_'))grid.stroke(f.rings,1)
  if(f.kind==='tarmac'&&/^roads?$/i.test(f.group))grid.fill(f.rings,1)
 }
 // Give street interiors a lower cost than kerbs. Expand thin SVG centrelines
 // just enough to join broken strokes, never use the pedestrian routing graph.
 const distance=cost.slice()
 for(let pass=1;pass<=5;pass++){
  for(let i=w;i<cost.length-w;i++)if(distance[i]===pass&&distance[i-1]>=pass&&distance[i+1]>=pass&&distance[i-w]>=pass&&distance[i+w]>=pass)distance[i]++
 }
 for(let i=0;i<cost.length;i++)if(cost[i])cost[i]=Math.min(20,(7-distance[i])**2)
 const blocked=new Grid(box(world.bounds),1,1,0,0)
 for(const polygon of wet)blocked.fill(polygon,1)
 function seal(){for(let i=0;i<cost.length;i++)if(blocked.cost[i])cost[i]=0}
 seal()
 // Prefer the medial ridge. Once a spine is established, attract subsequent
 // legs to its exact nodes instead of independently rounding parallel paths.
 const spine=new Uint8Array(cost.length)
 const dirs=[1,-1,w,-w,w+1,w-1,-w+1,-w-1]
 // Keep the connected public road network; isolated paving islands cannot
 // serve as access nodes. Thin it symmetrically without severing junctions.
 if(!profiles[world.key].approx){
  // Close sub-cell cracks at polygon joins before constructing the medial graph.
  widen(1)
  seal()
  const component=new Int32Array(cost.length)
  let biggest=0,size=0
  for(let seed=0;seed<cost.length;seed++)if(cost[seed]&&!component[seed]){
   const q=[seed];component[seed]=seed+1
   for(let head=0;head<q.length;head++)for(const step of dirs){
    const i=q[head]+step
    if(cost[i]&&!component[i]){component[i]=seed+1;q.push(i)}
   }
   if(q.length>size){biggest=seed+1;size=q.length}
  }
  const cells:number[]=[]
  for(let i=0;i<cost.length;i++){
   if(component[i]!==biggest)cost[i]=0
   else cells.push(i)
  }
  const terminals=new Set(stops.filter(s=>s.name.includes('/p')).map(s=>grid.nearest([s.x,s.z],80)))
  const around=[-w,1-w,1,w+1,w,w-1,-1,-w-1]
  // Zhang-Suen two-pass thinning, retaining line endpoints and branch points.
  let removed=true
  while(removed){
   removed=false
   for(const reverse of [false,true]){
    const erase:number[]=[]
    for(const k of cells)if(cost[k]&&!terminals.has(k)){
     let n=0,rises=0,prev=cost[k-w-1]
     for(const offset of around){
      const next=cost[k+offset]
      if(next){n++;if(!prev)rises++}
      prev=next
     }
     if(n<2||n>6||rises!==1)continue
     const a=cost[k-w],b=cost[k+1],c=cost[k+w],d=cost[k-1]
     if(reverse?(a&&d&&(b||c)):(b&&c&&(a||d)))continue
     erase.push(k)
    }
    for(const k of erase)cost[k]=0
    if(erase.length)removed=true
   }
  }
 }
 const prev=new Int32Array(cost.length),best=new Float64Array(cost.length)
 function connect(a:number,b:number){
  const heap=new Heap()
  best.fill(Infinity);best[a]=0;heap.push(a,0,0)
  while(heap.a.length){
   const {k,g}=heap.pop()
   if(best[k]!==g)continue
   if(k===b)break
   for(let j=0;j<8;j++){
    const n=k+dirs[j]
    if(!cost[n]||Math.abs(k%w-n%w)>1)continue
    const weight=(i:number)=>spine[i]?cost[i]*.53:cost[i]
    const d=g+(j<4?1:Math.SQRT2)*(weight(n)+weight(k))*.5
    if(d>=best[n])continue
    best[n]=d;prev[n]=k;heap.push(n,d,d)
   }
  }
  if(!Number.isFinite(best[b]))throw Error('Disconnected BTR roads '+world.key+' '+grid.pos(a)+' to '+grid.pos(b))
  const path=[b]
  while(path.at(-1)!==a)path.push(prev[path.at(-1)!])
  path.reverse()
  for(const k of path)spine[k]=1
  return path.map(i=>grid.pos(i).slice(0,2))
 }
 function widen(radius:number){
  const original=cost.slice()
  for(let i=0;i<original.length;i++)if(original[i]){
   for(let u=-radius;u<=radius;u++)for(let v=-radius;v<=radius;v++){
    const k=i+u+w*v,r=Math.hypot(u,v)
    if(r<=radius&&!original[k])cost[k]=Math.min(cost[k]||255,Math.round(12+r*20))
   }
  }
 }
 return {grid,connect,widen,seal}
}
export function compileBtr(world:World,raw:Station[]=[],wet:Vec[][][]=world.features.filter(f=>f.kind==="water").map(f=>f.rings)):BtrData|undefined{
 const config=profiles[world.key]
 if(!config)return
 const {grid,connect,widen,seal}=roadway(world,config.approx?[]:wet,raw)
 const stops=config.names.map((name,i)=>{
  const id=i+1
  const source=raw.find(p=>p.name.endsWith('/p'+id+'/Name'))
  const estimate=config.approx?.[i]
  if(!source&&!estimate)throw Error('Missing BTR stop '+world.key+' '+id)
  const [x,z]=source?[source.x,source.z]:estimate!
  const k=grid.nearest([x,z],80)
  const [rx,rz]=grid.pos(k)
  return {id,name,x:source?.x??rx,z:source?.z??rz,y:source?.y??null,source:source?.name??null}
 })
 const nodes=stops.map(s=>grid.nearest([s.x,s.z],80))
 if(config.approx)widen(3)
 seal()
 const legs:Record<string,Leg>={}
 const road=roadCache((from,to)=>{
  const path=connect(nodes[from-1],nodes[to-1])
  // Stop metadata is surveyed separately. Do not append off-road chords.
  let length=0
  for(let k=0;k<path.length;k++){
   if(k)length+=Math.hypot(path[k][0]-path[k-1][0],path[k][1]-path[k-1][1])
   path[k].push(Math.round(length*100)/100)
  }
  return {from,to,path,seconds:Math.ceil(length/config.speed)}
 })
 const routes=config.routes.map((ids,i)=>{
  const segments=ids.map((from,j)=>{
   const to=ids[(j+1)%ids.length],key=from+'-'+to
   legs[key]??=road(from,to)
   return key
  })
  return {name:'R'+(i+1),segments}
 })
 return {stops,routes,legs,dwell:config.dwell,window:config.window}
}
