import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {upgrades,currentNeeds,quotes,earnings,groupCrafts} from '../ui/craft-plan.ts'
import {refreshMs,traderRefreshMs} from '../ui/live-prices.ts'

const now=2*traderRefreshMs
const quote=(low,avg=low,sell=null,currency='RUB')=>({low,avg,sell,currency})
const feed={fetchedAt:now,traderTime:now,offline:false,traderCached:false,prices:{
 input:quote(100,500,20),result:quote(240,300,350),eur:quote(1,1,1,'EUR'),vendor:quote(null,null,200)
}}
const q=quotes(feed,now)
const recipe={owner:'bench',id:'one',level:1,inputs:[['input',2],['tool',1,{tool:true}]],output:['result',2],duration:1800}
test('cost uses flea low, keeps tools, credits best sale price for every output',()=>{
 assert.deepEqual(earnings(recipe,q),{batch:500,hour:1000,cost:200,sale:{unit:350,trader:true}})
 assert.equal(earnings(recipe,quotes({...feed,traderTime:now-traderRefreshMs},now)).batch,400)
 assert.equal(earnings(recipe,quotes({...feed,traderCached:true},now)).batch,400)
 assert.equal(earnings({...recipe,output:['vendor',1]},q).batch,0)
})
test('no margin for missing costs, vendor-only inputs, mixed currencies, passive production or quest items',()=>{
 for(const patch of [{inputs:[]},{inputs:[['tool',1,{tool:true}]]},{inputs:[['missing',1]]},{inputs:[['vendor',1]]},
  {inputs:[['eur',1]]},{output:['eur',1]},{output:['missing',1]},{duration:0},{questItems:['special']}]){
  assert.equal(earnings({...recipe,...patch},q),null)
 }
 for(const patch of [{offline:true},{fetchedAt:now-refreshMs},{fetchedAt:0}]){
  assert.equal(earnings(recipe,quotes({...feed,...patch},now)),null)
 }
})
test('only one next level per station, shared items sum and preserve partial check requirements',()=>{
 const data={stations:{a:{levels:[1,2,3]},b:{levels:[1]},c:{levels:[1]}},rows:[
  ['a1','a',1,'old',1,true],['a2','a',2,'x',2,true],['a3','a',3,'future',1,true],
  ['b1','b',1,'x',4,false],['c1','c',1,'old',4,false]
 ]}
 const levels={a:1,c:1}
 const {materials,stations}=upgrades(data,levels,new Set())
 assert.deepEqual([...materials],[['x',{tasks:[],stations:['a','b'],count:6,fir:2}]])
 assert.equal(stations.at(-1).id,'c')
 const checked=upgrades(data,levels,new Set(['b1']))
 assert.equal(checked.materials.get('x').count,2)
 assert.equal(checked.stations[0].id,'b')
})
test('active mandatory hand-ins only, avoid counting find objectives, alternatives and completed hand-ins',()=>{
 const tasks=[{owner:'a',count:2,fir:true},{owner:'later',count:9},{owner:'a',count:1,findOnly:true},
  {owner:'a',count:8,optional:true},{owner:'a',count:9,alternatives:2},{owner:'a',count:9,done:true}]
 const needs=currentNeeds(new Map([['x',{tasks}]]),new Map(),id=>id==='a'?'active':'pending')
 assert.deepEqual(needs.get('x'),{tasks:['a'],stations:[],count:2,fir:2})
})
test('rank orders differ, unavailable margins stay last except essentials; unlocks apply to built stations only',()=>{
 const recipes=[recipe,{...recipe,id:'slow',duration:7200,output:['result',3]},
  {...recipe,id:'loss',output:['result',1],inputs:[['input',9]]},{...recipe,id:'essential',output:['unknown',1]},
  {...recipe,id:'quest',task:'pending'},{...recipe,id:'limited',editions:['test']},{...recipe,id:'later',level:2}]
 const needs=new Map([['unknown',{tasks:['active'],stations:[],count:1,fir:1}]])
 const order=(sort,level=1)=>groupCrafts(recipes,{bench:level},()=> 'pending',needs,q,sort).get('bench').map(c=>c.recipe.id)
 assert.deepEqual(order('need'),['essential','one','slow','loss'])
 assert.deepEqual(order('hour'),['one','slow','loss','essential'])
 assert.deepEqual(order('batch'),['slow','one','loss','essential'])
 assert.equal(order('hour',0).length,recipes.length)
})
test('all three catalogues can preview every recipe and resolve station levels and materials',()=>{
 const pack=k=>JSON.parse(gunzipSync(readFileSync('public/catalog/'+k+'.pack')))
 const data=pack('shared'),items=new Set(data.items.map(i=>i.id))
 for(const game of ['regular','pve','pvp-season']){
  const recipes=pack(game).recipes.crafts
  const previews=groupCrafts(recipes,{},()=> 'pending',new Map(),q,'need')
  assert.equal([...previews.values()].flat().length,recipes.length)
  for(const r of recipes){
   assert.ok(data.stations[r.owner].levels.includes(r.level))
   assert.ok([...r.inputs,r.output].every(i=>items.has(i[0])))
  }
 }
})
