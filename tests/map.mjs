import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {model,markers,route,visible,replay,dampAngle} from '../web/model.js'
import {geometry} from '../web/scene.js'
const read=name=>JSON.parse(readFileSync('web/data/'+name+'.json'))
const data=read('customs'),geo=model(data),tasks=read('tasks'),index=read('index')
const points=markers(tasks,geo)
test('Customs scene and map identity',()=>{
 assert.equal(index['customs_preset.bundle'].alias,'bigmap')
 assert.equal(index['customs_preset.bundle'].id,data.id)
 assert.equal(tasks.map,data.id)
 assert.equal(index['shopping_mall.bundle'].key,'interchange')
})
test('projection matches two independent dorm footprints',()=>{
 assert.equal(geo.byPoint([178.11,183.75]).name,'三层宿舍')
 assert.equal(geo.byPoint([230.64,138.67]).name,'二层宿舍')
 assert.equal(geo.byPoint([568.75,-50.86]).name,'USEC 仓库')
 assert.equal(geo.byPoint([577.73,4.09]).name,'军事检查站')
})
test('regions overlap vertically but the two dorms have distinct ceilings',()=>{
 assert.equal(geo.elevation({x:178,y:6.85,z:178} ),3)
 assert.equal(geo.elevation({x:230,y:6.1,z:139}),2)
 assert.equal(geo.elevation({x:179,y:3.83,z:177}),2)
 assert.equal(geo.elevation({x:202,y:-1,z:-145}),-1)
 assert.equal(geo.elevation({x:264,y:12,z:-25}),4)
})
test('active markers retain all objective IDs, candidates, and no guessed key requirements',()=>{
 assert.equal(tasks.active,43);assert.equal(tasks.points.length,9);assert.equal(points.length,6)
 assert.equal(points.flatMap(m=>m.objectives).length,9)
 assert.ok(points.some(m=>m.candidate))
 assert.ok(points.every(m=>!m.keys.length))
 assert.ok(points.some(m=>m.nearby.length))
 assert.deepEqual(points.map(m=>m.floor),[2,2,2,2,1,1])
})
test('A cuts globally, B uses radius, C cuts only the current building',()=>{
 const a=geo.byPoint([179,178]).id,b=geo.byPoint([230,139]).id
 assert.equal(visible('A',3,b,100,2,a,25),false)
 assert.equal(visible('B',3,b,9,2,a,25),false)
 assert.equal(visible('B',3,a,40,2,a,25),true)
 assert.equal(visible('C',3,a,20,2,a,25),false)
 assert.equal(visible('C',3,b,20,2,a,25),true)
 assert.equal(visible('C',3,b,20,2,0,25),true)
 assert.equal(visible('C',2,a,9,2,a,25),true)
 assert.ok(data.features.filter(f=>f.level===3).every(f=>f.bid===a))
})
test('triangle attributes are finite and per vertex',()=>{
 const g=geometry(data.features)
 assert.ok(g.attributes.position.count>20000)
 for(const attr of Object.values(g.attributes)){
  assert.equal(attr.count,g.attributes.position.count)
  assert.ok(attr.array.every(Number.isFinite))
 }
 g.dispose()
})
test('demo remains inside dorms and takes shortest heading interpolation',()=>{
 for(let i=0;i<300;i++){
  const p=route(i/10)
  assert.equal(geo.byPoint([p.x,p.z])?.name,'三层宿舍')
 }
 assert.ok(Math.abs(dampAngle(3,-3,.5)-Math.PI)<1e-6)
})
test('session reducer rejects PvP and partial entry',()=>{
 const load=['Session mode: Pve','scene preset path:maps/customs_preset.bundle rcid:customs']
 assert.equal(replay(load).phase,'载入中')
 const play=[...load,'GameStarted:55.06']
 assert.equal(replay(play).scene,'customs_preset.bundle')
 assert.equal(replay(['Session mode: Pvp',...play.slice(1)]).scene,'')
 assert.equal(replay([...play,'<--- Response HTTPS /client/match/local/end']).scene,'')
})
test('demo props are same-floor samples tied to actual catalog entries',()=>{
 const world=JSON.parse(readFileSync('sources/pve-maps.json')).data
 const map=world.maps[data.id]
 assert.equal(tasks.sample.filter(p=>p.category==='container').length,6)
 assert.equal(tasks.sample.filter(p=>p.category==='item').length,6)
 for(const spot of tasks.sample){
  const isItem=spot.category==='item'
  const src=(isItem?map.lootLoose:map.lootContainers)[spot.source]
  assert.deepEqual(src.position,{x:spot.x,y:spot.y,z:spot.z})
  if(isItem)assert.ok(src.items.includes(spot.item))
  else assert.equal(world.lootContainers[src.lootContainer].normalizedName,spot.kind)
  assert.equal(geo.elevation(spot),2)
  assert.equal(geo.byPoint([spot.x,spot.z]).name,'三层宿舍')
 }
})
