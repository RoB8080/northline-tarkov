import {browseLabels} from '../ui/loot-taxonomy.ts'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {ordinaryLoot} from '../ui/seasonal.ts'
import {lootRank,matchesDemand,canSelectResults,toggleResults} from '../ui/loot-index.ts'
import {looseCatalog,filterLoot,off,needs} from '../ui/loot.ts'
import {parseFlea,marketFeed,refreshMs} from '../ui/live-prices.ts'
import {requirements} from '../scripts/item-requirements.mjs'
import {demandLabel,reference,compareValues,balance,compactCost,materialFit,itemSubtitle,materialLabel,shopping,levelKey,readLevels,listSlice,perSlot,photo,normalize,terms} from '../ui/item-index.ts'

const load=k=>JSON.parse(gunzipSync(readFileSync('public/catalog/'+k+'.pack')))
const base=load('shared'),data={...base,...load('pve')}
const read=k=>JSON.parse(readFileSync('maps/'+k+'.json'))
const idle=()=> 'pending'
test('Needed is the union of active task items and pending hideout materials, not future debts',()=>{
 const tasks=new Set(['buy','fir','both'])
 const totals=new Map([['future',{total:4,needed:0}],['both',{needed:1}],['home',{needed:3}]])
 const results=filter=>['buy','fir','both','future','home','other'].filter(id=>matchesDemand(filter,tasks.has(id),totals.get(id)))
 assert.deepEqual(results('need'),['buy','fir','both','home'])
 assert.deepEqual(results('tasks'),['buy','fir','both'])
 assert.deepEqual(results('home'),['both','home'])
})
test('select results covers all filtered rows, allows individual removal and preserves unrelated picks',()=>{
 assert.ok(!canSelectResults(0,'need')&&!canSelectResults(2485,'')&&!canSelectResults(501,'tasks'))
 assert.ok(canSelectResults(60,'')&&!canSelectResults(61,'')&&canSelectResults(122,'need'))
 const ids=Array.from({length:122},(_,n)=>String(n))
 const selected=toggleResults(['prior','0'],ids)
 assert.deepEqual(selected,['prior',...ids])
 const trimmed=toggleResults(selected,['100'])
 assert.ok(!trimmed.includes('100')&&trimmed.length===122)
 assert.deepEqual(toggleResults(trimmed,['100']),selected.filter(id=>id!=='100').concat('100'))
 assert.deepEqual(toggleResults(selected,ids),['prior'])
})
test('manual and logged turn-ins both clear retention only for the matching task',()=>{
 const row={taskId:'t',give:{id:'give'},consumeCount:2,itemIds:['a'],foundInRaid:true}
 const get=ids=>balance({quests:[row],rows:[]},{},()=> 'active',ids,new Set(['t'])).get('a')
 assert.equal(get(['other:give']).total,2)
 for(const ids of [['give'],['t:give']]){
  assert.equal(get(ids).total,0)
  assert.equal(get(ids).fir,0)
  assert.ok(get(ids).tasks[0].done)
 }
})
test('task search includes non-FiR needs without giving them a FiR check',()=>{
 const goals=[{id:'buy',itemIds:['a','b']},{id:'find',fir:true,itemIds:['b']},{id:'done',itemIds:['c']}]
 const required=needs([{id:'open',goals},{id:'closed',goals:[{id:'x',itemIds:['d']}]}],id=>id==='open'?'active':'done',['open:done'])
 assert.deepEqual(['a','b','c','d'].filter(id=>matchesDemand('tasks',required.has(id))),['a','b'])
 assert.equal(required.get('a'),false)
 assert.equal(required.get('b'),true)
})
test('map recommendations put real loose spawns first, then rank demand within tiers',()=>{
 const loose=['customs',1,0],box=['customs',0,380]
 assert.ok(lootRank(true,loose,false,false,true)>lootRank(true,box,true,true,true))
 assert.ok(lootRank(true,box,false,false,true)>lootRank(true,undefined,true,true,true))
 assert.ok(lootRank(true,loose,true,false,true)>lootRank(true,loose,false,false,true))
 assert.equal(lootRank(false,loose,false,false,true),lootRank(false,box,false,false,true))
})
test('loot browser keeps all entries under ten localized families',()=>{
 const labels=data.items.map(browseLabels)
 assert.equal(new Set(labels.map(i=>i.group[1])).size,10)
 for(const {group,category} of labels){
  assert.match(group[0],/\p{Script=Han}/u)
  assert.ok(![...group,...category].join('').includes('[!]'))
 }
})
test('bilingual item packs cover the catalog and journal without embedded images',()=>{
 assert.equal(data.items.length,5787)
 assert.equal(new Set(data.items.map(i=>i.id)).size,5787)
 assert.equal(Object.keys(data.stations).length,27)
 assert.equal(Object.values(data.stations).flatMap(s=>s.levels).length,69)
 assert.equal(data.rows.length,320)
 const alt=load('regular')
 for(const i of data.items){
  assert.ok([...i.name,...i.short,...i.category,...i.group].every(Boolean),i.id)
  assert.match(photo(i),/^https:\/\/assets\.tarkov\.dev\/[\w-]+-base-image\.webp$/)
 }
 for(const mode of [data,alt,load('pvp-season')]){
  assert.ok(!('prices' in mode))
  const tasks=new Set(mode.tasks.map(t=>t.id))
  for(const q of mode.quests)assert.ok(tasks.has(q.taskId))
  assert.doesNotMatch(JSON.stringify(mode),/data:image|·/)
 }
 const scope=data.items.find(i=>i.short[1]==='OScope')
 for(const s of ['检眼镜','ophth','ＯsCope'])assert.ok(terms(scope).includes(normalize(s)))
 assert.equal(perSlot({x:{sell:120}},{id:'x',w:3,h:2}),20)
 assert.equal(perSlot({},{id:'x',w:3,h:2}),null)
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
 assert.equal(b.get('i').tasks.length,4)
 assert.equal(b.get('i').tasks.filter(r=>r.optional).length,1)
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
test('334 supply items agree with every map and mode after seasonal exclusion and pinning',()=>{
 const locations={}
 for(const {key} of read('manifest').maps){
  const points=ordinaryLoot(read(key+'.loot').points)
  for(const [id,i] of looseCatalog(points)){
   ;(locations[id]??=[]).push([key,i.count])
   const matches=filterLoot(points,{...off,pins:[id]},new Map())
   assert.ok(matches.filter(p=>p.group==='loose').length===i.count&&matches.every(p=>p.pinned.length))
  }
 }
 for(const rows of Object.values(locations))rows.sort((a,b)=>b[1]-a[1])
 assert.equal(Object.keys(locations).length,334)
 assert.deepEqual(data.spots,locations)
})
test('56px virtual rows remain bounded at both ends and after filtering',()=>{
 for(const n of [0,2,5787])for(const y of [0,55,300,60000,400000]){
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

import {templatesFor,tables,locations,addContainers} from '../ui/loot-index.ts'
import {parsePage} from '../scripts/loot-wiki.mjs'
test('Wiki uses an exact Infobox node, only item templates inside the loot section, no weights',()=>{
 const id='a'.repeat(24),item='b'.repeat(24),other='c'.repeat(24)
 const content=['{{Infobox item','|node = '+id,'}}','{{'+other+'}}','==Loot Table==','{{'+item+'}}','<!--{{'+other+'}}-->','==Trivia==','{{'+other+'}}'].join('\n')
 const row=parsePage({title:'Crate',pageid:2,revisions:[{revid:3,timestamp:'2026-12-01',slots:{main:{content}}}]})
 assert.deepEqual(row,{title:'Crate',pageid:2,revid:3,timestamp:'2026-12-01',id,items:[item],weight:null})
 assert.equal(Object.keys(tables).length,70)
 assert.ok(Object.values(tables).filter(Boolean).length>=30)
 for(const table of Object.values(tables).filter(Boolean)){
  assert.ok(table.pageid&&table.revid&&Date.parse(table.timestamp))
  assert.equal(table.weight,null)
  assert.ok(table.items.every(i=>/^[a-f0-9]{24}$/.test(i)))
 }
})
test('map and inventory share precise loose and template sources with independent switches',()=>{
 const index=locations(data.spots,data.containerCounts)
 const items=new Map(data.items.map(i=>[i.id,i]))
 const cable='5d0375ff86f774186372f685',gas=data.items.find(i=>i.name[1]==='Gas analyzer').id
 const pc=Object.keys(tables).find(id=>tables[id]?.title==='PC block')
 assert(!templatesFor(cable).includes(pc))
 const boxes=Object.keys(tables).filter(id=>tables[id]?.title.startsWith('Weapon box'))
 assert.equal(boxes.length,4)
 assert.equal(boxes.filter(k=>templatesFor(cable).includes(k)).length,1)
 for(const {key} of read('manifest').maps){
  const points=ordinaryLoot(read(key+'.loot').points)
  assert.ok(points.every(p=>p.group==='loose'||Object.hasOwn(tables,p.templateId)))
  const entries=addContainers(looseCatalog(points),points,items,true)
  for(const [id,row] of entries){
   const expected=index[id].find(r=>r[0]===key)
   assert.deepEqual([key,row.count,row.containers??0],expected)
  }
 }
 const points=ordinaryLoot(read('customs.loot').points)
 const union=filterLoot(points,{...off,pins:[cable,gas],enabled:['loose']},new Map())
 assert.equal(union.length,412)
 assert.equal(union.filter(h=>h.pinned.length===2).length,215)
 for(const [id,n,m] of [[cable,19,313],[gas,0,295]]){
  const lookup={id,name:items.get(id).name}
  const hits=filterLoot(points,{...off,lookup},new Map())
  assert.deepEqual(hits,filterLoot(points,{...off,pins:[id]},new Map()).map(h=>({...h,pinned:h.pinned.map(i=>i.name===id?{...i,name:lookup.name[0]}:i)})))
  assert.equal(hits.length,n+m)
  assert.ok(hits.every(p=>p.pinned.length&&!p.needed&&!p.fir))
  const enabled=[...new Set(points.map(p=>p.group))]
  for(const [mask,count] of [[0,n+m],[1,m],[2,n],[3,0]]){
   for(const source of [{lookup},{pins:[id]}]){
    const result=filterLoot(points,{...off,enabled,...source,disabled:{[id]:mask}},new Map())
    assert.equal(result.length,count)
    assert.ok(result.every(p=>p.pinned.some(i=>i.itemId===id)))
   }
  }
  assert.equal(filterLoot(points,{...off,enabled},new Map()).length,points.length)
 }
 assert.equal(filterLoot(points,off,new Map()).length,0)
})

import {compileRecipes} from '../scripts/sync.ts'
import {recipeIndex,recipeGate,detailOptions} from '../ui/item-index.ts'

test('static recipes use explicit product and offer fields and preserve constraints without inventing a limit',()=>{
 const tool={item:'tool',count:2,attributes:{tool:true}}
 const product={item:'part',count:4}
 const result=compileRecipes([{id:'c',station:'bench',level:2,duration:80,requiredItems:[tool],requiredQuestItems:[{item:'q'}],productItem:product,taskUnlock:'task'}],
  [{id:'b',trader:'5a7c2eca46aef81a7ca2145d',minTraderLevel:3,requiredItems:[product],offeredItem:tool,restockAmount:888}],()=>['任务物品','Quest item'])
 assert.deepEqual(result.crafts[0].inputs,[['tool',2,{tool:true}]])
 assert.deepEqual(result.crafts[0].output,['part',4])
 assert.equal(result.crafts[0].task,'task')
 assert.equal(result.crafts[0].duration,80)
 assert.equal(result.barters[0].owner,'Mechanic')
 assert.equal(result.barters[0].limit,undefined)
 const idx=recipeIndex(result)
 assert.deepEqual(idx.craftsUsing.get('q'),result.crafts)
 assert.deepEqual(idx.craftsFor.get('part'),result.crafts)
 assert.deepEqual(idx.bartersUsing.get('part'),result.barters)
 assert.deepEqual(idx.bartersFor.get('tool'),result.barters)
 assert.equal(recipeIndex().craftsFor.size,0)
})
test('recipe gates respect task completion, station level, trader LL and missing profile data',()=>{
 const c={owner:'bench',level:2,duration:120,task:'unlock'}
 const done=id=>id==='unlock'?'done':'pending'
 assert.equal(recipeGate(c,{bench:2},{},done).unlocked,true)
 assert.equal(recipeGate(c,{bench:1},{},done).missingLevel,true)
 assert.equal(recipeGate(c,{bench:3},{},()=> 'active').unlocked,false)
 assert.equal(recipeGate({...c,editions:['edition']},{bench:3},{},done).unlocked,null)
 const b={owner:'Prapor',level:3}
 assert.equal(recipeGate(b,{},{},done).unlocked,null)
 assert.equal(recipeGate(b,{},{Prapor:2},done).unlocked,false)
 assert.equal(recipeGate(b,{},{Prapor:3},done).unlocked,true)
})
for(const [mode,n,craftTasks,barterTasks] of [['regular',856,33,62],['pve',856,33,62],['pvp-season',834,42,57]]){
 test(mode+' recipes have complete local references and bidirectional lookup',()=>{
  const {recipes,taskNames}=load(mode),idx=recipeIndex(recipes),ids=new Set(base.items.map(i=>i.id))
  for(const [rows,out,used,size,gates] of [[recipes.crafts,idx.craftsFor,idx.craftsUsing,243,craftTasks],[recipes.barters,idx.bartersFor,idx.bartersUsing,n,barterTasks]]){
   assert.equal(rows.length,size)
   assert.equal(rows.filter(r=>r.task).length,gates)
   for(const r of rows){
    assert.ok(ids.has(r.output[0])&&out.get(r.output[0]).includes(r))
    if(r.task)assert.ok(taskNames[r.task].every(Boolean))
    if(r.duration!=null)assert.ok(base.stations[r.owner].levels.includes(r.level))
    for(const [id,count] of r.inputs)assert.ok(ids.has(id)&&count>0&&used.get(id).includes(r))
    for(const id of r.questItems??[])assert.ok(recipes.questNames[id].every(Boolean)&&used.get(id).includes(r))
   }
  }
 })
}

const rub='a'.repeat(24),eur='b'.repeat(24)
const sample=()=>parseFlea({data:{prices:{
 [rub]:{EUR:{avg24hPrice:10},RUB:{avg24hPrice:123,lastLowPrice:105}},
 [eur]:{EUR:{avg24hPrice:0,lastLowPrice:180}}
}}})
test('live quotes prefer rubles, preserve seasonal euros and never substitute 24-hour minima',()=>{
 const book=sample()
 assert.deepEqual(book[rub],{avg:123,low:105,currency:'RUB',sell:null})
 assert.deepEqual(book[eur],{avg:null,low:180,currency:'EUR',sell:null})
 assert.throws(()=>parseFlea({data:{prices:{[rub]:{RUB:{low24hPrice:10,avg24hPrice:-1}}}}}))
 assert.throws(()=>parseFlea({}))
})
test('value and slot sort keep missing quotes last and refresh without comparing euros to rubles',()=>{
 const book=sample(),ids=['missing',eur,rub]
 const sorted=data=>ids.slice().sort((a,b)=>compareValues(data,a,b,reference(data,a)??-1,reference(data,b)??-1))
 assert.deepEqual(sorted({}),ids)
 assert.deepEqual(sorted(book),[rub,eur,'missing'])
 assert.equal(perSlot(book,{id:eur,w:3,h:2}),30)
 assert.equal(perSlot(book,{id:'missing',w:1,h:1}),null)
})
function cache(){
 const map=new Map()
 return {getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)}
}
test('warm cache, expiration, manual bypass, stale fallback, and independent modes',async()=>{
 const store=cache(),calls=[]
 let now=1,offline=false
 const create=mode=>marketFeed(mode,store,async game=>{
  calls.push(game)
  if(offline)throw Error('offline')
  return {prices:sample()}
 },()=>now)
 const first=create('pve')
 await first.refresh()
 const resumed=create('pve')
 now+=refreshMs-1
 await resumed.refresh()
 assert.deepEqual(calls,['pve'])
 await resumed.refresh(true)
 now+=refreshMs
 offline=true
 await resumed.refresh()
 assert.equal(resumed.read().fetchedAt,refreshMs)
 assert.equal(resumed.read().prices[rub].avg,123)
 assert.ok(resumed.read().offline)
 const other=create('pvp-season')
 await other.refresh()
 assert.deepEqual(other.read().prices,{})
 assert.ok(other.read().offline)
 assert.deepEqual(calls,['pve','pve','pve','pvp-season'])
 offline=false
 await other.refresh(true)
 assert.equal(other.read().offline,false)
})
test('slow mode requests are deduplicated and cannot overwrite a different mode',async()=>{
 let resolve,calls=0
 const store=cache()
 const a=marketFeed('pve',store,()=>{calls++;return new Promise(r=>resolve=r)})
 const b=marketFeed('regular',store,async()=>({prices:{[eur]:sample()[eur]}}))
 const pending=a.refresh()
 await a.refresh(true)
 assert.equal(calls,1)
 assert.ok(a.read().loading)
 await b.refresh()
 resolve({prices:sample()})
 await pending
 assert.equal(b.read().prices[rub],undefined)
 assert.equal(a.read().prices[rub].low,105)
})

import {parseTraders,projectTraders,mergePrices,traderRefreshMs,traderBatch} from '../ui/live-prices.ts'
test('trader projection keeps highest RUB offer and preserves original flea currencies',()=>{
 const only='c'.repeat(24)
 const compact=projectTraders({data:{items:{
  [eur]:{sellToTrader:[{priceRUB:10},{priceRUB:42},{priceRUB:20}]},
  [only]:{sellToTrader:[{priceRUB:100}]},[rub]:{sellToTrader:[{price:555}]}
 }}})
 assert.deepEqual(compact.sell,{[eur]:42,[only]:100})
 const book=mergePrices(sample(),parseTraders(compact))
 assert.equal(book[eur].currency,'EUR')
 assert.equal(book[eur].sell,42)
 assert.equal(reference(book,only),100)
 assert.equal(book[only].currency,'RUB')
 assert.throws(()=>parseTraders(projectTraders({data:{items:{}}})))
 assert.throws(()=>parseTraders({sell:{[rub]:0}}))
})
test('cash and tax projection rejects non-cash, invalid gates, nonpositive prices and fractional bases',()=>{
 const deal={trader:'5935c25fb3acc3127c3d8cd9',minTraderLevel:1,priceRUB:237,currency:'EUR',price:1,buyLimit:1000,taskUnlock:null}
 const rates={sellOfferFeeRate:.05,sellRequirementFeeRate:.06}
 const compact=projectTraders({data:{fleaMarket:{...rates,unused:true},items:{
  [rub]:{basePrice:120,buyFromTrader:[{...deal,restockAmount:270000},...[
    {currency:'GP'},{currency:'barter'},{priceRUB:0},{price:-1},{minTraderLevel:0},{taskUnlock:3}
  ].map(x=>({...deal,...x}))]},
  [eur]:{basePrice:42.5,buyFromTrader:[]}
 }}})
 assert.deepEqual(compact,{rates,sell:{},base:{[rub]:120},buy:{[rub]:[deal]}})
 const merged=mergePrices(sample(),traderBatch(compact).prices)
 assert.deepEqual(merged[rub].buy,[deal])
 assert.equal(merged[rub].base,120)
 assert.equal(merged[rub].low,sample()[rub].low)
 assert.equal(merged[rub].sell,null)
 assert.equal(traderBatch({...compact,rates:{...rates,sellRequirementFeeRate:0}}).rates,undefined)
})
test('upgrade never submits an old ETag and v3 preserves buy-only, base-only and fee data across 304',async()=>{
 const store=cache(),calls=[],old='northline.traders.v2.pve',key='northline.traders.v3.pve'
 const legacy=JSON.stringify({etag:'sell-only',fetchedAt:1,sell:{[rub]:50}})
 store.setItem(old,legacy)
 store.setItem(key,legacy)
 const book=traderBatch({etag:'complete',sell:{[rub]:52},base:{[eur]:120},rates:{sellOfferFeeRate:.05,sellRequirementFeeRate:.05},
  buy:{['c'.repeat(24)]:[{trader:'5935c25fb3acc3127c3d8cd9',minTraderLevel:1,priceRUB:237,currency:'EUR'}]}})
 let time=2
 const make=()=>marketFeed('pve',store,async(_,tag)=>{calls.push(tag);return tag?null:book},()=>time,true)
 const first=make()
 await first.refresh()
 assert.equal(store.getItem(old),null)
 const reload=make()
 assert.deepEqual(reload.read().prices,book.prices)
 time+=traderRefreshMs
 await reload.refresh()
 assert.deepEqual(calls,[undefined,'complete'])
 assert.deepEqual(reload.read().rates,book.rates)
 assert.deepEqual(reload.read().prices,book.prices)
})
test('traders revalidate daily or manually, reuse 304 and isolate ETags and failures by mode',async()=>{
 const store=cache(),calls=[]
 let now=1
 const create=mode=>marketFeed(mode,store,async(game,etag)=>{
  calls.push([game,etag])
  if(calls.length===1)return {prices:parseTraders({sell:{[rub]:61}}),etag:'v1'}
  if(calls.length===3)return {prices:parseTraders({sell:{[rub]:72}}),etag:'v2'}
  if(calls.length===4)throw Error('offline')
  return null
 },()=>now,true)
 await create('pve').refresh()
 assert.deepEqual(JSON.parse(store.getItem('northline.traders.v3.pve')),{sell:{[rub]:61},base:{},buy:{},etag:'v1',fetchedAt:1})
 const a=create('pve')
 now+=traderRefreshMs-1
 await a.refresh()
 assert.equal(calls.length,1)
 now++
 await a.refresh()
 assert.equal(a.read().prices[rub].sell,61)
 assert.equal(a.read().fetchedAt,now)
 await a.refresh(true)
 assert.equal(a.read().prices[rub].sell,72)
 await a.refresh(true)
 assert.ok(a.read().offline)
 assert.equal(a.read().prices[rub].sell,72)
 const b=create('regular')
 await b.refresh()
 assert.ok(b.read().offline)
 assert.equal(b.read().fetchedAt,0)
 assert.deepEqual(calls,[['pve',undefined],['pve','v1'],['pve','v1'],['pve','v2'],['regular',undefined]])
})

test('item detail keeps the six richest locations first, leaves the source order intact and counts locks',()=>{
 const maps=Array.from({length:9},(_,i)=>['map'+i,9-i,2*i])
 const opts=detailOptions(recipeIndex(),'key',maps,3)
 assert.equal(opts.initial,'places')
 assert.equal(opts.total,0)
 assert.deepEqual(opts.top, maps.slice().reverse().slice(0,6))
 assert.equal(opts.points,120)
 assert.equal(opts.maps.length,9)
 assert.equal(maps[0][0],'map0')
})
test('items without points open recipes, doors retain map priority and quest ingredients have a reverse path',()=>{
 const craft={id:'make',inputs:[['a',2],['a',1]],output:['b',1],questItems:['q']}
 const barter={id:'swap',inputs:[['b',2]],output:['c',1]}
 const index=recipeIndex({crafts:[craft],barters:[barter]})
 const opts=(id,n=0)=>detailOptions(index,id,[],n)
 assert.equal(opts('b').initial,'recipes')
 assert.equal(opts('b',1).initial,'places')
 assert.equal(opts('missing').initial,'places')
 assert.deepEqual(opts('b').obtain,[craft])
 assert.deepEqual(opts('b').uses,[barter])
 assert.equal(opts('b').total,2)
 assert.deepEqual(opts('q').uses,[craft])
 assert.equal(opts('a').total,1)
 assert.equal(recipeGate({...craft,owner:'workbench',duration:60,level:2},{},{},idle).unlocked,null)
})
test('real item detail distinguishes materials and products for the current locale-independent item id',()=>{
 const idx=recipeIndex(data.recipes)
 const chain=detailOptions(idx,'5734758f24597738025ee253',[],0)
 assert.equal(chain.obtain.length,0)
 assert.equal(chain.total,4)
 const id='590a3b0486f7743954552bdb'
 const board=detailOptions(idx,id,[],0)
 assert.ok(board.obtain.length&&board.obtain.every(r=>r.output[0]===id))
 assert.ok(board.uses.length&&board.uses.every(r=>r.inputs.some(([key])=>key===id)))
})

test('item retention splits required quantities by source and counts FiR as a subset',()=>{
 const data={rows:[['vent2','vent',2,'battery',1,false],['vent3','vent',3,'battery',4,true]],
  quests:[{taskId:'repair',give:{id:'hand'},consumeCount:4,itemIds:['battery'],foundInRaid:true},
   {taskId:'repair',give:{id:'choice'},consumeCount:2,itemIds:['battery','cell']}]}
 const parts=(level,done)=>{
  const b=balance(data,{vent:level},()=> 'active',done,new Set(['repair'])).get('battery')
  return [b.total,b.total-b.needed,b.needed,b.fir]
 }
 assert.deepEqual(parts(0,[]),[9,4,5,8])
 assert.deepEqual(parts(2,[]),[8,4,4,8])
 assert.deepEqual(parts(3,[]),[4,4,0,4])
 assert.deepEqual(parts(0,['repair:hand']),[5,0,5,4])
 assert.deepEqual(parts(3,['repair:hand']),[0,0,0,0])
})
test('loaded item art removes the fallback from layout even inside a visible capture or popover',()=>{
 const art=readFileSync('ui/ItemArt.tsx','utf8')
 const css=readFileSync('ui/item-art.css','utf8')
 assert.match(art,/onLoad=.*classList\.add\('loaded'\)/)
 assert.match(css,/\.itemArt:has\(>img\.loaded\)>svg\{display:none\}/)
})

test('item cards use shared slots and only label nonempty loose sources',()=>{
 const ui=readFileSync('ui/Items.tsx','utf8')
 assert.match(ui,/className="sourceCounts">\{n>0&&/)
 assert.match(ui,/候选点位数/)
 assert.match(ui,/b.total-b.needed/)
 assert.match(ui,/<ItemHoverCard /)
 assert.match(ui,/className="catalogSlot"[^\n]*\n\s*<ItemSlot /)
 assert.match(ui,/className="itemDemand"/)
 assert.match(ui,/className="recipeItem"[^>]*>\s*<ItemSlot /)
 assert.doesNotMatch(ui+readFileSync('ui/items.css','utf8'),/#[a-f0-9]{3,8}\b|·/i)
})

test('recipe flow uses matching slots and keeps all conditions before parameters and footer profit',()=>{
 const ui=readFileSync('ui/Items.tsx','utf8')
 const css=readFileSync('ui/items.css','utf8')
 assert.doesNotMatch(css,/recipeHead|\.recipeOutput|\.recipeItem\[data-current/)
 const card=ui.slice(ui.indexOf('function RecipeCard(')).split('\nfunction ')[0]
 assert.doesNotMatch(card,/recipeHead|data-ready|未解锁|已解锁|<(?:Source|Wrench|ArrowLeftRight)\b|['"](?:制作|交换|Craft|Barter|Locked|Unlocked)['"]/)
 assert.match(card,/className="recipeRow"[^>]*>\s*<div className="recipeFlow"/)
 const [flow,footer]=card.split('className="recipeFooter"')
 assert.match(flow,/recipeParts[\s\S]*ArrowRight[\s\S]*recipeOutput/)
 assert.doesNotMatch(flow,/recipeProfit|recipeCondition/)
 const [conditions,...params]=footer.split('className="recipeParam"')
 assert.equal(conditions.match(/className="recipeCondition\b/g)?.length,3)
 assert.match(conditions,/gate\.missingLevel[\s\S]*gate\.missingTask[\s\S]*showTask\(task\)[\s\S]*r\.editions/)
 assert.doesNotMatch(params.join(''),/recipeCondition/)
 assert.match(params.join(''),/craftDuration[\s\S]*r\.limit[\s\S]*recipeProfit/)
})

test('custom item rows share explorer navigation while the map dialog keeps its own controls',()=>{
 const explorer=readFileSync('ui/LootCommandExplorer.tsx','utf8')
 const page=readFileSync('ui/Items.tsx','utf8')
 assert.match(page,/<LootCommandExplorer [^>]*mode="items-tab"/)
 assert.doesNotMatch(page,/useVirtualizer|function ItemList\(/)
 assert.match(explorer,/mode:'items-tab'[^}]+renderRow\?:/)
 assert.match(explorer,/!modal&&p\.renderRow\?p\.renderRow/)
 assert.match(explorer,/modal&&<Checkbox /)
 assert.match(explorer,/<\/Button>\}\s*\{!modal&&best&&<Button [^>]+className="cmdMap"/)
})

test('plant sites consume independently, share alternatives and respect objective progress',()=>{
 const site={id:'s',itemIds:['a','a'],count:2,type:'plantItem'}
 const quests=requirements([{id:'t',goals:[site,site,{...site,id:'other',fir:true},
  {...site,id:'pool',itemIds:['a','b','a']},{...site,id:'optional',optional:true}]}])
 assert.equal(quests.length,4)
 assert.deepEqual(quests[2].itemIds,['a','b'])
 const read=ids=>balance({quests,rows:[]},{},idle,ids,new Set(['t']))
 const a=read([]).get('a')
 assert.deepEqual([a.total,a.fir,a.possible],[4,2,2])
 assert.equal(read([]).get('b').total,0)
 for(const id of ['t:other','other']){
  const updated=read([id,'t:pool']).get('a')
  assert.deepEqual([updated.total,updated.fir,updated.possible],[2,0,0])
  assert.equal(updated.tasks.find(r=>r.key==='other').site,'2/4')
 }
 assert.deepEqual([false,true].map(en=>demandLabel(a.tasks[0],en)),['放置','Plant'])
 assert.equal(demandLabel({findOnly:true},true),'Find only')
 assert.equal(demandLabel({},false),'上交')
})
test('shipped catalogs include Broadcast 5 and every plant objective without changing find/hand-in pairing',()=>{
 for(const mode of ['pve','regular','pvp-season']){
  const {quests,tasks}=load(mode)
  assert.deepEqual(JSON.parse(JSON.stringify(requirements(tasks))),quests)
  const plants=quests.filter(q=>q.plant)
  assert.equal(plants.length,tasks.flatMap(t=>t.goals).filter(g=>g.type==='plantItem'&&g.itemIds.length).length)
  const knife=plants.find(q=>q.taskId==='64ee99639878a0569d6ec8c9'&&q.itemIds.includes('5fc64ea372b0dd78d51159dc'))
  assert.deepEqual([knife.consumeCount,knife.foundInRaid,knife.give],[1,false,undefined])
 }
})
