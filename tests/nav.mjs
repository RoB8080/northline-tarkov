import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {model,deck} from '../web/model.js'
import {network,config,plan} from '../scripts/nav.mjs'
import {itinerary,locateRun} from '../web/navigation.js'

const read=name=>JSON.parse(readFileSync('web/data/'+name+'.json'))
const data=read('customs'),cfg=config(),geo=model(data),route=read('route')
const nav=network(data,geo,cfg)
const tours=[itinerary(route),itinerary(route,true)]
const coord=p=>[p.x,p.z,p.floor]
const key=(g,p)=>g.nearest(coord(p),1.3)
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-6,x+' vs '+y)

test('current PvE snapshot produces the embedded route and nine objective IDs at six stops',()=>{
 assert.equal(data.features.length,543)
 assert.equal(JSON.stringify(plan()),JSON.stringify(route))
 const points=route.stops.slice(1,-1)
 assert.deepEqual([...new Set(points.map(p=>p.name))],['这是什么梗？','同好俱乐部'])
 assert.equal(new Set(points.flatMap(p=>p.objectives)).size,9)
 assert.equal(new Set(points.map(p=>coord(p).join())).size,6)
})

test('water is crossed only along mapped highway bridge 90',()=>{
 const axis=data.features[90].rings[0].filter(([x])=>x>=cfg.bridge.minX&&x<=cfg.bridge.maxX)
 for(const tour of [route.direct,route.exit]){
  const bridges=tour.legs.flatMap(l=>l.edges).filter(e=>e.kind==='bridge')
  assert.equal(bridges.length,1)
  assert.equal(bridges[0].source,90)
  assert.deepEqual(bridges[0].line.slice(1,-1).map(p=>p.slice(0,2)),axis)
  let wetSamples=0
  for(const e of itinerary({...route,direct:tour}).segments){
   const n=Math.ceil((e.end-e.start)*5)
   for(let i=0;i<=n;i++){
    const p=e.a.map((x,j)=>x+(e.b[j]-x)*i/n)
    if(nav.wet(p)){assert.equal(e.kind,'bridge');wetSamples++}
   }
  }
  assert.ok(wetSamples>0)
 }
})

test('removing bridge makes east unreachable, unverified shortcuts cannot cross banks',()=>{
 const no=network(data,geo,{...cfg,bridge:null})
 assert.equal(no.path(key(no.outside,route.stops[0]),key(no.outside,route.stops[6])),null)
 assert.throws(()=>network(data,geo,{...cfg,links:[{a:[-126,12],b:[-33,3]}]}),/unverified/)
})

function crossed(a,b,c,d){
 const side=([x,y],[u,v],[p,q])=>(u-x)*(q-y)-(v-y)*(p-x)
 return side(a,b,c)*side(a,b,d)<-1e-9 && side(c,d,a)*side(c,d,b)<-1e-9
}
test('no exterior walk crosses fences or building outlines, no interior cut through a floor wall',()=>{
 const obstacles=data.features.filter(f=>['building','fence'].includes(f.kind))
 for(const path of tours)for(const {a,b,kind,bid} of path.segments){
  if(kind==='inside')assert.ok(!nav.layer(bid,a[2]).blocked(a,b))
  if(kind==='walk'||kind==='bridge'){
   for(const f of obstacles)for(const r of f.rings)for(let j=1;j<r.length;j++){
    assert.ok(!crossed(a,b,r[j-1],r[j]))
   }
  }
 }
 // A sub-cell wall beside the dorm entrance must not be skipped by smoothing.
 assert.ok(nav.layer(27,2).blocked([178,184.75],[172.5,182.75]))
})

test('all mapped stairs accounted for, simulated checkpoint separate; each floor transition is a registered stair',()=>{
 const ids=data.features.flatMap((f,i)=>f.kind==='stairs'?[i]:[])
 assert.equal(ids.length,64)
 assert.deepEqual(new Set(route.links.flatMap(l=>Array.isArray(l.source)?l.source:[])),new Set(ids))
 assert.deepEqual(route.links.filter(l=>typeof l.source==='string').map(l=>l.source),['检查站模拟楼梯'])
 for(const path of tours)for(const e of path.segments){
  assert.equal(e.a[2]!==e.b[2],e.kind==='stairs')
  if(e.kind!=='stairs')continue
  const link=route.links.find(l=>String(l.source)===String(e.source))
  assert.deepEqual(new Set(link.line),new Set([e.a,e.b]))
  const mid=locateRun(path,(e.start+e.end)/2)
  near(mid.player.h,(deck(e.a[2])+deck(e.b[2]))/2)
  assert.equal(mid.bid,e.bid)
 }
})

test('A* from ZB-1011 basement to dorm 3F traverses each intermediate level',()=>{
 const third=route.links.find(l=>l.source[1]===536).line[1]
 const path=nav.path(key(nav.layer(51,-1),route.stops[7]),nav.layer(27,3).nearest(third))
 const changes=path.edges.filter(e=>e.line[0][2]!==e.line.at(-1)[2])
 assert.ok(changes.every(e=>e.kind==='stairs'))
 assert.deepEqual(changes.map(e=>e.line.at(-1)[2]),[1,2,3])
})

test('both weighted tours match exhaustive enumeration of 720 permutations',()=>{
 for(const exit of [false,true]){
  const solution=exit?route.exit:route.direct
  let best=Infinity,count=0
  function check(at,rest,total){
   if(!rest.length){
    best=Math.min(best,total+(exit?route.weights[at][7]:0));count++;return
   }
   for(const i of rest)check(i,rest.filter(j=>j!==i),total+route.weights[at][i])
  }
  check(0,[1,2,3,4,5,6],0)
  assert.equal(count,720);near(solution.cost,best)
  near(solution.legs.reduce((s,l)=>s+route.weights[l.from][l.to],0),best)
  assert.deepEqual(solution.legs.map(l=>l.to).sort(),exit?[1,2,3,4,5,6,7]:[1,2,3,4,5,6])
  if(exit)assert.equal(solution.legs.at(-1).to,7)
 }
})

test('simulation starts outdoors, reaches every goal without jumps and ends exactly at final marker',()=>{
 for(const [i,path] of tours.entries()){
  near(path.distance,(i?route.exit:route.direct).meters)
  assert.equal(locateRun(path,0).bid,0)
  assert.equal(locateRun(path,0).special.kind,'bridge')
  let prev=coord(route.stops[0])
  for(const e of path.segments){
   assert.deepEqual(e.a,prev)
   prev=e.b
  }
  for(const p of path.goals){
   const state=locateRun(path,p.end)
   near(state.player.x,p.x);near(state.player.z,p.z);assert.equal(state.floor,p.floor)
  }
  assert.ok(locateRun(path,path.distance).finished)
 }
})
