import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {resolveProgress,relationships,accepts} from '../ui/relations.ts'
import {layout,indexTasks,stage} from '../ui/questGraph.ts'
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
