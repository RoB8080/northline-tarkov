import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {roadCache,alignRoads,pairKey,toggleRoute,visibleRoads,phase,candidates,observe,estimate} from '../ui/btr.ts'
import {Grid} from '../ui/grid.ts'
import {box} from '../ui/model.ts'
const load=key=>JSON.parse(readFileSync('maps/'+key+'.json'))
const woods=load('woods'),data=woods.btr,route=data.routes[0]
const clock={id:'woods@1',end:2100000}
const sight=observe(data,clock,0,5,false)
const layer={clock,data,route,sight}
test('only supported maps offer BTR, all candidate routes close on their starting station',()=>{
 assert.equal(load('customs').btr,undefined)
 for(const [key,n] of [['woods',8],['streets-of-tarkov',6],['lighthouse',8]]){
  const d=load(key).btr
  assert.equal(d.stops.length,n)
  assert.equal(d.routes.length,4)
  for(const stop of d.stops){
   assert.ok(candidates(d,stop.id).length>0)
   assert.equal(!stop.source,key==='lighthouse')
  }
  for(const r of d.routes)for(const [i,k] of r.segments.entries()){
   const leg=d.legs[k],next=d.legs[r.segments[(i+1)%r.segments.length]]
   assert.equal(leg.to,next.from)
   assert.ok(leg.seconds>0)
   assert.deepEqual(leg.path.at(-1).slice(0,2),next.path[0].slice(0,2))
   for(let j=1;j<leg.path.length;j++){
    const [x,z,dist]=leg.path[j],p=leg.path[j-1]
    assert.ok(dist>p[2]&&Math.hypot(x-p[0],z-p[1])<12)
   }
  }
 }
})
test('forest patrol follows standalone roads with bounded gaps at off-road stops',()=>{
 const g=new Grid(box(woods.data.bounds),1,1,0,0)
 for(const f of woods.data.features)if(f.kind.startsWith('road_'))g.stroke(f.rings,1);else if(['surface_asphalt','surface_gravel','surface_dirt','surface_paving'].includes(f.kind))g.fill(f.rings,1)
 let road=0,total=0
 const land=new Grid(box(woods.data.bounds),1,1,0,0)
 for(const f of woods.data.features)if(f.kind==='land')land.fill(f.rings,1)
 for(const f of woods.data.features)if(['water','danger','danger_small'].includes(f.kind))land.fill(f.rings,0)
 for(const leg of Object.values(data.legs)){
  for(const [i,p] of leg.path.entries()){
   const prev=leg.path[i-1]??p
   for(let j=0;j<5;j++){
    const q=prev.map((v,k)=>v+(p[k]-v)*j/5)
    total++
    try{g.nearest(q.slice(0,2),5);road++}catch{assert.ok(land.nearest(q.slice(0,2),1.5)>=0)}
   }
  }
 }
 assert.ok(road/total>.98)
})
test('pre-sighting never invents a vehicle, spawn window follows the clock',()=>{
 assert.equal(phase(data,null,0),'等待开局')
 assert.equal(phase(data,clock,0),'等待刷新')
 assert.equal(phase(data,clock,180000),'预计刷新窗口')
 assert.equal(phase(data,clock,361000),'等待目击校准')
 assert.equal(estimate({...layer,sight:undefined},120000),undefined)
 assert.equal(observe(data,null,0,1,true),undefined)
 assert.equal(observe(data,clock,0,99,true),undefined)
})
test('arrival dwell, departure, constant distance interpolation, ETA and lap wrap',()=>{
 const leg=data.legs['5-4']
 const start=estimate(layer,0)
 assert.equal(start.eta.get(4),120+leg.seconds)
 assert.equal(start.departIn,120)
 assert.equal(estimate(layer,119999).waiting,true)
 const move=estimate(layer,120000)
 assert.equal(move.waiting,false)
 assert.equal(move.eta.get(4),leg.seconds)
 const midway=estimate(layer,120000+500*leg.seconds)
 assert.ok(Math.hypot(midway.x-start.x,midway.z-start.z)>60)
 const next=estimate(layer,120000+1000*leg.seconds)
 assert.equal(next.from,4)
 assert.equal(next.waiting,true)
 const lap=route.segments.reduce((s,k)=>s+data.legs[k].seconds+120,0)
 assert.equal(estimate(layer,lap*1000).from,5)
})
test('alternative route, direct departure, pause, end of raid and session isolation',()=>{
 const choices=candidates(data,6)
 assert.deepEqual(choices.map(r=>r.name),['R2','R3'])
 const s=observe(data,clock,0,6,true)
 const next={...layer,route:choices[0],sight:s}
 assert.equal(estimate(next,0).waiting,false)
 assert.equal(estimate({...next,route},0),undefined)
 assert.deepEqual(estimate({...next,clock:{...clock,paused:clock.end-1000}},90000),estimate(next,1000))
 assert.equal(estimate({...layer,clock:{...clock,id:'new'}},0),undefined)
 assert.equal(estimate(layer,clock.end),undefined)
 assert.equal(estimate({...layer,clock:{...clock,end:1000},sight:{...sight,atLeft:1}},0).eta.size,0)
})

test('one solve per unordered station pair, inverse distance increases from zero',()=>{
 let calls=0
 const road=roadCache((from,to)=>{
  calls++
  return {from,to,path:[[8,0,0],[5,0,3],[5,4,7]],seconds:12}
 })
 const a=road(10,2),b=road(2,10)
 assert.equal(pairKey(10,2),'2|10')
 assert.equal(calls,1)
 assert.equal(road(10,2),a)
 assert.deepEqual(b,{from:2,to:10,path:[[5,4,0],[5,0,4],[8,0,7]],seconds:12})
 assert.deepEqual(a.path,[[8,0,0],[5,0,3],[5,4,7]])
})

test('all loops share one drawable road per pair, including older embedded BTR data',()=>{
 for(const map of ['woods','lighthouse','streets-of-tarkov']){
  const d=alignRoads(load(map).btr)
  const visible=visibleRoads(d,d.routes)
  assert.equal(visible.length,new Set(Object.values(d.legs).map(l=>pairKey(l.from,l.to))).size)
  for(const a of Object.values(d.legs)){
   const b=d.legs[a.to+'-'+a.from]
   if(!b)continue
   assert.equal(a.seconds,b.seconds)
   assert.deepEqual(a.path.map(p=>p.slice(0,2)),b.path.map(p=>p.slice(0,2)).reverse())
  }
 }
})

test('exclusion and restoration are independent of sightings and station filters',()=>{
 const all=data.routes
 const rest=toggleRoute(all,route)
 assert.equal(rest.length,3)
 assert.equal(all.length,4)
 assert.deepEqual(new Set(toggleRoute(rest,route)),new Set(all))
 assert.deepEqual(candidates(data,6).map(r=>r.name),['R2','R3'])
 assert.deepEqual(visibleRoads(data,[]),[])
 assert.equal(estimate({...layer,route:undefined},10),undefined)
})

import {uniqueEdges} from '../ui/btr.ts'
test('shared edges across different legs draw once in either direction',()=>{
 const a=[0,0,0],b=[1,1,2],c=[2,1,3],d=[1,2,3]
 assert.deepEqual(uniqueEdges([{path:[a,b,c]},{path:[d,b,[0,0,4]]}]),[[a,b],[b,c],[d,b]])
})
test('forest patrol stays off water, including segments between nodes',()=>{
 const wet=new Grid(box(woods.data.bounds),2,1,0,0)
 for(const f of woods.data.features)if(f.kind==='water')wet.fill(f.rings,1)
 assert.ok(wet.cost.some(Boolean))
 for(const [a,b] of uniqueEdges(Object.values(data.legs))){
  for(let j=0;j<=4;j++)assert.equal(wet.cost[wet.at(a[0]+(b[0]-a[0])*j/4,a[1]+(b[1]-a[1])*j/4)],0)
 }
})

import {fromSplines} from '../ui/btr-native.ts'
test('spline indices distinguish duplicate names, reverse and follow 3D mileage; disabled networks stay reserved',()=>{
 const source={schema:1,maps:{woods:{enabled:true,stations:[{id:'p1',name:'Stop',xyz:[0,0,0]},{id:'p2',name:'Stop',xyz:[3,4,0]}],
  segments:[{id:9,from:'p1',to:'p2',kind:'station',lengthM:5,points:[[0,0,0],[3,4,0]]}],loops:[{lap:[{id:9,reverse:false},{id:9,reverse:true}]}]}}}
 const net=fromSplines(source,'woods',data)
 const pose=estimate({clock,data:net,route:net.routes[0],sight:observe(net,clock,0,2,true)},1000/3)
 assert.equal(pose.from,2)
 assert.equal(pose.to,1)
 assert.ok(Math.abs(pose.x-1.5)<.001&&Math.abs(pose.y-2)<.001)
 assert.equal(pose.yaw,Math.PI/2)
 source.maps.woods.enabled=false
 const disabled=fromSplines(source,'woods',data)
 assert.equal(disabled.routes.length,0)
 assert.equal(disabled.reserved,true)
 assert.equal(observe(disabled,clock,0,1,true),undefined)
})
import {existsSync} from 'node:fs'
import {patrolPlan} from '../ui/btr.ts'
import {directionSamples} from '../ui/btr-network.ts'

const distance=edges=>edges.reduce((sum,[[x,z],[X,Z]])=>sum+Math.hypot(X-x,Z-z),0)
const lines=roads=>roads.flatMap(({path})=>path.slice(1).map((p,i)=>[path[i],p]))
function checkUnion(roads){
 const edges=uniqueEdges(roads)
 const keys=edges.map(edge=>edge.map(([x,z,,y])=>[x,z,y].join(',')).sort().join('|'))
 assert.equal(new Set(keys).size,edges.length)
 assert.ok(distance(edges)<distance(lines(roads))*.95)
 assert.ok(edges.every(([a,b])=>Math.hypot(a[0]-b[0],a[1]-b[1])>0))
 return edges
}

test('partial trunks merge across reverse sampling without eating side roads or overpasses',()=>{
 const trunk={path:[[0,0,0,2],[3,0,3,2],[10,0,10,2]]}
 const other={path:[[15,.2,0,2],[8,.2,7,2],[2,.2,13,2]]}
 const shared=checkUnion([trunk,other])
 assert.equal(shared.length,3)
 assert.deepEqual(shared.at(-1),[other.path[0],trunk.path.at(-1)])
 const crossing={path:[[5,-4,0,2],[5,4,8,2]]}
 const bridge={path:[[0,0,0,7],[10,0,10,7]]}
 const parallel={path:[[0,4,0,2],[10,4,10,2]]}
 assert.equal(distance(uniqueEdges([trunk,crossing,bridge,parallel])),38)
 const long={path:[[-10,0],[20,0]]}
 assert.equal(distance(uniqueEdges([trunk,long])),30)
})

test('single and calibrated patrols keep the chosen direction without changing timed legs',()=>{
 const path=Array.from({length:121},(_,i)=>[i,0,i,1])
 const forward={from:1,to:2,spline:0,path,seconds:20}
 const reverse={from:2,to:1,spline:0,path:path.map(([x,z,d,y])=>[120-x,z,d,y]),seconds:20}
 const a={name:'R1',segments:['f']},b={name:'R2',segments:['r']}
 const net={...data,legs:{f:forward,r:reverse},routes:[a,b]}
 const before=JSON.stringify(net)
 const all=patrolPlan(net,net.routes)
 assert.equal(all.route,undefined)
 assert.equal(all.roads.length,1)
 const single=patrolPlan(net,[b])
 assert.equal(single.route,b)
 assert.equal(estimate({...single,data:net,clock},0),undefined)
 for(const departure of [false,true]){
  const sight=observe(net,clock,0,2,departure)
  const chosen=patrolPlan(net,net.routes,sight)
  assert.deepEqual(chosen,single)
  assert.equal(estimate({...chosen,data:net,clock,sight},0).from,2)
  const arrows=directionSamples(uniqueEdges(chosen.roads))
  assert.equal(arrows.length,2)
  assert.ok(arrows.every(([p,q])=>p[0]>q[0]))
 }
 assert.equal(JSON.stringify(net),before)
})

const staged='public/btr-local/btr-routes.json'
for(const key of ['woods','streets-of-tarkov','lighthouse']){
 test(key+' fallback shares unordered grid edges',()=>{
  const d=alignRoads(load(key).btr)
  const {route,roads}=patrolPlan(d,d.routes)
  assert.equal(route,undefined)
  assert.equal(new Set(roads.map(r=>pairKey(r.from,r.to))).size,roads.length)
  checkUnion(roads)
 })
 test(key+' native splines merge distinct ids sharing the same corridor',{skip:!existsSync(staged)},()=>{
  const d=fromSplines(JSON.parse(readFileSync(staged)),key,load(key).btr)
  const {route,roads}=patrolPlan(d,d.routes)
  assert.equal(route,undefined)
  assert.equal(new Set(roads.map(l=>l.spline)).size,roads.length)
  const edges=checkUnion(roads)
  assert.deepEqual(uniqueEdges(edges.map(path=>({path}))),edges)
  if(d.reserved){
   assert.equal(d.routes.length,0)
   assert.equal(observe(d,clock,0,1,true),undefined)
  }else for(const loop of d.routes){
   const single=patrolPlan(d,[loop])
   assert.equal(single.route,loop)
   assert.ok(directionSamples(uniqueEdges(single.roads)).length>0)
   assert.ok(single.roads.every(l=>loop.segments.some(k=>d.legs[k]===l)))
  }
 })
}
