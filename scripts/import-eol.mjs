// Offline delta only. Keep local seasonal pools and higher precision surveyed transits.
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const [root,digest]=process.argv.slice(2)
const hash=b=>createHash('sha256').update(b).digest('hex')
const manifest=readFileSync(join(root,'manifest.json'))
assert.equal(hash(manifest),digest)
const {files}=JSON.parse(manifest)
for(const [file,meta] of Object.entries(files)){
 assert.ok(!file.includes('..')&&/^[\w./-]+$/.test(file))
 const bytes=readFileSync(join(root,file))
 assert.equal(bytes.length,meta.bytes,file)
 assert.equal(hash(bytes),meta.sha256,file)
}
function read(key){
 const path='pve/'+key+'.json'
 assert.ok(files[path])
 return JSON.parse(readFileSync(join(root,path))).data
}
const maps=Object.values(read('maps').maps)
const eol=maps.find(m=>m.normalizedName==='end-of-the-line')
const woods=maps.find(m=>m.normalizedName==='woods')
const {id,spawns,extracts,locks,raidDuration}=eol
assert.deepEqual([spawns.length,extracts.length,locks.length],[97,2,1])
const zh=read('tasks_zh'),names=read('maps_en'),items=read('items_zh')
const links=Object.values(read('tasks').tasks).flatMap(task=>task.objectives.flatMap(obj=>
 (obj.zones??[]).filter(z=>z.map===id).map(zone=>({task:task.id,name:zh[task.name],objective:obj.id,zone}))))
assert.ok(links.some(l=>l.zone.id==='exit777'))
const snapshot={source:digest,id,spawns,raidDuration,links,
 locks:locks.map(l=>({...l,name:items[l.key+' Name']||l.key})),
 extracts:extracts.map(e=>({...e,label:names[e.name]||e.name,feeName:e.transferItem&&items[e.transferItem.item+' Name']}))}
const pack=JSON.parse(readFileSync('maps/transit.json'))
for(const [from,to] of [[woods,eol],[eol,woods]]){
 const key=from.normalizedName
 for(const tr of from.transits.filter(t=>t.map===to.id)){
  const id='transit:'+key+':'+tr.id
  const existing=[...pack.points,...pack.variant_points].find(p=>p.id===id)
  const {x,y,z}=tr.position
  const label=pack.maps[to.normalizedName]
  const p=existing??{id,x,y,z,floor:null,name_en:'Transit to '+label.name_en,name_zh:'转移至'+label.name_zh}
  assert.ok(Math.hypot(x-p.x,y-p.y,z-p.z)<.1,id)
  if(!existing)pack.points.push(p)
  if(!pack.by_map[key].includes(id))pack.by_map[key].push(id)
  if(!p.target_map_id){p.name_en='Transit to '+label.name_en;p.name_zh='转移至'+label.name_zh}
  Object.assign(p,{target_map_id:to.normalizedName,outline:tr.outline,bottom:tr.bottom,top:tr.top,description:tr.description})
 }
}
const minutes=JSON.parse(readFileSync('maps/raid-minutes.json'))
for(const m of maps)if(['factory','night-factory','ground-zero','ground-zero-21','end-of-the-line'].includes(m.normalizedName))minutes[m.normalizedName]=m.raidDuration
writeFileSync('overrides/end-of-the-line.public.json',JSON.stringify(snapshot))
writeFileSync('maps/transit.json',JSON.stringify(pack,null,2)+'\n')
writeFileSync('maps/raid-minutes.json',JSON.stringify(minutes,null,2).replaceAll('\n','\r\n')+'\r\n')
console.log('Verified',Object.keys(files).length,'files,',links.length,'zones,',spawns.length,'spawns')
