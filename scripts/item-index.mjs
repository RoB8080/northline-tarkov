// Offline projection of the verified bilingual snapshot. No remote images are fetched.
import {groupDoors} from '../ui/door-keys.ts'
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {gzipSync} from 'node:zlib'
import {join} from 'node:path'
import {ordinaryLoot} from '../ui/seasonal.ts'
import {looseCatalog} from '../ui/loot.ts'
import {tasksFrom} from './sync.ts'

const [root,digest]=process.argv.slice(2)
const hash=b=>createHash('sha256').update(b).digest('hex')
const bytes=readFileSync(join(root,'manifest.json'))
assert.equal(hash(bytes),digest)
const {files}=JSON.parse(bytes)
const read=file=>JSON.parse(readFileSync(file))
function source(name){
 const path=name+'.json',data=readFileSync(join(root,path))
 assert.equal(data.length,files[path].bytes)
 assert.equal(hash(data),files[path].sha256)
 return JSON.parse(data)
}
function save(key,obj){
 const raw=JSON.stringify(obj).replaceAll('·',' ')
 const data=gzipSync(raw,{level:9})
 mkdirSync('public/catalog',{recursive:true})
 writeFileSync('public/catalog/'+key+'.pack',data)
 console.log(key,data.length)
}
const index=source('index/items'),hideout=source('index/hideout')
const spots={}
for(const {key} of read('maps/manifest.json').maps){
 const loot=read('maps/'+key+'.loot.json')
 for(const [id,{count}] of looseCatalog(ordinaryLoot(loot.points))){
  assert.ok(index.byId[id],id)
  ;(spots[id]??=[]).push([key,count])
 }
}
for(const rows of Object.values(spots))rows.sort((a,b)=>b[1]-a[1])
const items=Object.entries(index.byId).map(([id,[zh,en,sz,se,,w,h,,,,refs,book]])=>{
 const category=n=>book.length?index.handbookCategories[book.at(n)]:index.itemCategories[refs[0]]
 const group=category(-1),detail=category(0)
 const url=index.imageOverrides[id]?.baseImageLink??index.imageTemplates.baseImageLink.replace('{id}',id)
 const icon=url.match(/^https:\/\/assets\.tarkov\.dev\/([\w-]+)-base-image\.webp$/)?.[1]
 assert.ok(icon)
 const label=t=>t?.[1]&&t[2]?[t[1],t[2]]:['其他','Other']
 return {id,name:[zh,en],short:[sz||zh,se||en],w,h,group:label(group),category:label(detail),...(id===icon?{}:{icon})}
})
// Resolve legacy translated labels with the verified lock position first.
// A unique item name can identify points absent from the PvE snapshot.
const worlds=Object.values(source('pve/maps').data.maps)
const doors={}
for(const {key} of read('maps/manifest.json').maps){
 const pois=read('maps/'+key+'.json').pois.filter(p=>p.type==='lock')
 const locks=worlds.find(w=>w.normalizedName===key)?.locks??[]
 for(const p of pois){
  const ids=new Set(locks.filter(({position:q})=>q&&Math.hypot(p.x-q.x,p.y-q.y,p.z-q.z)<.08).map(l=>l.key))
  if(ids.size===1)p.keyId??=[...ids][0]
 }
 for(const group of groupDoors(pois,items,false)){
  if(!index.byId[group.id])continue
  for(const {x,y,z} of group.doors)(doors[group.id]??=[]).push([key,x,y,z])
 }
}
const {rows,stations}=hideout
console.log('catalog',items.length,'spots',Object.keys(spots).length,'stations',Object.keys(stations).length)
save('shared',{digest,items,spots,doors,rows,stations})
for(const mode of ['pve','regular','pvp-season']){
 const {taskNames,rows}=source('index/'+mode+'/tasks')
 const prices=Object.fromEntries(Object.entries(source('index/'+mode+'/prices').byId).map(([k,[,avg,,, ,offer]])=>[k,[avg,offer?.[1]??null]]))
 const ids=new Set(read('maps/tasks.json').map(t=>t.id))
 const missing=Object.keys(taskNames).filter(id=>!ids.has(id))
 let extra=[]
 if(missing.length){
  const tasks=source(mode+'/tasks').data.tasks
  const worlds=Object.values(source(mode+'/maps').data.maps)
  const itemNames=Object.fromEntries(items.map(i=>[i.id,i.name[0]]))
  extra=tasksFrom({tasks:missing.map(id=>({...tasks[id],name:taskNames[id][0]})),itemNames},worlds).tasks
 }
 save(mode,{prices,extra,taskNames,quests:rows.filter(q=>q.kind==='item')})
}
