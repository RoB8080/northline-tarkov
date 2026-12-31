import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {tasksFrom} from '../scripts/sync.ts'
import {resolveProgress,relationships,accepts,unlockDelay} from '../ui/relations.ts'
import {layout,indexTasks,stage,condition,stageLabel,stageGroup,stageFilters,filtered,clean,matches,journalRows} from '../ui/questGraph.ts'
import {project} from '../ui/advance.ts'
import {balance,recipeGate} from '../ui/item-index.ts'

const read=mode=>JSON.parse(gunzipSync(readFileSync('public/catalog/'+mode+'.pack'))).tasks
const pve=read('pve')
const byName=name=>pve.find(t=>t.name===name)
const rule=(id,...status)=>({id,status:status.length?status:['complete']})
const task=(id,parents=[],failsOn=[])=>({id,name:id,trader:'Skier',maps:[],level:1,parents,failsOn})
const resolve=(tasks,done=[],failed=[],active=[],manual={})=>resolveProgress(tasks,{done,failed,active},manual)
const [a,b,c,d,e]=['化学品 - 3','化学品 - 4','大客户','出于好奇','收买人心'].map(byName)

test('mode snapshots preserve directed failure conditions, including non-task and retry flags',()=>{
 for(const [mode,edges,retry,other] of [['pve',37,20,18],['regular',35,16,13],['pvp-season',31,18,16]]){
  const tasks=read(mode),ids=new Set(tasks.map(t=>t.id))
  assert.equal(tasks.flatMap(t=>t.failsOn).length,edges)
  assert.equal(tasks.filter(t=>t.restartable).length,retry)
  assert.equal(tasks.filter(t=>t.hasOtherFail).length,other)
  for(const t of tasks){
   assert.notEqual(t.restartable,false)
   assert.notEqual(t.hasOtherFail,false)
   for(const r of [...t.parents,...t.failsOn]){
    assert.ok(ids.has(r.id))
    assert.ok(r.status.length&&r.status.every(s=>['complete','active','failed'].includes(s)))
   }
  }
 }
})

test('a complete conflict triangle is parallel, with one incoming gate and a failed-only follow-up',()=>{
 const index=indexTasks(pve)
 assert.deepEqual(new Set(index.choices.get(b.id)),new Set([b,c,d]))
 const open=resolve(pve,[a.id],[],[b.id])
 assert.deepEqual([b,c,d,e].map(t=>stage(t,open.get)),['active','available','available','locked'])
 const win=resolve(pve,[b.id])
 assert.deepEqual([c,d,e].map(t=>stage(t,win.get)),['impossible','impossible','impossible'])
 const settled=resolve(pve,[a.id,d.id],[b.id,c.id])
 assert.deepEqual([b,c,d,e].map(t=>stage(t,settled.get)),['branchSettled','branchSettled','done','available'])
 assert.equal(settled.evidence.get(b.id),'failed')
 assert.equal(settled.winner.get(b.id),d)
 assert.equal(stage(e,resolve(pve,[d.id]).get),'locked')
 const graph=project(index,settled.get,false,false,undefined,{match:new Set([b.id])}).graph
 assert.deepEqual(new Set(graph.cells.keys()),new Set([a,b,c,d,e].map(t=>t.id)))
 assert.equal(graph.frames.length,1)
 assert.equal(new Set(graph.frames[0].members.map(v=>v.x)).size,1)
 assert.deepEqual(graph.edges.map(x=>x.status.join()).sort(),['complete','failed'])
 const goal=project(index,settled.get,false,false,e.id)
 assert.equal(goal.summary.remaining,0)
 assert.equal(goal.graph.cells.size,1)
})

test('same title and reciprocal pairs in a non-clique do not imply group membership even after filtering',()=>{
 const hub=byName('识时务者为俊杰'),arms=pve.filter(t=>t.name==='独立的代价')
 assert.equal(arms.length,2)
 const {conflicts,groups}=relationships(pve)
 assert.deepEqual(new Set(conflicts.get(hub.id)),new Set(arms))
 assert.ok([hub,...arms].every(t=>!groups.has(t.id)))
 const projected=layout([hub,arms[0]],'all',false,undefined,{groups})
 assert.equal(projected.frames.length,0)
 const state=resolve(pve,[arms[0].id],[hub.id])
 assert.equal(state.get(hub.id),'failed')
 assert.notEqual(state.get(arms[1].id),'branchSettled')
})

test('one-way failure never implies reciprocity, and observing no failure does not prove one',()=>{
 const x=task('x'),y=task('y',[],[rule('x')]),z=task('z',[rule('y','failed')])
 const p=resolve([x,y,z],['x'])
 assert.equal(p.groups.size,0)
 assert.deepEqual(p.conflicts.get('x'),[y])
 assert.equal(p.get('y'),'impossible')
 assert.equal(stage(z,p.get),'locked')
 assert.equal(resolve([x,y,z],['y']).get('x'),'pending')
 assert.equal(stage(z,resolve([x,y,z],['x'],['y']).get),'available')
})

test('reverse propagation uses all and only pure complete edges and records direct provenance per save',()=>{
 const tasks=[task('root'),task('mid',[rule('root')]),task('parallel'),task('failed'),task('or'),task('other'),
  task('last',[rule('mid'),rule('parallel','active'),rule('failed','failed'),rule('or','failed','complete'),rule('other')])]
 const p=resolve(tasks,['last'])
 assert.deepEqual([...p.sources.keys()].sort(),['mid','other','root'])
 assert.equal(p.sources.get('mid')[0].id,'last')
 assert.equal(p.sources.get('root')[0].id,'mid')
 assert.equal(p.get('root'),'inferredDone')
 assert.equal(p.evidence.has('root'),false)
 assert.equal(resolve(tasks).get('root'),'pending')
 for(const state of [resolve(tasks,['last'],['mid']),resolve(tasks,['last'],[],['mid']),resolve(tasks,['last'],[],[],{mid:'pending'})])
  assert.equal(state.get('root'),'pending')
 assert.equal(resolve(tasks,['last'],['mid']).get('mid'),'failed')
 assert.equal(resolve(tasks,[],[],[],{last:'done'}).get('root'),'inferredDone')
 assert.equal(resolve(pve,[b.id]).sources.get(a.id)[0],b)
})

test('OR inside a gate, AND between gates, retries keep future choices possible',()=>{
 const x=task('x'),y=task('y'),z=task('z',[rule('x','failed','active'),rule('y')])
 assert.equal(accepts(rule('x','active'),'done'),false)
 assert.equal(accepts(rule('x','failed'),'branchSettled'),true)
 assert.equal(accepts(rule('y'),'inferredDone'),true)
 assert.equal(stage(z,resolve([x,y,z],[],['x']).get),'locked')
 assert.equal(stage(z,resolve([x,y,z],['y'],['x']).get),'available')
 assert.equal(stage(z,resolve([x,y,z],['y','x']).get),'impossible')
 assert.equal(stage(z,resolve([{...x,restartable:true},y,z],['y','x']).get),'locked')
})

test('inactive alternative branches cannot add item debt, inferred completions satisfy recipe gates',()=>{
 const ids=['branchSettled','impossible','inferredDone','active']
 const data={rows:[],quests:ids.map(taskId=>({taskId,itemIds:['a'],give:{id:taskId},count:1,consumeCount:1}))}
 const row=balance(data,{},v=>v,[],new Set(ids)).get('a')
 assert.equal(row.total,1)
 assert.equal(row.tasks.length,2)
 assert.equal(recipeGate({task:'inferredDone',owner:'s',level:1},{},{s:1},v=>v).missingTask,false)
})

test('focus ranks active components first, filters by gate and collapses unrelated components before layout',()=>{
 const tasks=[task('start'),task('child',[rule('start')]),task('solo'),{...task('high'),level:31},task('later',[rule('high')]),
  {...task('merchant'),gates:[{trader:'Skier',type:'level',value:3,op:'>='}]},task('late',[rule('merchant')]),task('live'),task('next',[rule('live')])]
 const base=indexTasks(tasks),get=resolve(tasks,[],[],['live']).get
 const render=options=>project(base,get,false,false,undefined,options).graph
 const focus=render({levels:{pmc:10,ll:{Skier:1}}})
 assert.deepEqual([...focus.cells.keys()].sort(),['child','live','next','start'])
 assert.equal(focus.cells.get('live').component,0)
 assert.ok(render({all:true}).cells.has('high'))
 assert.ok(project(base,()=> 'pending',false,false,undefined,{levels:{pmc:40,ll:{Skier:3}}}).graph.cells.has('merchant'))
 assert.deepEqual([...render({match:new Set(['late'])}).cells.keys()].sort(),['late','merchant'])
 assert.equal(render({match:new Set()}).cells.size,0)
})

test('all mode packs retain logical conditions independently from graph edges',()=>{
 for(const [mode,failCount,failedTasks,other,targets,delayed] of [
  ['pve',61,43,180,10,13],['regular',48,36,180,9,10],['pvp-season',53,38,181,7,13]
 ]){
  const tasks=read(mode),ids=new Set(tasks.map(t=>t.id))
  assert.equal(tasks.flatMap(t=>t.failConditions??[]).length,failCount)
  assert.equal(tasks.filter(t=>t.failConditions?.length).length,failedTasks)
  assert.equal(tasks.flatMap(t=>t.otherRequirements??[]).length,other)
  assert.equal(tasks.filter(t=>unlockDelay(t,false)).length,delayed)
  const goals=tasks.flatMap(t=>t.goals).filter(g=>g.type==='taskStatus')
  assert.equal(goals.length,targets)
  assert.ok(goals.every(g=>ids.has(g.task)&&g.status.length))
  for(const t of tasks){
   const rules=t.failConditions??[]
   assert.deepEqual(t.failsOn,rules.filter(r=>r.type==='taskStatus').map(r=>({id:r.task,status:r.status})))
   assert.equal(!!t.hasOtherFail,rules.some(r=>r.type!=='taskStatus'))
   assert.ok(rules.every(r=>r.id&&r.type))
  }
  assert.ok(tasks.some(t=>t.finishRewards?.craftUnlock?.length))
  assert.ok(tasks.some(t=>t.finishRewards?.traderStanding?.length))
 }
})

test('sync preserves rule IDs, parent delay, objective predicates and nested unlock outcomes',()=>{
 const cond={id:'trigger',type:'taskStatus',task:'q',status:['failed','active']}
 const objective={...cond,optional:false,maps:['m'],requiredKeys:[['key1','key2']],value:0}
 const extra={type:'globalVariable',id:'g',compareMethod:'>=',value:0}
 const effects={locationUnlock:['location'],traderStanding:[{trader:'owner',standing:-0.12}]}
 const row={id:'demo',trader:'owner',taskRequirements:[{task:'q',status:['complete'],delaySec:30}],
  objectives:[objective],otherRequirements:[extra],requiredPrestige:'prestige',restartable:true,
  failConditions:[cond,{id:'condition',type:'shoot',bodyParts:['head'],wearing:[['armor']]}],
  startRewards:{traderUnlock:['t']},finishRewards:{offerUnlock:[{item:'i'}]},failureOutcome:effects}
 const sync=()=>tasksFrom({tasks:[row],itemNames:{}},[{id:'m',normalizedName:'alias'}]).tasks[0]
 const result=sync()
 assert.deepEqual(result.parents,[{id:'q',status:['complete'],delaySec:30}])
 for(const k of ['failConditions','restartable','otherRequirements','requiredPrestige','startRewards','finishRewards','failureOutcome'])assert.deepEqual(result[k],row[k])
 assert.deepEqual(result.failsOn,[{id:'q',status:cond.status}])
 const goal=result.goals[0]
 assert.equal(goal.id,'trigger')
 assert.equal(goal.task,'q')
 assert.deepEqual(goal.status,cond.status)
 assert.deepEqual(goal.mapIds,['m'])
 assert.deepEqual(goal.maps,['alias'])
 assert.deepEqual(goal.requiredKeys,objective.requiredKeys)
 assert.equal(goal.value,0)
 assert.equal(goal.optional,false)
 row.objectives=[{...objective,status:[]}]
 assert.throws(sync,/taskStatus/)
})

test('delay hints retain seconds and ranges without inventing elapsed time',()=>{
 assert.equal(condition(['active'],true),'active quest')
 assert.equal(condition(['complete','failed'],true),'completed or failed quest')
 assert.equal(unlockDelay({},true),'')
 assert.equal(unlockDelay({availableDelaySecondsMin:5,availableDelaySecondsMax:5},false),'满足前置条件后 5 秒解锁')
 assert.equal(unlockDelay({availableDelaySecondsMin:1800,availableDelaySecondsMax:2100},true),'Unlocks 30–35 min after requirements are met')
 assert.equal(unlockDelay({availableDelaySecondsMin:36000},false),'满足前置条件后 10 小时解锁')
})

test('four player filters partition exact stages without changing failure evidence',()=>{
 assert.deepEqual(stageFilters,['active','available','locked','ended'])
 assert.deepEqual(clean.stages,['active','available'])
 const rows=['active','available','locked','done','inferredDone','branchSettled','impossible','failed','retry'].map(id=>({
  ...task(id,id==='locked'?[rule('missing')]:[]),restartable:id==='retry'||id==='branchSettled'
 }))
 const get=id=>id==='retry'?'failed':['locked','available','missing'].includes(id)?'pending':id
 const {list,counts}=journalRows(rows,clean,get)
 assert.deepEqual(list.map(t=>t.id),['active','available','retry'])
 assert.deepEqual(counts,{active:1,available:2,locked:1,ended:5})
 const ended=journalRows(rows,{...clean,stages:['ended']},get)
 assert.deepEqual(ended.list.map(t=>stageLabel(t,ended.stagesById.get(t.id))),['已完成','推导完成','分支已结算','已失效分支','已失败'])
 assert.equal(stageLabel(rows.at(-1),stage(rows.at(-1),get)),'可重接')
 assert.equal(stage(rows.at(-1),get),'failed')
 assert.equal(stageGroup(rows.at(-1),'failed'),'available')
 assert.ok(!filtered({...clean,stages:['available','active']}))
 assert.ok(filtered({...clean,stages:[]}))
})

test('search bypasses only the four stage filters and clearing restores the same user selection',()=>{
 const {get}=resolve(pve,[a.id,d.id],[b.id,c.id])
 const stages=Object.freeze(['locked'])
 const query={...clean,term:'  '+b.name+'  ',stages}
 assert.ok(matches(b,query,get))
 assert.equal(matches(b,{...query,term:' '},get),false)
 assert.equal(matches(b,{...query,traders:['other']},get),false)
 assert.equal(matches(b,{...query,maps:['elsewhere']},get),false)
 assert.ok(matches(b,{...query,term:b.id.toUpperCase(),stages:[]},get))
 const result=journalRows(pve,query,get)
 assert.deepEqual(result.list,[b])
 assert.equal(result.counts.ended,1)
 assert.equal(result.stagesById.get(b.id),'branchSettled')
 assert.deepEqual(query.stages,['locked'])
 assert.ok(!journalRows(pve,{...query,term:''},get).list.includes(b))
 const graph=project(indexTasks(pve),get,false,false,undefined,{match:new Set(result.list.map(t=>t.id))}).graph
 assert.ok(graph.cells.has(b.id))
 assert.equal(stage(graph.cells.get(b.id).task,get),'branchSettled')
})

test('a restartable failure can be found in all available chains and still opens failed-only children',()=>{
 const retry={...task('retry'),restartable:true},child=task('child',[rule('retry')]),recovery=task('alt',[rule('retry','failed')])
 const tasks=[retry,child,recovery],{get}=resolve(tasks,[],['retry'])
 assert.equal(stage(recovery,get),'available')
 assert.ok(project(indexTasks(tasks),get,false,false,undefined,{all:true}).graph.cells.has(retry.id))
})

test('conflict links distinguish homonyms without merging distinct tasks',async()=>{
 const {conflictLabels}=await import('../ui/relations.ts')
 const a={id:'a',name:'Same'},b={id:'b',name:'Same'},c={id:'c',name:'Other'}
 assert.deepEqual(conflictLabels([a,b,c,a]),[{id:'a',label:'Same #1'},{id:'b',label:'Same #2'},{id:'c',label:'Other'}])
})
