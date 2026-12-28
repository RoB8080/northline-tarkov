import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {ordinaryLoot} from '../ui/seasonal.ts'
import {looseCatalog,filterLoot,off} from '../ui/loot.ts'
import {balance,compactCost,materialFit,itemSubtitle,materialLabel,shopping,levelKey,readLevels,listSlice,perSlot,photo,normalize,terms} from '../ui/item-index.ts'

const load=k=>JSON.parse(gunzipSync(readFileSync('public/catalog/'+k+'.pack')))
const base=load('shared'),data={...base,...load('pve')}
const read=k=>JSON.parse(readFileSync('maps/'+k+'.json'))
const idle=()=> 'pending'
test('bilingual item packs cover the catalog and journal without embedded images',()=>{
 assert.equal(data.items.length,5779)
 assert.equal(new Set(data.items.map(i=>i.id)).size,5779)
 assert.equal(Object.keys(data.stations).length,27)
 assert.equal(Object.values(data.stations).flatMap(s=>s.levels).length,69)
 assert.equal(data.rows.length,320)
 const alt=load('regular')
 for(const i of data.items){
  assert.ok([...i.name,...i.short,...i.category,...i.group].every(Boolean),i.id)
  assert.match(photo(i),/^https:\/\/assets\.tarkov\.dev\/[\w-]+-base-image\.webp$/)
  assert.ok(data.prices[i.id]&&alt.prices[i.id])
 }
 for(const mode of [data,alt]){
  const tasks=new Set([...read('tasks'),...mode.extra].map(t=>t.id))
  for(const q of mode.quests)assert.ok(tasks.has(q.taskId))
  assert.doesNotMatch(JSON.stringify(mode),/data:image|·/)
 }
 const scope=data.items.find(i=>i.short[1]==='OScope')
 for(const s of ['检眼镜','ophth','ＯsCope'])assert.ok(terms(scope).includes(normalize(s)))
 assert.equal(perSlot({prices:{x:[null,120]}},{id:'x',w:3,h:2}),20)
 assert.equal(perSlot({prices:{x:[null,null]}},{id:'x',w:3,h:2}),null)
})
test('English headers omit identical, missing or Chinese subtitles',()=>{
 const i={name:['检眼镜','Ophthalmoscope'],short:['检眼镜','OScope']}
 assert.equal(itemSubtitle(i,0),'Ophthalmoscope')
 assert.equal(itemSubtitle(i,1),'OScope')
 for(const short of ['Ophthalmoscope','  ',undefined,'检眼镜'])assert.equal(itemSubtitle({...i,short:['',short]},1),null)
 for(const row of data.items){
  const sub=itemSubtitle(row,1)
  assert.equal(sub,row.short[1].trim()===row.name[1].trim()?null:row.short[1].trim())
  assert.doesNotMatch(sub??'',/\p{Script=Han}/u)
 }
})
test('hideout chips prefer a Chinese label for every localized material',()=>{
 const ids=new Set(data.rows.map(r=>r[3]))
 const materials=data.items.filter(i=>ids.has(i.id))
 assert.equal(materials.length,122)
 for(const i of materials){
  assert.equal(materialLabel(i,1),i.short[1])
  assert.equal(materialLabel(i,0),/\p{Script=Han}/u.test(i.short[0])?i.short[0]:i.name[0])
 }
 for(const k of ['PSU','Krasavch.','Shus','Esmarch']){
  const i=materials.find(i=>i.short[0]===k)
  assert.equal(materialLabel(i,0),i.name[0])
 }
})
test('shared candidate sets, paired objectives, optional and find-only jobs do not inflate retention',()=>{
 const q={taskId:'a',count:3,consumeCount:3,foundInRaid:true,find:{id:'find'},give:{id:'give'},itemIds:['i']}
 const pool={...q,itemIds:['i','j','i'],give:{id:'pool'}}
 const catalog={quests:[q,pool,q,{...q,give:{id:'optional',optional:true}},{...q,give:undefined,consumeCount:0}],rows:[['r','med',1,'i',2,false],['s','med',2,'i',1,true]]}
 const compute=(levels,done=[],status=idle)=>balance(catalog,levels,status,done,new Set(['a']))
 const b=compute({},['find'])
 assert.equal(b.get('i').total,6)
 assert.equal(b.get('i').fir,4)
 assert.equal(b.get('i').possible,3)
 assert.equal(b.get('j').total,0)
 assert.equal(b.get('i').tasks.length,3)
 assert.equal(compute({med:1},['give']).get('i').total,1)
 assert.equal(compute({med:2},[],()=> 'done').get('i').total,0)
 assert.equal(compute({med:2},[],()=> 'done').get('i').built,5)
})
test('all remaining upgrades aggregate by item, FIR first and level storage is mode-specific',()=>{
 assert.notEqual(levelKey('PvE'),levelKey('PvP'))
 assert.deepEqual(readLevels('junk',data.stations),{})
 assert.deepEqual(readLevels('{"med":3,"bad":9}',{med:{levels:[1,2,3]},bad:{levels:[1]}}),{med:3})
 const rows=shopping(balance(data,{},idle,[],new Set()))
 assert.equal(rows.length,122)
 for(const [k,b] of rows)assert.equal(b.needed,data.rows.filter(r=>r[3]===k).reduce((n,r)=>n+r[4],0))
 for(let i=1;i<rows.length;i++){
  const p=rows[i-1][1],b=rows[i][1]
  assert.ok(p.homeFir&&!b.homeFir||!!p.homeFir===!!b.homeFir&&p.needed>=b.needed)
 }
 const max=Object.fromEntries(Object.entries(data.stations).map(([k,m])=>[k,m.levels.at(-1)]))
 assert.deepEqual(shopping(balance(data,max,idle,[],new Set())),[])
})
test('312 supply items agree with every map and mode after seasonal exclusion and pinning',()=>{
 const locations={}
 for(const {key} of read('manifest').maps){
  const points=ordinaryLoot(read(key+'.loot').points)
  for(const [id,i] of looseCatalog(points)){
   ;(locations[id]??=[]).push([key,i.count])
   const matches=filterLoot(points,{...off,pins:[id]},new Map())
   assert.ok(matches.length===i.count&&matches.every(p=>p.pinned.length))
  }
 }
 for(const rows of Object.values(locations))rows.sort((a,b)=>b[1]-a[1])
 assert.equal(Object.keys(locations).length,312)
 assert.deepEqual(data.spots,locations)
})
test('56px virtual rows remain bounded at both ends and after filtering',()=>{
 for(const n of [0,2,5779])for(const y of [0,55,300,60000,400000]){
  const [a,b]=listSlice(y,650,n)
  assert.ok(a>=0&&b<=n&&b-a<=22)
  if(y>=n*56)assert.equal(b,n)
 }
})

test('hideout stepper can reach every real level and currency labels preserve amounts',()=>{
 for(const s of Object.values(data.stations))assert.deepEqual(s.levels,s.levels.map((_,i)=>i+1))
 assert.equal(compactCost('RUB',25000),'₽25k')
 assert.equal(compactCost('RUB',100000),'₽100k')
 assert.equal(compactCost('EUR',200000),'€200k')
 assert.equal(compactCost('USD',25000),'$25k')
 assert.equal(compactCost('RUB',8500000),'₽8.5M')
 assert.equal(compactCost('RUB',1234),'₽1,234')
 assert.equal(compactCost('PSU',25),null)
})
test('two material rows allow exact fits and make space for +N only when needed',()=>{
 assert.equal(materialFit([90,90,90,90],186,6,38),4)
 assert.equal(materialFit([90,90,90,90,90],186,6,38),3)
 assert.equal(materialFit([90,90,90,90,90],185,6,38),2)
 assert.equal(materialFit([200,200,200],200,6,38),1)
 assert.equal(materialFit([200,200],200,6,38),2)
 assert.equal(materialFit([100,100,156,150],200,6,38),2)
 assert.equal(materialFit([100,100,156,150],206,6,38),3)
})

import {containerTypes} from '../ui/item-index.ts'
test('item focus isolates exact loose loot and suggests containers without marking them as task drops',()=>{
 const types=containerTypes({category:['','Electronics'],group:['','Barter']})
 const lookup={id:'cpu',name:['处理器','CPU'],types}
 const points=['safe','pc-block','toolbox','loose','loose'].map((type,i)=>({type,group:type,items:[{itemId:i===3?'cpu':'other'}]}))
 const hits=filterLoot(points,{...off,lookup},new Map())
 assert.deepEqual(hits.map(p=>p.type),['pc-block','toolbox','loose'])
 assert.ok(hits.every(p=>p.pinned.length&&!p.needed&&!p.fir))
 assert.equal(filterLoot(points,off,new Map()).length,0)
})
