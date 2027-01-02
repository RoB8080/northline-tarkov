import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {upgrades,currentNeeds,quotes,batchEarnings,earnings,groupCrafts,lanes,craftProfit,orderedInputs,craftDuration} from '../ui/craft-plan.ts'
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
test('batch returns are identical for crafts and barters regardless of duration, tools and purchase limits',()=>{
 const {duration,...barter}=recipe
 const expected={cost:200,batch:500,sale:{unit:350,trader:true}}
 assert.deepEqual(batchEarnings({...barter,limit:3},q),expected)
 assert.deepEqual(batchEarnings(recipe,q),expected)
 assert.equal(earnings(barter,q),null)
 assert.equal(earnings(recipe,q).hour,1000)
 const loss={...barter,inputs:[['input',8]]}
 assert.equal(batchEarnings(loss,q).batch,-100)
 assert.equal(batchEarnings({...barter,inputs:[['input',7]]},q).batch,0)
 const avgOnly=quotes({...feed,prices:{...feed.prices,input:quote(null,180)}},now)
 assert.equal(batchEarnings(barter,avgOnly).cost,360)
})
test('barters never price missing, unsupported or stale ingredients as free',()=>{
 const {duration,...barter}=recipe
 for(const patch of [{inputs:[]},{inputs:[['tool',1,{tool:true}]]},{inputs:[['vendor',1]]},
   {inputs:[['input',1],['missing',1]]},{output:['missing',1]},{inputs:[['eur',1]]},
   {output:['eur',2]},{questItems:['special']}]){
  assert.equal(batchEarnings({...barter,...patch},q),null)
 }
 for(const patch of [{offline:true},{fetchedAt:now-refreshMs},{fetchedAt:0}]){
  assert.equal(batchEarnings(barter,quotes({...feed,...patch},now)),null)
 }
 assert.equal(batchEarnings({...barter,output:['vendor',1]},quotes({...feed,traderCached:true},now)),null)
})
test('only one next level per station, shared items sum and preserve partial check requirements',()=>{
 const data={stations:{a:{levels:[1,2,3]},b:{levels:[1]},c:{levels:[1]}},rows:[
  ['a1','a',1,'old',1,true],['a2','a',2,'x',2,true],['a3','a',3,'future',1,true],
  ['b1','b',1,'x',4,false],['c1','c',1,'old',4,false]
 ]}
 const levels={a:1,c:1}
 const {materials,stations}=upgrades(data,levels,new Set())
 assert.deepEqual([...materials],[['x',{tasks:new Map(),stations:new Map([['a',2],['b',4]]),count:6,fir:2}]])
 assert.equal(stations.at(-1).id,'c')
 const checked=upgrades(data,levels,new Set(['b1']))
 assert.deepEqual(checked.materials.get('x'),{tasks:new Map(),stations:new Map([['a',2]]),count:2,fir:2})
 const regular=upgrades(data,levels,new Set(['a2'])).materials.get('x')
 assert.deepEqual(regular,{tasks:new Map(),stations:new Map([['b',4]]),count:4,fir:0})
 assert.equal(upgrades(data,levels,new Set(['a2','b1'])).materials.size,0)
 assert.equal(checked.stations[0].id,'b')
})
test('active mandatory hand-ins only, avoid counting find objectives, alternatives and completed hand-ins',()=>{
 const tasks=[{owner:'a',count:2,fir:true},{owner:'later',count:9},{owner:'a',count:1,findOnly:true},
  {owner:'a',count:8,optional:true},{owner:'a',count:9,alternatives:2},{owner:'a',count:9,done:true}]
 const needs=currentNeeds(new Map([['x',{tasks}]]),new Map(),id=>id==='a'?'active':'pending')
 assert.deepEqual(needs.get('x'),{tasks:new Map([['a',2]]),stations:new Map(),count:2,fir:2})
})
test('rank orders differ, unavailable margins stay last except essentials; unlocks apply to built stations only',()=>{
 const recipes=[recipe,{...recipe,id:'slow',duration:7200,output:['result',3]},
  {...recipe,id:'loss',output:['result',1],inputs:[['input',9]]},{...recipe,id:'essential',output:['unknown',1]},
  {...recipe,id:'quest',task:'pending'},{...recipe,id:'limited',editions:['test']},{...recipe,id:'later',level:2}]
 const needs=new Map([['unknown',{tasks:new Map([['active',1]]),stations:new Map(),count:1,fir:1}]])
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

test('show unbuilt lanes on first visit, otherwise append on request and filter by materials',()=>{
 const second={...recipe,owner:'lab',inputs:[['unique',1]],output:['other',1]}
 const groups=groupCrafts([recipe,second],{},()=> 'pending',new Map([['result',{}]]),q,'batch')
 const view=(levels,unbuilt,needed,term)=>lanes(groups,levels,unbuilt,needed,term&&((id)=>id.includes(term))).visible.map(l=>l.id)
 assert.deepEqual(view({}),['bench','lab'])
 assert.deepEqual(view({lab:1}),['lab'])
 assert.deepEqual(view({lab:1},true),['lab','bench'])
 assert.deepEqual(view({lab:1},true,true),['bench'])
 assert.deepEqual(view({},true,false,'unique'),['lab'])
 assert.deepEqual(view({},true,false,'tool'),['bench'])
 assert.deepEqual(view({},true,false,'unknown'),[])
})
test('craft slots place tools last without mutation, keep counts and quote expiry',()=>{
 const r={...recipe,inputs:[recipe.inputs[1],recipe.inputs[0]],questItems:['required']}
 assert.deepEqual(orderedInputs(r),[recipe.inputs[0],['required',1],recipe.inputs[1]])
 assert.equal(r.inputs[0][0],'tool')
 assert.deepEqual(q.reference('result'),{avg:300,low:240,sell:350})
 assert.equal(quotes({...feed,offline:true},now).reference('result').avg,null)
 assert.equal(q.reference('eur'),undefined)
})
test('craft duration keeps the two most useful units in the selected language',()=>{
 for(const [s,zh,en] of [[6960,'1小时 56分','1h 56m'],[2100,'35分','35m'],[3400,'56分 40秒','56m 40s'],[3600,'1小时','1h'],[27,'27秒','27s'],[0,'—','—']]){
  assert.equal(craftDuration(s,0),zh)
  assert.equal(craftDuration(s,1),en)
 }
})
test('craft profit keeps batch first, with localized hourly profit in parentheses',()=>{
 const p={batch:73600,hour:126200}
 assert.deepEqual(craftProfit(p,0),{batch:'+₽73.6k',hour:'(+₽126.2k/小时)',sign:1})
 assert.deepEqual(craftProfit(p,1),{batch:'+₽73.6k',hour:'(+₽126.2k/h)',sign:1})
 assert.deepEqual(craftProfit({batch:-45300,hour:-1400000},0),{batch:'−₽45.3k',hour:'(−₽1.4m/小时)',sign:-1})
 assert.deepEqual(craftProfit({batch:0,hour:0},1),{batch:'₽0',hour:'(₽0/h)',sign:0})
 for(const invalid of [null,{batch:NaN,hour:2},{batch:2,hour:Infinity}])assert.equal(craftProfit(invalid,0),null)
})
test('hover demand reports separate counts for each quest and each next upgrade',()=>{
 const plan=upgrades({stations:{a:{levels:[1]},b:{levels:[1]}},rows:[['a1','a',1,'x',2,true],['b1','b',1,'x',3,false]]},{},new Set())
 const needs=currentNeeds(new Map([['x',{tasks:[{owner:'q1',count:4,fir:true},{owner:'q2',count:1},{owner:'q1',count:3}]}]]),plan.materials,()=> 'active').get('x')
 assert.deepEqual([...needs.stations],[['a',2],['b',3]])
 assert.deepEqual([...needs.tasks],[['q1',7],['q2',1]])
 assert.equal(needs.fir,6)
})
test('one shared item preview serves all slots and station materials, no collapsed recipe list',()=>{
 const ui=readFileSync('ui/Hideout.tsx','utf8')
 assert.match(ui,/ItemHoverCard/)
 assert.doesNotMatch(ui,/ItemHoverTrigger|<Art /)
 const material=ui.slice(ui.indexOf('function Material('),ui.indexOf('function Board('))
 assert.match(material,/<ItemSlot .*count=\{count\}/)
 assert.match(readFileSync('ui/ItemSlot.tsx','utf8'),/<ItemHoverTrigger/)
 assert.doesNotMatch(ui,/hoExpand|hoGrid|刚需|rows\.slice\(/)
 assert.match(ui,/gain\.batch.*gain\.hour.*:'—'/)
 assert.match(ui,/data-hour=\{sort==='hour'\}/)
 assert.match(readFileSync('ui/ItemHoverCard.tsx','utf8'),/PreviewCard\.Positioner/)
})

test('fixed ingredient and output columns reserve a separate quantity or tool row',()=>{
 const ui=readFileSync('ui/ItemSlot.tsx','utf8')
 const css=readFileSync('ui/hideout.css','utf8')+readFileSync('ui/item-slot.css','utf8')
 assert.match(ui,/craftIcon[\s\S]*craftQty[\s\S]*tool\?<Wrench/)
 assert.match(css,/\.craftFormula\{[^}]*grid-template-columns:minmax\(0,1fr\) 22px 46px/)
 assert.match(css,/\.craftFormula>div\{[^}]*repeat\(auto-fill,40px\)/)
 assert.match(css,/\.craftSlot\{[^}]*grid-template-rows:var\(--icon-size\) 15px/)
 assert.doesNotMatch(css,/\.craftIcon>svg/)
})

test('hideout surfaces and shadows are sourced from shared root tokens',()=>{
 const css=readFileSync('ui/hideout.css','utf8')+readFileSync('ui/item-slot.css','utf8')
 const root=readFileSync('ui/tokens.css','utf8').match(/:root\s*\{([^}]*)\}/)[1]
 assert.doesNotMatch(css,/#(?:[0-9a-f]{3,8})\b|(?:rgba?|hsla?|oklch)\(/i)
 for(const token of ['surface-track','surface-card','surface-card-head','surface-card-foot','surface-slot','shadow-slot','shadow-card','shadow-popover']){
  assert.ok(root.includes('--'+token+':'),token)
  assert.ok(css.includes('var(--'+token+')'),token)
 }
})

test('recipe lists share the header width and keep their scrollbars out of flow',()=>{
 const css=readFileSync('ui/hideout.css','utf8')
 const ui=readFileSync('ui/Hideout.tsx','utf8')
 assert.match(css,/\.craftBoard\{[^}]*background:var\(--surface-track\)/)
 assert.doesNotMatch(css.match(/\.craftLane\{[^}]*\}/)[0],/background|border|padding/)
 assert.match(css,/\.hoLanes\{[^}]*gap:20px/)
 const list=css.match(/\.craftList\{[^}]*\}/)[0]
 assert.doesNotMatch(list,/padding(?:-inline|-left|-right)?:/)
 assert.match(list,/scrollbar-width:none/)
 assert.match(ui,/<ScrollArea\.Viewport className="craftList"/)
 assert.match(ui,/<ScrollArea\.Scrollbar className="craftBar"><ScrollArea\.Thumb/)
})
