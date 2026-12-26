import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {sitesOf} from '../ui/sections.ts'
import {seasonalPoints,seasonalTitle} from '../ui/seasonal.ts'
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
