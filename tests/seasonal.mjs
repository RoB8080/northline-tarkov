import {test} from 'node:test'
import assert from 'node:assert/strict'
import {primaryMap,primaryEntries,mapModes} from '../ui/map-modes.ts'
import {existsSync,readFileSync} from 'node:fs'
import {goalLocation} from '../ui/model.ts'
import {sitesOf} from '../ui/sections.ts'
import {docKey,documentGroups,documentKinds,selectedPools,historicalPoints,ordinaryCount,ordinaryLoot,seasonalPoints,seasonalTitle} from '../ui/seasonal.ts'
import {loadMapPrefs,saveLayers} from '../ui/map-preferences.ts'

const json=file=>JSON.parse(readFileSync(file))
test('14 primary maps share geometry while all 16 gameplay sets remain addressable',()=>{
 const all=json('maps/manifest.json').maps
 assert.equal(primaryEntries(all).length,14)
 assert.deepEqual(primaryEntries(all).flatMap(m=>mapModes(m.key)).sort(),all.map(m=>m.key).sort())
 for(const k of ['ground-zero-21','night-factory']){
  const base=primaryMap(k)
  assert.ok(!existsSync('maps/'+k+'.bin')&&!existsSync('maps/'+k+'.relief.bin'))
  assert.ok(existsSync('maps/'+base+'.bin'))
  const a=json('maps/'+base+'.json'),b=json('maps/'+k+'.json')
  assert.deepEqual(a.data.features,b.data.features)
  assert.deepEqual(a.data.terrain,b.data.terrain)
  assert.notDeepEqual(a.marks,b.marks)
  assert.notDeepEqual(a.pois,b.pois)
  assert.notEqual(a.lootCounts.loose,b.lootCounts.loose)
 }
})

test('EOL public delta preserves local surveys and enables the original quest objective',()=>{
 const e=json('maps/end-of-the-line.json'),transit=json('maps/transit.json')
 assert.equal(e.spawns.length,97)
 assert.equal(e.seasonal.length,47)
 assert.deepEqual(e.pois.map(p=>p.type),['extract','extract','lock'])
 const [g]=e.marks,t=json('maps/tasks.json').find(t=>t.id===g.task)
 assert.deepEqual([g.zoneId,g.x,g.y,g.z,g.place],['exit777',7.13,26.49,18.31,'4F'])
 assert.equal(goalLocation(g),'4F')
 assert.equal(g.floor_label,'4F')
 assert.ok(t.maps.includes(e.data.key)&&t.goals.find(o=>o.id===g.objective).maps.includes(e.data.key))
 for(const [source,n,target] of [['woods',101,e.data.key],['woods',102,e.data.key],[e.data.key,55,'woods']]){
  const id='transit:'+source+':'+n
  assert.equal(transit.by_map[source].filter(x=>x===id).length,1)
  assert.equal(transit.points.find(t=>t.id===id).target_map_id,target)
 }
})

const src=json('overrides/end-of-the-line.docs.json')
const map=json('maps/end-of-the-line.json')
const sites=sitesOf(map.data)
test('EOL pools are unique, preserve XYZ, local levels and every candidate',()=>{
 const points=seasonalPoints(src,sites)
 assert.equal(points.length,47)
 assert.deepEqual(points,map.seasonal)
 assert.deepEqual(points,json('maps/end-of-the-line.loot.json').points)
 assert.deepEqual(Object.fromEntries(Object.entries(Object.groupBy(points,p=>p.floor_label)).map(([k,v])=>[k,v.length])),{'1F':30,'2F':9,'3F':6,B1:1,M3:1})
 for(const p of points){
  assert.deepEqual(p.items.map(i=>i.itemId),p.item_ids)
  assert.ok(p.items.length>=5&&p.items.length<=7)
  assert.match(seasonalTitle(p,false),/候选刷点/)
  assert.match(seasonalTitle(p,true),/Possible spawn/)
  assert.equal(seasonalTitle(p,true).split('\n').length,p.items.length+1)
 }
 assert.throws(()=>seasonalPoints({...src,points:[{...src.points[0],floor:0}]},sites))
 assert.throws(()=>seasonalPoints({...src,items:{}},sites))
})
test('Seasonal docs is independently persisted and opt-in',()=>{
 const mem=new Map(),store={getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v)}
 const [a,b]=documentKinds(map.seasonal).map(i=>docKey(i.id))
 assert.equal(selectedPools(map.seasonal,loadMapPrefs(store).pois).length,0)
 saveLayers({pois:[a,b,'seasonal','doc:bad',a],trail:false},store)
 assert.deepEqual(loadMapPrefs(store).pois,[a,b])
 saveLayers({pois:[],trail:false},store)
 assert.deepEqual(loadMapPrefs(store).pois,[])
})

test('All 16 entries retain every ordinary item while separating seasonal pools',()=>{
 const ids=new Set(Object.keys(json('overrides/seasonal-s1.json').items))
 const maps=json('maps/manifest.json').maps
 assert.equal(maps.length,16)
 let rows=0,mixed=0,dual=0,reference=0
 for(const {key} of maps){
  const pack=json('maps/'+key+'.loot.json')
  const docs=key==='end-of-the-line'?map.seasonal:historicalPoints(key)
  const ordinary=ordinaryLoot(pack.points)
  if(key==="icebreaker"||key==="terminal")assert.equal(docs.length,0)
  else assert.ok(docs.length)
  assert.equal(new Set(docs.map(x=>x.id)).size,docs.length)
  assert.equal(ordinaryCount(pack.counts.loose,docs),ordinary.filter(p=>p.group==='loose').length)
  if(key==='end-of-the-line'){
   assert.equal(ordinary.length,0)
   assert.ok(docs.every(p=>p.season===2))
   continue
  }
  const expected=[]
  for(const [index,p] of pack.points.entries()){
   const season=p.items.filter(i=>ids.has(i.itemId))
   if(!season.length){expected.push(p);continue}
   const items=p.items.filter(i=>!ids.has(i.itemId))
   if(items.length){mixed++;expected.push({...p,items})}
   const doc=docs.find(x=>x.index===index)
   assert.deepEqual([...doc.item_ids].sort(),season.map(i=>i.itemId).sort())
   assert.equal(doc.season,1)
   assert.ok(doc.floor_label&&seasonalTitle(doc,true).startsWith('S1'))
   assert.match(seasonalTitle(doc,false),/^S1/)
   if(doc.referenceOnly)reference++
   if(season.length===2)dual++
  }
  assert.deepEqual(ordinary,expected)
  rows+=docs.length
 }
 assert.deepEqual([rows,mixed,dual,reference],[391,129,8,331])
})
test('Sandbox variants share one set of 30 S1 points including unbound floors',()=>{
 const a=historicalPoints('ground-zero'),b=historicalPoints('ground-zero-21')
 const positions=points=>points.map(p=>[p.id,p.x,p.y,p.z,p.floor_label]).sort()
 assert.equal(a.length,30)
 assert.deepEqual(positions(a),positions(b))
 assert.equal(a.filter(p=>!p.building_id).length,11)
 assert.equal(a.filter(p=>p.floor_label==='2F').length,12)
 assert.ok(a.some(p=>p.building_id==='empire'&&p.floor===2&&Math.abs(p.x-61.8761)<.001))
})

test('Document buttons count pools, multi-select returns each pool once and lists matches first',()=>{
 const kinds=documentKinds(map.seasonal)
 assert.deepEqual(kinds.map(i=>i.count),[47,47,47,47,47,31,31])
 const narrow=kinds.slice(-2).map(i=>docKey(i.id))
 const selected=selectedPools(map.seasonal,narrow)
 assert.equal(selected.length,31)
 assert.equal(new Set(selected.map(p=>p.id)).size,31)
 assert.ok(selected.every(p=>p.matched===2&&p.items.length===7&&narrow.includes(docKey(p.icon))))
 assert.equal(selectedPools(map.seasonal,[...narrow,docKey(kinds[0].id)]).length,47)
 const gz=historicalPoints('ground-zero')
 assert.deepEqual(documentKinds(gz).map(i=>i.count),[15,15])
 const ids=new Set(json('overrides/document-ids.json'))
 assert.equal(ids.size,16)
 for(const {key} of json('maps/manifest.json').maps){
  const docs=key===map.data.key?map.seasonal:historicalPoints(key)
  for(const kind of documentKinds(docs)){
   assert.ok(ids.has(kind.id))
   assert.equal(selectedPools(docs,[docKey(kind.id)]).length,kind.count)
  }
 }
})

test('Chinese document labels agree in filters and candidate lists',()=>{
 const names=new Map(documentKinds(map.seasonal).map(k=>[k.id,k.zh]))
 assert.ok([...names.values()].includes('蓝图'))
 assert.ok([...names.values()].includes('PMC 档案'))
 for(const p of map.seasonal){
  assert.deepEqual(seasonalTitle(p,false).split('\n').slice(1),p.items.map(i=>names.get(i.itemId)))
 }
 for(const id of names.keys()){
  assert.ok(selectedPools(map.seasonal,[docKey(id)]).every(p=>p.matched===1))
 }
})

test('Dock and tooltip share short season labels without mixing pools',()=>{
 const gz=historicalPoints('ground-zero')
 const eol=map.seasonal
 assert.deepEqual(documentGroups([]),[])
 assert.deepEqual(documentGroups([...eol,...gz]),[
  {label:'S1',kinds:documentKinds(gz)},{label:'S2',kinds:documentKinds(eol)}
 ])
 for(const en of [true,false]){
  assert.match(seasonalTitle(eol[0],en),/^S2 /)
  assert.match(seasonalTitle(gz[0],en),/^S1 /)
 }
})

import {documentFit,documentTileSize,iconSize,documentBadge} from '../ui/icon-layout.ts'
test('document sprites fit the container square with room for the halo and an outside badge',()=>{
 assert.equal(documentTileSize,3*iconSize)
 for(const [w,h] of [[14,52],[52,14],[20,20]]){
  const [x,y,a,b]=documentFit(w,h)
  assert.equal(x*2+a,documentTileSize)
  assert.equal(y*2+b,documentTileSize)
  assert.ok(Math.min(x,y)>=6&&Math.abs(a/b-w/h)<1e-6)
 }
 assert.equal(documentBadge(1),undefined)
 assert.equal(documentBadge(2).text,'+1')
 assert.ok(documentBadge(2).x>iconSize/2)
 assert.ok(documentBadge(11).w>documentBadge(2).w)
})
