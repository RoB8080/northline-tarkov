import test from 'node:test'
import {geometry} from '../ui/geometry.ts'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {router} from '../ui/atlas.ts'
import {model} from '../ui/model.ts'
import {network} from '../ui/grid.ts'

const read=name=>JSON.parse(readFileSync('maps/'+name))
const lab=read('the-lab.json'), {data,cfg}=lab,geo=model(data)
const features=k=>data.features.filter(f=>f.kind===k)
test('Lab vector topology, independent floors, props and shafts',()=>{
 assert.equal(data.raster,undefined)
 const svg=readFileSync('overrides/TheLab.svg','utf8')
 assert.doesNotMatch(svg,/<(?:image|script|text|use)\b|href=|COLLIDER/i)
 for(const layer of ['Underground_Level','First_Floor','Second_Floor'])assert.ok(svg.includes('id="'+layer+'"'))
 assert.deepEqual([-1,1,2].map(l=>features('landmark').filter(f=>f.level===l).length),[47,124,90])
 assert.equal(data.terrain.landmarkRanges.length,261)
 assert.equal(features('void').filter(f=>f.level===2).length,30)
 const links=features('stairs')
 assert.deepEqual(['B1:1F','1F:2F'].map(c=>links.filter(f=>f.connect===c).length),[6,23])
 const mesh=readFileSync('maps/the-lab.bin')
 assert.equal(data.terrain.stairBodies.length,29)
 for(const [start,edge,,lo,hi] of data.terrain.stairBodies){
  const ys=Array.from({length:edge-start},(_,i)=>mesh.readFloatLE((start+i)*12+4))
  assert.ok(Math.abs(Math.min(...ys)-({[-1]:-4.05,1:.05})[lo])<1e-5)
  assert.ok(Math.abs(Math.max(...ys)-({1:.05,2:4.15})[hi])<1e-5)
 }
})
test('Lab world anchors use original coordinates on the elevation grid',()=>{
 const exits=lab.pois.filter(p=>p.exits),points=read('the-lab.loot.json').points
 assert.deepEqual([exits.length,lab.marks.length,points.filter(p=>p.type!=='loose').length,points.filter(p=>p.type==='loose').length],[7,18,283,378])
 for(const p of [...exits,...lab.marks,...points]){
  assert.equal(p.floor,geo.elevation(p))
  assert.equal(geo.byPoint([p.x,p.z])?.id,1)
 }
})
test('Lab B1 to 2F route uses both real storey transitions, walls stay blocked',()=>{
 const nav=network(data,geo,cfg)
 assert.equal(nav.stairLinks.length,29)
 for(const wall of features('walls')){
  const grid=nav.layer(1,wall.level)
  for(const [x,z] of wall.rings[0])assert.equal(grid.cost[grid.at(x,z)],0)
 }
 const start=lab.pois.find(p=>p.name==='lab vent'),goal=lab.marks.find(p=>p.name==='医疗隐私 - 6')
 const route=router(lab)(start,[goal])
 assert.equal(route.blocked.length,0)
 assert.deepEqual(route.direct.legs[0].edges.filter(e=>e.kind==='stairs').map(e=>e.line.map(p=>p[2])),[[-1,1],[1,2]])
})
test('Labyrinth has a connected vector route from spawn to every marked exit and task',()=>{
 const maze=read('the-labyrinth.json'), {data,cfg}=maze
 assert.equal(data.raster,undefined)
 assert.equal(data.features.filter(x=>x.kind==='landmark').length,15)
 const graph=network(data,model(data),cfg),floor=graph.layer(1,1)
 const at=p=>floor.nearest([p.x,p.z],1)
 const start=at(maze.spawn),targets=[...maze.marks,...maze.pois.filter(p=>p.exits)]
 const search=graph.search(start,at(targets[0]))
 for(const target of targets)assert.ok(search(at(target)),target.name)
})
test('Surveyed floors and walls meet; cutaway clips the walls and shafts of the active storey',()=>{
 for(const key of ['the-lab','reserve']){
  const {data}=read(key+'.json')
  const survey=data.features.filter(f=>f.baseY!=null)
  if(key==='reserve'){
   assert.equal(new Set(survey.map(f=>f.bid)).size,8)
   assert.equal(survey.filter(f=>f.kind==='landmark').length,216)
   assert.equal(survey.filter(f=>f.kind==='shaft').length,32)
   assert.ok(data.features.some(f=>f.level===-1))
  }
  for(const f of survey.filter(f=>f.topY!=null)){
   const next=survey.find(g=>g.bid===f.bid&&g.level===(f.level===-1?1:f.level+1))
   assert.equal(next.baseY,f.topY)
   assert.ok(Math.abs(next.altitude-f.altitude-(f.topY-f.baseY))<1e-6)
  }
  const mesh=read(key+'.json').data.terrain,bin=readFileSync('maps/'+key+'.bin')
  assert.equal(mesh.cuts.length,survey.filter(f=>f.topY!=null&&['walls','stairs','shaft'].includes(f.kind)).length)
  for(const [start,end,base,trim] of mesh.cuts){
   const edge=mesh.stairBodies.find(row=>row[0]===start)?.[1]??end
   let top=base
   for(let i=start;i<edge;i++)top=Math.max(top,bin.readFloatLE(i*12+4))
   assert.ok([.95,1.12].some(cap=>Math.abs(top-trim-base-cap)<1e-5))
  }
 }
})

test('Sills rise exactly 68 cm above each surveyed deck and never enter full-wall cuts',()=>{
 for(const [key,expected] of [['the-lab',230],['reserve',575],['the-labyrinth',0]]){
  const {features}=read(key+'.json').data
  const rows=[]
  const mesh=geometry(features,row=>rows.push(row))
  const positions=mesh.getAttribute('position')
  const sills=rows.filter(row=>features[row.index].kind==='half_wall')
  assert.equal(sills.length,expected)
  for(const {index,start,count} of sills){
   const item=features[index]
   assert.equal(item.extrudeM,.68)
   assert.equal(item.topY,undefined)
   const heights=Array.from({length:count},(_,i)=>positions.getY(start+i))
   assert.ok(Math.abs(Math.min(...heights)-item.baseY)<1e-5)
   assert.ok(Math.abs(Math.max(...heights)-item.baseY-.68)<1e-5)
   assert.ok(!mesh.userData.terrain.cuts?.some(([a,b])=>a<start+count&&b>start))
  }
  mesh.dispose()
 }
})
