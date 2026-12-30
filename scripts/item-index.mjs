// npm run sync:static -- <snapshot> [--fetch]. No live progress or geometry writes.
import assert from 'node:assert/strict'
import {readFileSync,mkdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {gzipSync} from 'node:zlib'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {compileRecipes,staticCatalog,tasksFrom,save} from './sync.ts'
import {sitesOf,matchLevel,spawnLevel} from '../ui/sections.ts'
import {compileLoot} from './loot.ts'
import {groupDoors} from '../ui/door-keys.ts'
import {looseCatalog} from '../ui/loot.ts'
import {ordinaryLoot} from '../ui/seasonal.ts'
import {model,markers} from '../ui/model.ts'

const root=process.argv[2]
assert(root&&!root.startsWith('-'),'Pass a snapshot directory')
const read=file=>JSON.parse(readFileSync(file))
const hash=b=>createHash('sha256').update(b).digest('hex')
const pin='scripts/static-manifest.json',files=read(pin)
const modes=['pve','regular','pvp-season']
if(process.argv.includes('--fetch')){
 for(const name of Object.keys(files)){
  const r=await fetch('https://json.tarkov.dev/'+name)
  if(!r.ok)throw Error(name+' HTTP '+r.status)
  const bytes=Buffer.from(await r.arrayBuffer())
  assert(JSON.parse(bytes).data)
  mkdirSync(join(root,name.split('/')[0]),{recursive:true})
  save(join(root,name+'.json'),bytes)
  files[name]=hash(bytes)
 }
 save(pin,Buffer.from(JSON.stringify(files,null,2)+'\n'))
}
function source(name){
 const bytes=readFileSync(join(root,name+'.json'))
 assert.equal(hash(bytes),files[name],name)
 return JSON.parse(bytes).data
}
const clean=s=>s.replaceAll('\u00b7',' ')
const digest=hash(readFileSync(pin))
const output=new Map()
const pack=(key,obj)=>output.set('public/catalog/'+key+'.pack',gzipSync(clean(JSON.stringify(obj)),{level:9}))
const names=(m,n)=>{
 const zh=source(m+'/'+n+'_zh'),en=source(m+'/'+n+'_en')
 return k=>[clean(zh[k]||en[k]||''),clean(en[k]||zh[k]||'')]
}
const dict=(arr,fn)=>Object.fromEntries(arr.map(x=>[x.id,fn(x)]))
const atlas=source('pve/maps'),worlds=Object.values(atlas.maps)
const index=source('pve/items'),label=names('pve','items')
const items=Object.values(index.items).map(i=>{
 const category=k=>index.handbookCategories[i.handbookCategories.at(k)]??index.itemCategories[i.categories[0]]
 const pair=k=>label(category(k)?.name)[0]?label(category(k).name):['其他','Other']
 const icon=i.baseImageLink?.match(/^https:\/\/assets\.tarkov\.dev\/([\w-]+)-base-image\.webp$/)?.[1]??i.id
 const name=label(i.name),short=label(i.shortName)
 assert(name.every(Boolean),i.id)
 return {id:i.id,name,short:short.map((v,k)=>v||name[k]),w:i.width,h:i.height,group:pair(-1),category:pair(0),...(icon===i.id?{}:{icon})}
})
const itemNames=dict(items,i=>i.name[0])
const home=Object.values(source('pve/hideout')),station=names('pve','hideout')
const stations=dict(home,s=>({names:station(s.name),normalizedName:s.normalizedName,levels:s.levels.map(l=>l.level)}))
const rows=home.flatMap(s=>s.levels.flatMap(l=>l.itemRequirements.map(r=>[r.id,s.id,l.level,r.item,r.count,!!r.attributes?.foundInRaid])))
const english=read('ui/content-en.json')
function requirements(tasks){
 const rows=[]
 for(const task of tasks){
  const found=task.objectives.filter(o=>o.type==='findItem'&&o.items?.length)
  const ref=o=>o&&({id:o.id,optional:!!o.optional})
  function add(find,give){
   const o=give??find
   rows.push({taskId:task.id,kind:'item',itemIds:o.items,count:o.count,consumeCount:give?.count??0,
    foundInRaid:!!(give?.foundInRaid||find?.foundInRaid),find:ref(find),give:ref(give)})
  }
  for(const give of task.objectives.filter(o=>o.type==='giveItem'&&o.items?.length)){
   const i=found.findIndex(o=>o.count===give.count&&o.items.length===give.items.length&&o.items.every(id=>give.items.includes(id)))
   add(i<0?undefined:found.splice(i,1)[0],give)
  }
  for(const find of found)add(find)
 }
 return rows
}
const modesData={}
for(const mode of modes){
 const maps=source(mode+'/maps').maps
 // One geometry/loot layer is shared only while all modes agree.
 for(const w of worlds)for(const k of ['lootLoose','lootContainers'])assert.deepEqual(maps[w.id][k],w[k],mode+'/'+w.normalizedName+'/'+k)
 const raw=source(mode+'/tasks'),title=names(mode,'tasks')
 const taskNames=dict(Object.values(raw.tasks),t=>title(t.name))
 for(const [id,[zh,en]] of Object.entries(taskNames)){
  assert(zh&&en,id)
  english[id]=en
 }
 const labels={...itemNames,...dict(Object.values(raw.questItems),q=>title(q.name)[0])}
 const cat=staticCatalog(raw,source(mode+'/tasks_zh'),labels)
 const {tasks,byMap}=tasksFrom(cat,Object.values(maps))
 const prices=dict(Object.values(source(mode+'/items').items),i=>[i.avg24hPrice,Math.max(0,...(i.sellToTrader??[]).map(s=>s.priceRUB))||null])
 assert(items.every(i=>prices[i.id]))
 modesData[mode]={maps,byMap}
 const recipes=compileRecipes(source(mode+'/crafts'),source(mode+'/barters'),id=>title(raw.questItems[id].name))
 for(const r of [...recipes.crafts,...recipes.barters]){
  if(r.duration!=null)assert(stations[r.owner],r.id)
  if(r.task)assert(taskNames[r.task],r.id)
  for(const [id] of [...r.inputs,r.output])assert(index.items[id],id)
 }
 pack(mode,{prices,tasks,taskNames,quests:requirements(cat.tasks),recipes})
 if(mode==='pve'){
  output.set('maps/tasks.json',tasks)
  output.set('sources/static-pve-catalog.json',cat)
 }
 console.log(mode,tasks.length,'tasks',Object.values(byMap).flat().length,'anchors')
}
const manifest=read('maps/manifest.json'),history=read('overrides/seasonal-s1.json')
const spots={},doors={}
const templates=new Set(Object.keys(history.items))
const distance=(p,q)=>Math.hypot(p.x-q.x,p.y-q.y,p.z-q.z)
for(const entry of manifest.maps){
 const key=entry.key,path='maps/'+key+'.json',bundle=read(path)
 const w=worlds.find(w=>w.normalizedName===key),geo=model(bundle.data)
 // Native-only entries also need the upstream ID for objective zone lookup.
 bundle.data.id=w.id
 const locks=bundle.pois.filter(p=>p.type==='lock').map(p=>({...p}))
 for(const p of locks){
  const ids=new Set(w.locks.filter(({position:q})=>q&&Math.hypot(p.x-q.x,p.y-q.y,p.z-q.z)<.08).map(l=>l.key))
  if(ids.size===1)p.keyId??=[...ids][0]
 }
 for(const group of groupDoors(locks,items,false)){
  if(!index.items[group.id])continue
  for(const {x,y,z} of group.doors)(doors[group.id]??=[]).push([key,x,y,z])
 }
 const marks={}
 for(const m of modes){
  const points=modesData[m].byMap[w.id]??[]
  marks[m]=markers({locks,points},geo).map(g=>{
   const level=geo.sectionAt(g.x,g.z,undefined,g.y)
   if(level&&Math.abs(level.y-g.y)<3.5)g.bid=level.id
   const surveyed=bundle.marks.find(a=>a.zoneId&&a.task===g.task&&a.objective===g.objective)
   return surveyed?{...g,...surveyed,name:g.name}:g
  })
 }
 bundle.marks=marks.pve
 bundle.marksByMode={regular:marks.regular,'pvp-season':marks['pvp-season']}
 entry.points=bundle.marks.length
 // Keep surveyed door, extraction and vertical overrides. Drop retired exits only.
 bundle.extractFees={}
 for(const p of bundle.pois)if(p.exits){
  p.exits=p.exits.filter(e=>!e.id||!w.extracts.length||w.extracts.some(z=>z.id===e.id))
  for(const e of p.exits)for(const mode of modes){
   const current=modesData[mode].maps[w.id].extracts.find(a=>a.id===e.id)
   if(!current)continue
   if(mode==='pve')e.transferItem=current.transferItem
   else if(JSON.stringify(e.transferItem)!==JSON.stringify(current.transferItem))
    (bundle.extractFees[mode]??={})[e.id]=current.transferItem??null
  }
 }
 if(!Object.keys(bundle.extractFees).length)delete bundle.extractFees
 bundle.pois=bundle.pois.filter(p=>!p.exits||p.exits.length)
 // Retain surveyed container IDs and coordinates used by the Wiki index.
 const loot=read('maps/'+key+'.loot.json')
 const loose=compileLoot(bundle.data,{...w,lootContainers:[]},atlas.lootContainers,itemNames)
 const sites=entry.nativeOnly?sitesOf(bundle.data):[]
 for(const p of loose.points){
  if(sites.length===1)Object.assign(p,{bid:sites[0].id,floor:matchLevel(sites[0],p.y,undefined,p)})
  else if(sites.length){
   const {bid,floor}=spawnLevel(sites,p)
   Object.assign(p,{bid:bid??0,floor})
  }else{
   const level=geo.sectionAt(p.x,p.z,undefined,p.y)
   if(level&&Math.abs(level.y-p.y)<3.5)Object.assign(p,{bid:level.id,floor:level.floor})
  }
 }
 loot.points=loot.points.filter(p=>p.group!=='loose').concat(loose.points,bundle.seasonal??[])
 loot.counts.loose=loose.points.length+(bundle.seasonal?.length??0)
 const previous=history.maps[key]??[]
 const docs=[]
 for(const [i,p] of loot.points.entries()){
  const ids=p.items.map(v=>v.itemId).filter(id=>templates.has(id))
  if(!ids.length)continue
  // A new sample mean may shift inside a surveyed pool. Match only
  // nearby pools, one to one, preserving their producer IDs and storeys.
  const prior=previous.filter(a=>a.id&&distance(a,p)<1).sort((a,b)=>distance(a,p)-distance(b,p))[0]
  if(prior)assert(!docs.some(d=>d.id===prior.id),'ambiguous pool '+prior.id)
  docs.push({...prior,x:p.x,y:p.y,z:p.z,bid:prior?.bid??p.bid,floor:prior?.floor??p.floor,item_ids:ids,index:i,mixed:p.items.length>ids.length||undefined})
 }
 if(docs.length||previous.length)history.maps[key]=docs
 for(const [id,{count}] of looseCatalog(ordinaryLoot(loot.points))){
  assert(index.items[id],id)
  ;(spots[id]??=[]).push([key,count])
 }
 bundle.lootCounts=loot.counts
 output.set(path,bundle)
 output.set('maps/'+key+'.loot.json',loot)
}
for(const r of Object.values(spots))r.sort((a,b)=>b[1]-a[1])
// Keep non-playable variants separate, never project tutorial/dark loot onto a normal map.
const variants=Object.fromEntries(worlds.filter(w=>!manifest.maps.some(e=>e.key===w.normalizedName)).map(w=>[w.normalizedName,w.lootLoose]))
pack('shared',{digest,items,spots,doors,rows,stations,variants})
output.set('maps/manifest.json',manifest)
output.set('sources/static-pve-maps.json',readFileSync(join(root,'pve/maps.json')))
output.set('overrides/seasonal-s1.json',Buffer.from(JSON.stringify(history,null,1)+'\n'))
output.set('ui/content-en.json',Buffer.from(clean(JSON.stringify(english,null,1))+'\n'))
execFileSync(process.execPath,['scripts/objective-text.mjs',root],{stdio:'inherit'})
mkdirSync('sources',{recursive:true})
for(const [path,obj] of output)save(path,obj)
console.log('items',items.length,'loose',worlds.reduce((n,w)=>n+w.lootLoose.length,0),'docs',Object.values(history.maps).flat().length)
