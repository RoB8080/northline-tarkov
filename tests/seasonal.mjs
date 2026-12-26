import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {sitesOf} from '../ui/sections.ts'
import {historicalPoints,ordinaryCount,ordinaryLoot,seasonalPoints,seasonalTitle} from '../ui/seasonal.ts'
import {loadMapPrefs,saveLayers} from '../ui/map-preferences.ts'

const json=file=>JSON.parse(readFileSync(file))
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
 assert.ok(!loadMapPrefs(store).pois.includes('seasonal'))
 saveLayers({pois:['seasonal'],trail:false},store)
 assert.deepEqual(loadMapPrefs(store).pois,['seasonal'])
 saveLayers({pois:[],trail:false},store)
 assert.deepEqual(loadMapPrefs(store).pois,[])
})

test('All 14 entries retain every ordinary item while separating seasonal pools',()=>{
 const ids=new Set(Object.keys(json('overrides/seasonal-s1.json').items))
 const maps=json('maps/manifest.json').maps
 assert.equal(maps.length,14)
 let rows=0,mixed=0,dual=0,reference=0
 for(const {key} of maps){
  const pack=json('maps/'+key+'.loot.json')
  const docs=key==='end-of-the-line'?map.seasonal:historicalPoints(key)
  const ordinary=ordinaryLoot(pack.points)
  assert.ok(docs.length)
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
   assert.ok(doc.floor_label&&seasonalTitle(doc,true).startsWith('Season 1'))
   assert.match(seasonalTitle(doc,false),/^第一赛季/)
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
