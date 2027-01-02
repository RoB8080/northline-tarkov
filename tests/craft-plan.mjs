import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {upgrades,currentNeeds,quotes,fleaFee,recipeBreakdown,batchEarnings,earnings,groupCrafts,lanes,craftProfit,orderedInputs,craftDuration} from '../ui/craft-plan.ts'
import {refreshMs,traderRefreshMs} from '../ui/live-prices.ts'

const now=2*traderRefreshMs
const quote=(low,avg=low,sell=null,currency='RUB')=>({low,avg,sell,currency})
const feed={fetchedAt:now,traderTime:now,offline:false,traderCached:false,prices:{
 input:quote(100,500,20),result:quote(240,300,350),eur:quote(1,1,1,'EUR'),vendor:quote(null,null,200)
}}
const q=quotes(feed,now)
const recipe={owner:'bench',id:'one',level:1,inputs:[['input',2],['tool',1,{tool:true}]],output:['result',2],duration:1800}
const rates={sellOfferFeeRate:.05,sellRequirementFeeRate:.05}
const cash={priceRUB:80,currency:'EUR',price:1,trader:'5935c25fb3acc3127c3d8cd9',minTraderLevel:2,taskUnlock:'unlock',buyLimit:1}
const progress=(ll,status,level=2)=>({ll:{Peacekeeper:ll},get:()=>status,levels:{intel:level},data:{stations:{intel:{normalizedName:'intelligence-center'}}}})
const priced={...feed,rates,prices:{
 ...feed.prices,input:{...feed.prices.input,buy:[cash]},
 vendor:{...feed.prices.vendor,buy:[cash]},result:{...quote(280,300,190),base:300}
}}
test('cash quotes require known loyalty and completed task; cheaper flea wins, resale is never a purchase',()=>{
 for(const [ll,status] of [[undefined,'done'],[1,'done'],[2,'skipped'],[3,'active']]){
  const locked=quotes(priced,now,progress(ll,status))
  assert.equal(locked.material('input').unit,100)
  assert.equal(locked.material('vendor').trader,true)
 }
 const buyer=progress(2,'done')
 const unlocked=quotes(priced,now,buyer)
 assert.equal(unlocked.material('input').direct.name,'Peacekeeper')
 assert.equal(unlocked.material('vendor').unit,80)
 assert.equal(unlocked.buy('vendor'),null)
 assert.equal(quotes({...priced,offline:true},now,buyer).material('input').unit,80)
 assert.equal(quotes({...priced,traderCached:true},now,buyer).material('input').unit,100)
 const cheaper={...priced,prices:{input:{...priced.prices.input,low:65}}}
 assert.equal(quotes(cheaper,now,buyer).material('input').unit,65)
 assert.equal(earnings(recipe,unlocked).batch,380)
 const multiple={...priced,prices:{input:{...priced.prices.input,buy:[cash,{...cash,priceRUB:30,minTraderLevel:4},{...cash,priceRUB:60}]}}}
 assert.equal(quotes(multiple,now,buyer).material('input').unit,60)
 assert.equal(quotes(priced,now,progress(2,'inferredDone')).material('input').unit,80)
})
test('batch fee uses both log branches and rounds once after intelligence center discount',()=>{
 assert.equal(fleaFee(750000,1447364,1,rates,false),128767)
 assert.equal(fleaFee(20244,10088,1,rates,false),1813)
 assert.equal(fleaFee(5,5,3,rates,false),2)
 assert.equal(fleaFee(5,5,3,rates,true),1)
 const normal=quotes(priced,now,progress(2,'done'))
 const bonus=quotes(priced,now,progress(2,'done',3))
 assert.equal(normal.sell('result',2).fee,60)
 assert.equal(bonus.sell('result',2).fee,42)
 assert.equal(earnings(recipe,bonus).batch,398)
 const flip={...priced,prices:{...priced.prices,result:{...quote(10088,10088,8907),base:20244}}}
 assert.equal(quotes(flip,now).sell('result').trader,true)
 assert.equal(quotes(flip,now).sell('result').net,8275)
 assert.equal(quotes(flip,now).sell('result').unit,8907)
 assert.equal(batchEarnings({...recipe,output:['result',1]},quotes(flip,now)).batch,8707)
})
test('a missing base or missing tax schedule never turns a gross listing into income',()=>{
 for(const base of [undefined,0,1.5,-100]){
  const f={...priced,prices:{a:{...quote(100),base},b:{...quote(100,100,75),base}}}
  assert.equal(quotes(f,now).sell('a'),null)
  assert.equal(quotes(f,now).sell('b').unit,75)
 }
 assert.equal(quotes({...priced,rates:undefined},now).sell('result').unit,190)
 assert.equal(quotes({...priced,traderTime:0},now).sell('result'),null)
})
test('cost uses flea low, keeps tools, credits best sale price for every output',()=>{
 assert.deepEqual(earnings(recipe,q),{batch:500,hour:1000,cost:200,sale:{unit:350,trader:true}})
 assert.equal(earnings(recipe,quotes({...feed,traderTime:now-traderRefreshMs},now)),null)
 assert.equal(earnings(recipe,quotes({...feed,traderCached:true},now)),null)
 assert.equal(earnings({...recipe,output:['vendor',1]},q).batch,0)
})
test('vendor-only ingredients use the highest resale value as opportunity cost in both views',()=>{
 const r={...recipe,inputs:[['vendor',3],...recipe.inputs]}
 const view=recipeBreakdown(r,q)
 assert.deepEqual(view.inputs.map(i=>[i.id,i.count,i.price?.trader,i.total]),[
  ['vendor',3,true,600],['input',2,false,200],['tool',1,undefined,null]])
 assert.equal(view.opportunity,true)
 assert.equal(view.cost,800)
 assert.equal(view.output.total,700)
 assert.equal(earnings(r,q).batch,-100)
 assert.equal(batchEarnings(r,q).batch,-100)
 assert.equal(q.buy('vendor'),null)
 assert.equal(recipeBreakdown(recipe,q).opportunity,false)
})
test('feed freshness is independent and only RUB values enter recipe math',()=>{
 for(const patch of [{offline:true},{fetchedAt:now-refreshMs},{fetchedAt:0},{fetchedAt:now+1}]){
  const cached=quotes({...feed,...patch},now)
  assert.equal(earnings(recipe,cached).batch,660)
  assert.equal(batchEarnings(recipe,cached).cost,40)
  assert.equal(cached.sell('result').unit,350)
  assert.equal(cached.material('input').trader,true)
  assert.equal(earnings(recipe,quotes({...feed,...patch,traderCached:true},now)),null)
 }
 assert.equal(q.material('eur').unit,1) // sell is always priceRUB even with a EUR listing
 assert.equal(q.sell('eur').trader,true)
 for(const patch of [{traderCached:true},{traderTime:now-traderRefreshMs},{traderTime:0}]){
  const fleaOnly=quotes({...feed,...patch},now)
  assert.equal(fleaOnly.material('vendor'),null)
  assert.equal(fleaOnly.sell('eur'),null)
  assert.equal(earnings(recipe,fleaOnly),null)
 }
 const zero=quotes({...feed,prices:{...feed.prices,input:quote(0,NaN,0)}},now)
 assert.deepEqual(recipeBreakdown(recipe,zero).missing,['input'])
 assert.equal(earnings(recipe,zero),null)
})
test('profit tooltip itemizes sources, quantities and named gaps without valuing tools or quest inputs',async t=>{
 const {createServer}=await import('vite')
 const {createElement:h}=await import('react')
 const {renderToStaticMarkup}=await import('react-dom/server')
 const server=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,watch:null},
  esbuild:{jsx:'automatic'},optimizeDeps:{noDiscovery:true},appType:'custom'})
 t.after(()=>server.close())
 const {RecipeProfitTip}=await server.ssrLoadModule('/ui/RecipeProfitTip.tsx')
 const byId=new Map([['missing',{name:['无价物品','Missing part']}],['vendor',{name:['红球','Red ball']}]])
 const render=(r,lang=0,prices=q)=>renderToStaticMarkup(h(RecipeProfitTip,{prices,recipe:r,byId,lang,data:{recipes:{questNames:{quest:['任务卡','Card']}}}}))
 const r={...recipe,inputs:[['vendor',3],...recipe.inputs]}
 assert.match(render(r),/红球.*₽600.*商人回收估算.*₽200 × 3.*跳蚤.*工具不消耗.*产出估值.*₽700.*商人回收.*机会成本.*未计燃料与技能加成/)
 assert.match(render(r,1),/Red ball.*Trader estimate.*Flea.*Tool kept.*Trader resale.*opportunity cost.*fuel and skill bonuses/)
 const unavailable={...r,inputs:[['missing',1]],output:['absent',1]}
 assert.deepEqual(recipeBreakdown(unavailable,q).missing,['missing','absent'])
 assert.match(render(unavailable),/无价物品.*缺报价.*absent.*缺报价.*每批预估收益.*—/)
 assert.match(render({...recipe,questItems:['quest']}),/任务卡.*任务专材.*每批预估收益.*—/)
 assert.doesNotMatch(render(recipe),/机会成本/)
 const tip=render(recipe,0,quotes(priced,now,progress(2,'done',3)))
 assert.match(tip,/商人直购 Peacekeeper LL2.*限购 1，需分批购买.*预计跳蚤税.*₽42.*情报中心 3 级已减免 30%/)
 assert.match(render(recipe,1,quotes(priced,now,progress(2,'done'))),/Buy from Peacekeeper.*Est. flea tax.*No Intel Center discount/)
})
test('no margin for missing costs, passive production or quest items',()=>{
 for(const patch of [{inputs:[]},{inputs:[['tool',1,{tool:true}]]},{inputs:[['missing',1]]},
  {output:['missing',1]},{duration:0},{questItems:['special']}]){
  assert.equal(earnings({...recipe,...patch},q),null)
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
 for(const patch of [{inputs:[]},{inputs:[['tool',1,{tool:true}]]},
   {inputs:[['input',1],['missing',1]]},{output:['missing',1]},{questItems:['special']}]){
  assert.equal(batchEarnings({...barter,...patch},q),null)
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
 assert.deepEqual(q.reference('eur'),{avg:null,low:null,sell:1})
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
