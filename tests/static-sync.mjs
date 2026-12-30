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
for(const [key,total,zones,locations,keeper] of [['regular',506,577,305,14],['pve',523,611,314,15],['pvp-season',502,599,314,14]]){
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
  assert.equal(chain.length,key==='regular'?0:11)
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
