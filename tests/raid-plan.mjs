import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {raidPlan,supplies,anywhere} from '../ui/raid-plan.ts'
import {compileTransits,transitEdge,uniqueChain} from '../scripts/transits.ts'

const active=()=> 'active'
const task=(id,goals)=>({id,goals,maps:['old'],keys:[]})
const goal=(id,maps,extra={})=>({id,maps,type:'visit',keys:[],...extra})
test('briefing uses required goals only, one row per task and map, checks remove only the matching map',()=>{
 const a=task('a',[goal('1',['b','b','c'],{zones:[{},{}]}),goal('2',['c']),goal('3',['z'],{optional:true}),goal('4',[])])
 const b=task('b',[goal('1',['b'])])
 const plan=objectives=>raidPlan([a,b,task('closed',[goal('1',['z'])])],id=>id==='closed'?'done':'active',{objectives})
 assert.deepEqual(plan([]).groups.map(m=>[m.key,m.rows.map(r=>r.goals.length)]),[['b',[1,1]],['c',[2]],[anywhere,[1]]])
 assert.deepEqual(plan(['a:1']).groups.map(m=>[m.key,m.rows.length]),[['b',1],['c',1],[anywhere,1]])
 assert.deepEqual(plan(['a:1','a:2','a:4']).review,[a])
})
test('keys are reusable and consumables add across tasks without charging for alternatives or turn-ins',()=>{
 const tasks=['a','b'].map(id=>task(id,[goal('1',['m'],{type:'mark',markerItem:'ms',count:id==='a'?1:2,keys:['office']}),
  goal('2',['m'],{type:'plantItem',itemIds:['red','blue'],items:['r','b']}),
  goal('3',['m'],{type:'giveItem',itemIds:['red']}),goal('4',['m'],{type:'shoot',wearing:[[{id:'cap'}]]})]))
 const gear=supplies(raidPlan(tasks,active,{objectives:[]}).groups[0])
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
for(const [mode,n,chains] of [['pve',20,13],['regular',21,14],['pvp-season',20,13]]){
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
  assert.deepEqual(groups.map(g=>[g.key,g.rows.length,g.departures.length]),[['customs',0,1]])
 })
}

test('objective items navigate in place of the duplicate materials section',()=>{
 const ui=readFileSync('ui/Tasks.tsx','utf8')
 assert.doesNotMatch(ui,/物品需求|className="material"/)
 assert.match(ui,/<GoalText goal=\{g\} .*show=\{props.showItem\}/)
 assert.match(ui,/onClick=\{\(\)=>show\(\{id,name\}\)\}/)
 assert.match(ui,/g\.fir&&<FirBadge/)
 for(const mode of ['pve','regular','pvp-season']){
  const {tasks}=JSON.parse(gunzipSync(readFileSync('public/catalog/'+mode+'.pack')))
  for(const {goals} of tasks)for(const g of goals){
   assert.equal(g.items.length,g.itemIds.length)
   assert.ok(g.itemIds.every(Boolean))
  }
 }
})
