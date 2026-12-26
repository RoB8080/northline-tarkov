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

function roadway(world:World){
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
 for(let i=0;i<cost.length;i++)if(cost[i])cost[i]=7-distance[i]
 if(world.key==='woods'&&world.author==='Northline'){
  // Gaps in mapped roads: allow costly overland connectors, never cross a lake.
  const passable=new Grid(box(world.bounds),1,1,0,0)
  for(const f of world.features)if(f.kind==='land')passable.fill(f.rings,1)
  for(const f of world.features)if(['water','danger','danger_small','extent'].includes(f.kind))passable.fill(f.rings,0)
  for(let k=0;k<cost.length;k++)if(!cost[k]&&passable.cost[k])cost[k]=95
 }
 const dirs=[1,-1,w,-w,w+1,w-1,-w+1,-w-1]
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
    const d=g+(j<4?1:Math.SQRT2)*cost[n]
    if(d>=best[n])continue
    best[n]=d;prev[n]=k;heap.push(n,d,d)
   }
  }
  if(!Number.isFinite(best[b]))throw Error('Disconnected BTR roads '+world.key+' '+grid.pos(a)+' to '+grid.pos(b))
  const path=[b]
  while(path.at(-1)!==a)path.push(prev[path.at(-1)!])
  path.reverse()
  return path.filter((_,i)=>i%4===0||i===path.length-1).map(i=>grid.pos(i).slice(0,2))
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
 return {grid,connect,widen}
}
export function compileBtr(world:World,raw:Station[]=[]):BtrData|undefined{
 const config=profiles[world.key]
 if(!config)return
 const {grid,connect,widen}=roadway(world)
 const stops=config.names.map((name,i)=>{
  const id=i+1
  const source=raw.find(p=>p.name.endsWith('/p'+id+'/Name'))
  const estimate=config.approx?.[i]
  if(!source&&!estimate)throw Error('Missing BTR stop '+world.key+' '+id)
  const [x,z]=source?[source.x,source.z]:estimate!
  const k=grid.nearest([x,z],source?16:80)
  const [rx,rz]=grid.pos(k)
  return {id,name,x:source?.x??rx,z:source?.z??rz,y:source?.y??null,source:source?.name??null}
 })
 const nodes=stops.map(s=>grid.nearest([s.x,s.z],16))
 widen(3)
 const legs:Record<string,Leg>={}
 const road=roadCache((from,to)=>{
  const path=connect(nodes[from-1],nodes[to-1])
  path[0]=[stops[from-1].x,stops[from-1].z]
  path[path.length-1]=[stops[to-1].x,stops[to-1].z]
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
