import {pointsForMode} from '../ui/loot.ts'
import {primaryEntries} from '../ui/map-modes.ts'
import {locations,addContainers} from '../ui/loot-index.ts'

import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {stage,layout} from '../ui/questGraph.ts'
import {offlineMarks} from '../scripts/map-distribution.mjs'
const read=p=>JSON.parse(readFileSync(p))
const mode=k=>JSON.parse(gunzipSync(readFileSync('public/catalog/'+k+'.pack')))
const maps=read('maps/manifest.json').maps
const packets=maps.map(({key})=>read('maps/'+key+'.json'))
for(const [key,total,zones,locations,keeper] of [['regular',527,627,315,15],['pve',523,627,318,15],['pvp-season',502,615,318,14]]){
 test(key+' static tasks keep trader, dependency, geometry and offline marker identity',()=>{
  const {tasks,taskNames}=mode(key)
  if(key==='pve')assert.deepEqual(tasks,read('maps/tasks.json'))
  const ids=new Set(tasks.map(t=>t.id))
  assert.equal(ids.size,total)
  assert.equal(layout(tasks).cells.size,total)
  assert.equal(tasks.filter(t=>t.trader==='Lightkeeper').length,keeper)
  for(const t of tasks){
   assert.ok(taskNames[t.id].every(Boolean))
   assert.ok(t.parents.every(p=>ids.has(p.id)))
  }
  const chain=tasks.filter(t=>taskNames[t.id][1].startsWith('To the Light -'))
  assert.equal(chain.length,11)
  assert.ok(chain.every(t=>t.name.startsWith('逐光而行')&&['Mechanic','Peacekeeper'].includes(t.trader)))
  const goals=tasks.flatMap(t=>t.goals)
  const shapes=goals.flatMap(o=>o.zones??[])
  assert.equal(shapes.length,zones)
  assert.ok(shapes.every(z=>z.id&&z.map&&z.outline.length>=3&&Number.isFinite(z.bottom)&&Number.isFinite(z.top)))
  assert.ok(goals.some(o=>o.zones?.length>1))
  assert.equal(goals.flatMap(o=>o.possibleLocations??[]).flatMap(z=>z.positions).length,locations)
  const marks=packets.flatMap(p=>{
   const slim=JSON.parse(offlineMarks(p))
   const rows=key==='pve'?slim.marks:slim.marksByMode[key]
   assert.ok(rows.every(g=>ids.has(g.task)))
   assert.equal(new Set(rows.map(g=>g.uid)).size,rows.length)
   return rows
  })
  if(chain.length){
   const keep=tasks.find(t=>t.name==='棋留一着')
   assert.equal(keep.trader,'Lightkeeper')
   assert.equal(stage(keep,id=>id===keep.parents[0].id?'active':'pending'),'available')
   for(const t of chain)for(const g of t.goals){
    for(const xyz of [...(g.zones??[]).map(z=>z.position),...(g.possibleLocations??[]).flatMap(z=>z.positions)])
     assert.ok(marks.some(p=>p.task===t.id&&p.objectives.includes(g.id)&&p.x===xyz.x&&p.y===xyz.y&&p.z===xyz.z),g.id)
   }
  }
 })
}
test('static loose pools preserve independent variants and omit retired Lighthouse vehicle',()=>{
 const {variants}=mode('shared')
 const n=maps.reduce((sum,{key})=>sum+read('maps/'+key+'.loot.json').points.filter(p=>p.type==='loose').length,0)
 assert.equal(n,7754)
 assert.equal(n+Object.values(variants).flat().length,8208)
 assert.ok(!read('maps/lighthouse.json').pois.flatMap(p=>p.exits??[]).some(e=>e.name==='V-Ex_light_UN'))
})

test('container deltas keep unique physical maps, both variants and Wiki search in sync',()=>{
 const {containerCounts,spots,items:modeItems}=mode('shared')
 const items=new Map(modeItems.map(x=>[x.id,x]))
 const primary=new Set(primaryEntries(maps).map(e=>e.key))
 assert.equal(primary.size,14)
 for(const game of ['pve','regular','pvp-season']){
  const {containerDelta}=mode(game)
  const index=locations(spots,containerCounts,containerDelta)
  const templates=new Set()
  let total=0
  for(const [i,{key}] of maps.entries()){
   const raw=read('maps/'+key+'.loot.json')
   const points=pointsForMode(raw,game)
   if(game!=='pvp-season')assert.equal(points,raw.points)
   else assert.deepEqual(points.filter(p=>!p.templateId),raw.points.filter(p=>!p.templateId))
   const counts={},groups={...raw.counts,...packets[i].lootCountsByMode?.[game]}
   for(const p of points){
    groups[p.group]--
    if(!p.templateId)continue
    assert.match(p.templateId,/^[a-f0-9]{24}$/)
    templates.add(p.templateId)
    counts[p.templateId]=(counts[p.templateId]??0)+1
    if(primary.has(key))total+=p.count
   }
   assert.ok(Object.values(groups).every(n=>n===0),key)
   for(const id of new Set([...Object.keys(counts),...Object.keys(containerCounts[key]),...Object.keys(containerDelta?.[key]??{})])){
    assert.equal(counts[id]??0,(containerCounts[key][id]??0)+(containerDelta?.[key]?.[id]??0),game+'/'+key+'/'+id)
   }
   const entries=addContainers(new Map(),points,items,true)
   // The Wiki also references retired IDs outside the shared item dictionary.
   for(const id of items.keys()){
    const rows=index[id]??[]
    assert.equal(rows.find(r=>r[0]===key)?.[2]??0,entries.get(id)?.containers??0,key+'/'+id)
   }
  }
  assert.deepEqual([total,templates.size],game==='pvp-season'?[7897,70]:[7738,65])
 }
})
test('season 2 pass keeps eight dictionary entries and 47 surveyed pools, including an unplaced item',()=>{
 const docs=read('overrides/end-of-the-line.docs.json')
 const items=new Set(mode('shared').items.map(i=>i.id))
 const ids=Object.keys(docs.items).sort()
 assert.equal(ids.length,8)
 assert.ok(ids.every(id=>items.has(id)))
 assert.deepEqual(ids.map(id=>docs.points.filter(p=>p.item_ids.includes(id)).length),[47,47,0,31,47,47,31,47])
})
