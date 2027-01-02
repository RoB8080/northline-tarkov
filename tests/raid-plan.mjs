import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {goalMapHint,description} from '../ui/objectives.ts'
import {clean} from '../ui/questGraph.ts'
import {taskJournal,resolveSelection,supplies,anywhere,transit,itemKind,pendingPickup} from '../ui/raid-plan.ts'
import {compileTransits,transitEdge,uniqueChain} from '../scripts/transits.ts'

const raidPlan=(tasks,get,log)=>taskJournal(tasks,get,log,clean,'map')
const active=()=> 'active'
const task=(id,goals)=>({id,goals,maps:['old'],keys:[]})
const goal=(id,maps,extra={})=>({id,maps,type:'visit',keys:[],...extra})
test('briefing uses required goals only, one row per task and map, checks remove only the matching map',()=>{
 const a=task('a',[goal('1',['b','b','c'],{zones:[{},{}]}),goal('2',['c']),goal('3',['z'],{optional:true}),goal('4',[])])
 const b=task('b',[goal('1',['b'])])
 const plan=objectives=>raidPlan([a,b,task('closed',[goal('1',['z'])])],id=>id==='closed'?'done':'active',{objectives})
 assert.deepEqual(plan([]).groups.map(m=>[m.key,m.brief?.rows.map(r=>r.goals.length)??m.tasks.map(()=>1)]),[['b',[1,1]],['c',[2]],[anywhere,[1]]])
 assert.deepEqual(plan(['a:1']).groups.map(m=>[m.key,m.tasks.length]),[['b',1],['c',1],[anywhere,1]])
 assert.deepEqual(plan(['a:1','a:2','a:4']).review,new Set([a.id]))
})
test('keys are reusable and consumables add across tasks without charging for alternatives or turn-ins',()=>{
 const tasks=['a','b'].map(id=>task(id,[goal('1',['m'],{type:'mark',markerItem:'ms',count:id==='a'?1:2,keys:['office']}),
  goal('2',['m'],{type:'plantItem',itemIds:['red','blue'],items:['r','b']}),
  goal('3',['m'],{type:'giveItem',itemIds:['red']}),goal('4',['m'],{type:'shoot',wearing:[[{id:'cap'}]]})]))
 const gear=supplies(raidPlan(tasks,active,{objectives:[]}).groups[0].brief)
 assert.equal(gear.keys.size,1)
 assert.deepEqual(gear.items.map(x=>[x.ids,x.count]),[[['ms'],3],[['red','blue'],2]])
 assert.equal(gear.gear.length,2)
})
test('no transit inferred from map count, mixed exit statuses, other actions or ambiguous dependencies',()=>{
 const texts=['使用转移功能从森林转移到海关','Use the transit from Woods to Customs']
 const g=goal('a',['woods','customs'],{type:'extract'})
 assert.equal(transitEdge(g,texts,[]).source,'text')
 assert.equal(transitEdge(g,[],[]),undefined)
 assert.equal(transitEdge({...g,type:'visit'},texts,[]),undefined)
 assert.equal(transitEdge({...g,exitStatus:['marathon Name','ExpBonusSurvived']},texts,[]),undefined)
 assert.equal(transitEdge(g,[texts[0],texts[1].replace('Customs','Interchange')],[]),undefined)
 const a={from:'a',to:'b'},b={from:'b',to:'c'}
 assert.deepEqual(uniqueChain([b,a]),['a','b','c'])
 for(const edge of [{from:'a',to:'c'},{from:'c',to:'a'},{from:'d',to:'e'}])assert.equal(uniqueChain([a,b,edge]),undefined)
})
for(const [mode,n,chains] of [['pve',20,13],['regular',23,15],['pvp-season',20,13]]){
 test(mode+' transit chains and mismatched destinations survive offline serialization',()=>{
  const {tasks}=JSON.parse(gunzipSync(readFileSync('public/catalog/'+mode+'.pack')))
  const expected=structuredClone(tasks)
  compileTransits(tasks)
  assert.deepEqual(tasks,expected)
  const routes=tasks.filter(t=>t.transitChain)
  assert.equal(routes.length,chains)
  const edges=tasks.flatMap(t=>t.goals.filter(g=>g.transit))
  assert.equal(edges.length,n)
  assert.ok(edges.every(g=>g.type==='extract'&&g.transit.pointIds.length))
  const conflict=routes.find(t=>t.name==='街区之下').goals.find(g=>g.transit).transit
  assert.equal(conflict.to,'the-lab')
  assert.equal(conflict.pointTarget,'the-lab-dark')
  assert.equal(conflict.sameRaid,true)
  const marathon=routes.find(t=>t.transitChain.length===4)
  assert.deepEqual(marathon.transitChain,['customs','reserve','woods','lighthouse'])
  assert.ok(!marathon.goals.some(g=>g.transit?.sameRaid))
  const {groups}=raidPlan([marathon],active,{objectives:[]})
  assert.deepEqual(groups.map(g=>[g.key,g.tasks.length,g.brief?.departures.length]),[[transit,1,undefined],['customs',0,1]])
 })
}

test('objective items navigate in place of the duplicate materials section',()=>{
 const ui=readFileSync('ui/Tasks.tsx','utf8')
 assert.doesNotMatch(ui,/物品需求|className="material"/)
 assert.match(ui,/<GoalText goal=\{g\} .*show=\{props.showItem\}/)
 assert.match(ui,/onClick=\{\(\)=>show\(\{id,name,kind\}\)\}/)
 assert.match(ui,/goal\.fir&&<FirBadge/)
 for(const mode of ['pve','regular','pvp-season']){
  const {tasks}=JSON.parse(gunzipSync(readFileSync('public/catalog/'+mode+'.pack')))
  for(const {goals} of tasks)for(const g of goals){
   assert.equal(g.items.length,g.itemIds.length)
   assert.ok(g.itemIds.every(Boolean))
  }
 }
})

test('task filters count IDs before grouped projection and preserve exact selection',()=>{
 const t={...task('both',[goal('1',['factory','night-factory']),goal('2',['ground-zero-21'])]),name:'Match',trader:'Dealer'}
 const by=mode=>taskJournal([t,t],active,{objectives:[]},clean,mode)
 const j=by('map')
 assert.equal(j.counts.active,1)
 assert.deepEqual(j.groups.map(g=>g.key),['factory','ground-zero'])
 assert.equal(j.groups[0].brief.rows[0].goals.length,1)
 const sel={key:'ground-zero',id:'both'}
 assert.deepEqual(resolveSelection(j.groups,sel,false),sel)
 for(const mode of ['trader','flat']){
  const groups=by(mode).groups
  assert.equal(groups.length,1)
  assert.equal(resolveSelection(groups,sel,false).id,t.id)
 }
 assert.deepEqual(resolveSelection([],sel,true),{key:'',id:''})
 assert.equal(taskJournal([t],active,{objectives:[]},{...clean,maps:['factory']},'map').groups.length,1)
})
test('key evidence is keyed by item, completed objective does not revive from task summary',()=>{
 const data=JSON.parse(gunzipSync(readFileSync('public/catalog/pve.pack')))
 const t=data.tasks.find(t=>t.name==='敲诈者')
 const key='593962ca86f774068014d9af'
 const another={...t,id:'second',goals:[...t.goals,goal('stay',['customs'])]}
 const kit=objectives=>supplies(raidPlan([t,another],active,{objectives}).groups.find(g=>g.key==='customs').brief)
 assert.equal(kit([]).keys.size,1)
 assert.equal(kit([]).keys.get(key).label,'未知钥匙')
 const g=t.goals.find(g=>g.requiredKeys)
 assert.equal(kit([t.id+':'+g.id,'second:'+g.id]).keys.size,0)
})
test('mapped turn-ins survive, no stray scope, shared slots and semantic colors',()=>{
 for(const [mode,n] of [['pve',4],['regular',4],['pvp-season',3]]){
  const {tasks}=JSON.parse(gunzipSync(readFileSync('public/catalog/'+mode+'.pack')))
  const mapped=tasks.flatMap(t=>t.goals.filter(g=>g.type==='giveQuestItem'&&g.maps.length))
  assert.equal(mapped.length,n)
  const groups=raidPlan(tasks,active,{objectives:[]}).groups
  for(const goal of mapped)assert.ok(groups.some(g=>g.brief?.rows.some(r=>r.goals.includes(goal))))
 }
 for(const file of ['tasks','wiki','item-slot'])assert.doesNotMatch(readFileSync('ui/'+file+'.css','utf8'),/#[a-f0-9]{3,8}\b|·/i)
 for(const file of ['Hideout','Tasks','RaidBrief'])assert.match(readFileSync('ui/'+file+'.tsx','utf8'),/<ItemSlot /)
 assert.doesNotMatch(readFileSync('ui/Tasks.tsx','utf8'),/planPills|switchScope|back-brief|tasks\[0\]/)
})

test('last goal moves active task to review, completed status remains evidence only',()=>{
 const a=task('a',[goal('1',['factory']),goal('2',[],{optional:true})])
 const j=raidPlan([a],active,{objectives:['a:1']})
 assert.deepEqual(j.groups.map(g=>g.key),[anywhere])
 assert.ok(j.review.has('a'))
 assert.equal(j.counts.active,1)
 assert.equal(j.counts.ended,0)
})
test('map title and fold handle do not share a selection callback, tasks have one preview root',()=>{
 const ui=readFileSync('ui/Tasks.tsx','utf8'),brief=readFileSync('ui/RaidBrief.tsx','utf8')
 assert.equal(ui.match(/<ItemHoverCard /g).length,1)
 assert.match(brief,/aria-expanded=\{open\} aria-label=\{title\} onClick=\{toggle\}/)
 assert.match(brief,/selected&&selection.id===t.id/)
 assert.ok(brief.indexOf('openBriefMap')<brief.indexOf('raidColumns'))
})

test('map loadout merges per task and removes only checked supplies, including alternatives',()=>{
 const mark=(id,count)=>goal(id,['m'],{type:'mark',markerItem:'tracker',count})
 const a={...task('a',[mark('1',1),mark('2',2),goal('3',['m'],{type:'useItem',useAny:['blue','red']})]),name:'First'}
 const b={...task('b',[mark('1',4),goal('3',['m'],{type:'useItem',useAny:['red','blue']})]),name:'Second'}
 const bag=objectives=>supplies(raidPlan([a,b],active,{objectives}).groups[0].brief).items
 const [markers,choice]=bag([])
 assert.equal(markers.count,7)
 assert.deepEqual([...markers.sources.values()].map(({name,count})=>({name,count})),[{name:'First',count:3},{name:'Second',count:4}])
 assert.equal(choice.count,2)
 assert.equal(choice.sources.size,2)
 const remaining=bag(['a:1','a:2','b:3'])
 assert.deepEqual(remaining.map(r=>[r.count,...r.sources.keys()]),[[1,'a'],[4,'b']])
})

test('every catalog maps mandatory markers, planted items, on-site handoffs, usable items and keys to their task',()=>{
 for(const mode of ['pve','regular','pvp-season']){
  const {tasks}=JSON.parse(gunzipSync(readFileSync('public/catalog/'+mode+'.pack')))
  for(const t of tasks){
   if(t.goals.some(g=>!g.optional&&g.transit))continue
   for(const {brief} of raidPlan([t],active,{objectives:[]}).groups){
    if(!brief)continue
    const kit=supplies(brief)
    for(const {goals} of brief.rows)for(const g of goals){
     for(const id of g.requiredKeys?.flat()??[])assert.ok(kit.keys.get(id)?.sources.has(t.name))
     const ids=g.type==='mark'?[g.markerItem]:g.type==='useItem'?g.useAny:
      ['plantItem','plantQuestItem','giveQuestItem'].includes(g.type)?g.itemIds:[]
     for(const id of ids)assert.ok(kit.items.some(row=>row.ids.includes(id)&&row.sources.has(t.id)),t.name+' / '+id)
    }
   }
  }
  const chain=tasks.find(t=>t.name==='愿者上钩')
  const customs=raidPlan([chain],active,{objectives:[]}).groups.find(g=>g.key==='customs')
  const [gold]=supplies(customs.brief).items
  assert.equal(gold.count,3)
  assert.deepEqual([...gold.sources.values()],[{taskId:chain.id,name:chain.name,count:3,goals:[{goalId:customs.brief.rows[0].goals[0].id,count:3}]}])
 }
})

test('map header uses only map name, kit labels and spaced hover actions are bilingual',()=>{
 const brief=readFileSync('ui/RaidBrief.tsx','utf8')
 assert.match(brief,/<h1>\{place\(group.key\)\}<\/h1>/)
 assert.doesNotMatch(brief,/出征汇总|Raid brief|本局必带备品|Raid loadout/i)
 for(const text of ['需携带物品','Items to Bring','普通物品（背包）','Regular Items (Bag)','任务物品栏','Task Inventory','若已转存任务仓库','Gear Restrictions'])assert.ok(brief.includes(text))
 assert.match(readFileSync('ui/components/ui/controls.css','utf8'),/cn-button-size-sm\{padding:5px 10px;gap:5px/)
 assert.match(readFileSync('ui/ItemHoverCard.tsx','utf8'),/part.sources.map/)
})

test('quest inventory identity is explicit across all three catalogs',()=>{
 const pack=k=>JSON.parse(gunzipSync(readFileSync('public/catalog/'+k+'.pack')))
 const regular=new Set(pack('shared').items.map(i=>i.id))
 for(const mode of ['pve','regular','pvp-season']){
  const {tasks}=pack(mode)
  const all=tasks.flatMap(t=>t.goals)
  const special=all.filter(g=>/^(find|plant|give)QuestItem$/.test(g.type))
  assert.ok(special.length>200)
  for(const g of special){
   assert.equal(itemKind(g),'quest')
   assert.deepEqual(g.itemIds,[g.questItem])
   assert.ok(!regular.has(g.questItem))
  }
  for(const g of all.filter(g=>!g.questItem))assert.equal(itemKind(g),'regular')
  const t=tasks.find(t=>t.name==='同好俱乐部')
  const bag=objectives=>supplies(raidPlan([t],active,{objectives}).groups.find(g=>g.key==='customs').brief).items
  const find=t.goals.find(g=>g.type==='findQuestItem'&&g.maps.includes('customs'))
  const picked=bag([]).filter(r=>r.inMapPickup)
  assert.deepEqual(picked.map(r=>r.ids),[[find.questItem]])
  assert.deepEqual(picked[0].pin,{taskId:t.id,goalId:find.id})
  assert.ok(bag([]).some(r=>r.kind==='regular'&&!r.inMapPickup))
  const after=bag([t.id+':'+find.id]).find(r=>r.ids.includes(find.questItem))
  assert.equal(after.inMapPickup,false)
  assert.equal(after.pin.goalId,t.goals.find(g=>g.type==='plantQuestItem'&&g.questItem===find.questItem).id)
  const courier=tasks.find(t=>t.name==='往事速递')
  const factory=raidPlan([courier],active,{objectives:[]}).groups.find(g=>g.key==='factory')
  const [folder]=supplies(factory.brief).items
  assert.equal(folder.kind,'quest')
  assert.equal(folder.inMapPickup,false)
  assert.equal(folder.count,1)
 }
})
test('same label, even reused ID, stays separate by inventory, pickups require same task, item and map',()=>{
 const plant=(id,q)=>goal(id,['factory'],{type:q?'plantQuestItem':'plantItem',itemIds:['x'],items:['A'],fir:true,questItem:q})
 const find=goal('find',['night-factory'],{type:'findQuestItem',questItem:'x'})
 const t=task('a',[plant('p1','x'),plant('p2','x'),plant('r'),goal('r2',['factory'],{type:'plantItem',items:['A'],itemIds:['y']})])
 const rows=supplies(raidPlan([t,task('b',[find])],active,{objectives:[]}).groups[0].brief).items
 assert.deepEqual(rows.map(r=>[r.kind,r.count,r.inMapPickup]),[['quest',2,false],['regular',1,false],['regular',1,false]])
 assert.deepEqual(rows[0].sources.get('a').goals,[{goalId:'p1',count:1},{goalId:'p2',count:1}])
 assert.equal(pendingPickup([find],t.goals[0],'factory'),find)
 assert.equal(pendingPickup([find],t.goals[0],'customs'),undefined)
 assert.equal(pendingPickup([find],plant('test','z'),'factory'),undefined)
 assert.equal(pendingPickup([find],plant('test'),'factory'),undefined)
})
test('task hover separates no-trade details from quotes and uses goal-specific map pins',()=>{
 const popup=readFileSync('ui/ItemHoverCard.tsx','utf8')
 assert.match(popup,/part.kind==='quest'\?<div className="ipQuest">/)
 for(const v of ['Task Inventory / Not tradable','任务物品栏 / 不可交易','Found on map','本图获取'])assert.ok(popup.includes(v))
 assert.match(readFileSync('ui/Items.tsx','utf8'),/externalSelection=\{!!special&&!current\}/)
 assert.match(readFileSync('ui/LootCommandExplorer.tsx','utf8'),/idx<0&&!modal&&!externalSelection/)
 assert.match(readFileSync('ui/main.tsx','utf8'),/g.task===pin.taskId&&g.objectives.includes\(pin.goalId\)/)
 for(const f of ['item-slot','item-hover','tasks'])assert.doesNotMatch(readFileSync('ui/'+f+'.css','utf8'),/#[a-f0-9]{3,8}\b|·/i)
})

test('only positive raid requirements use a badge and inline hover targets have horizontal space',()=>{
 const readUi=file=>readFileSync('ui/'+file,'utf8')
 const ui=readUi('Tasks.tsx')
 assert.doesNotMatch(ui,/(?:goal|g)\.fir\s*===?\s*false|无需战局内找到/)
 assert.doesNotMatch(readUi('en.json'),/无需战局内找到|Found in Raid not required/)
 assert.match(ui,/goal\.fir&&<FirBadge\/>/)
 assert.match(readUi('FirBadge.tsx'),/Found in Raid':'战局内找到/)
 assert.match(readUi('item-slot.css'),/\.itemSlot\.inlineSlot\{[^}]*padding:5px 8px/)
 assert.match(readUi('tasks.css'),/\.goalScroll \.inlineSlot\{[^}]*height:36px;padding-block:2px/)
})

test('objective map chips compare mode sets, ignoring order and repeated IDs',()=>{
 const hint=(task,goal,text='')=>goalMapHint(task,goal,text,false)
 assert.equal(hint(['customs'],['customs']),'')
 assert.equal(hint(['woods','factory'],['factory','woods','factory']),'')
 assert.equal(hint(['customs'],[]),'')
 assert.equal(hint(['factory','night-factory'],['night-factory'],'在工厂安装'),'夜间工厂')
 assert.equal(hint(['factory','night-factory'],['factory'],'在工厂安装'),'工厂（日）')
 assert.equal(hint(['ground-zero','ground-zero-21'],['ground-zero'],'在中心区撤离'),'中心区（常规）')
 assert.equal(hint(['the-lab','the-lab-dark'],['the-lab-dark'],'进入实验室'),'实验室（暗场）')
 assert.equal(hint(['the-lab','the-lab-dark'],['the-lab'],'进入实验室'),'实验室（常规）')
})
test('the whole narrowed set is retained unless every localized map name is present',()=>{
 const task=['factory','woods','customs'],goal=['woods','customs']
 assert.equal(goalMapHint(task,goal,'在海关和森林',false),'')
 assert.equal(goalMapHint(task,goal,'在森林',false),'森林、海关')
 assert.equal(goalMapHint(task,goal,'Customs and WOODS',true),'')
 assert.equal(goalMapHint(task,goal,'Customs and Woodsman',true),'Woods, Customs')
 assert.equal(goalMapHint(['the-lab','the-labyrinth'],['the-lab'],'Enter The Labyrinth',true),'The Lab')
})
test('checkpoint objectives and the two propane drops retain the missing location inline',()=>{
 const {tasks}=JSON.parse(gunzipSync(readFileSync('public/catalog/pve.pack')))
 function hints(name,en){
  const t=tasks.find(t=>t.name===name)
  return t.goals.map(g=>goalMapHint(t.maps,g.maps,description(g.id,en),en))
 }
 for(const en of [false,true]){
  const customs=en?'Customs':'海关'
  assert.deepEqual(hints('同好俱乐部',en),['','',customs,customs,'','','','',''])
  assert.deepEqual(hints('口干舌燥 - 送货服务',en),['','',en?'Woods':'森林',customs])
 }
 const ui=readFileSync('ui/Tasks.tsx','utf8')
 assert.doesNotMatch(ui,/g\.maps\.length>0&&<p>/)
 assert.match(ui,/!names\.length&&badge/)
 assert.match(ui,/className="goalAttachment"[\s\S]*?<\/details>}\{badge}/)
})

test('kit quantities share the full-width preview button, keys omit the quantity',()=>{
 const ui=readFileSync('ui/RaidBrief.tsx','utf8')
 const slot=readFileSync('ui/ItemSlot.tsx','utf8')
 const css=readFileSync('ui/tasks.css','utf8')
 assert.match(ui,/showCount=\{count!==undefined\}/)
 assert.match(ui,/supply\(id,labels\[i\],context,count\)/)
 assert.match(ui,/supply\(id,name,\{sources:/)
 assert.doesNotMatch(ui,/<b>×\{count\}/)
 assert.match(slot,/<ItemHoverTrigger [\s\S]*?<button [\s\S]*?showCount&&<b aria-hidden="true">×\{count\}<\/b>[\s\S]*?<\/button>/)
 assert.match(css,/\.kitList \.inlineSlot\{display:flex;width:calc\(100% \+ 16px\)/)
 assert.match(css,/\.kitList \.inlineSlot,[^{]+\{margin-inline:-8px/)
})
