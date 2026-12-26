import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {phase,candidates,observe,estimate} from '../ui/btr.ts'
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
