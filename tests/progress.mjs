import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {activeMode,emptyProgress,loadProgress,modes,progressKey,updateSlot} from '../ui/profile.ts'
import {balance,shopping} from '../ui/item-index.ts'
test('Session siblings have unique stable key namespaces, including hidden pages',async()=>{
 const {default:ts}=await import('typescript')
 const tree=ts.createSourceFile('main.tsx',readFileSync('ui/main.tsx','utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX)
 const session=tree.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='Session')
 const root=session.body.statements.find(ts.isReturnStatement).expression
 assert.ok(ts.isJsxFragment(root))
 // Only siblings share React's reconciliation map. Do not descend into a panel.
 const keys=new Set()
 function check(node){
  if(ts.isJsxElement(node))node=node.openingElement
  if(!ts.isJsxOpeningElement(node)&&!ts.isJsxSelfClosingElement(node))return ts.forEachChild(node,check)
  const key=node.attributes.properties.find(a=>a.name?.text==='key')?.initializer
  const prefix=key&&(ts.isStringLiteral(key)?key.text:key.expression?.head?.text)
  assert.ok(prefix?.includes(':'),node.tagName.getText()+' needs a page-specific key')
  assert.ok(!keys.has(prefix),'duplicate shell key '+prefix)
  keys.add(prefix)
 }
 root.children.forEach(check)
 assert.ok(keys.has('profile:')&&keys.has('raids:')&&keys.has('tasks:'))
})

const store=values=>({getItem:key=>JSON.stringify(values[key]??null)})
test('both legacy profile sets migrate without cross-filling or reviving a reset',()=>{
 const data={
  'northline.pve.v1':{tasks:{a:'done'},skip:['a/001']},
  'northline.profile.PvE':{side:'BEAR',ll:{Skier:4},pmc:47,standing:-1},
  'northline.hideout.v1.PvE':{generator:2},
  'northline.pvp.v1':{tasks:{a:'active'},skip:[]},
  'northline.profile.PvP':{side:'USEC',pmc:3,ll:{}},
  'northline.hideout.v1.PvP':{generator:1}
 }
 const book=loadProgress(store(data),activeMode('PvP'))
 assert.deepEqual(book.pve,{profile:data['northline.profile.PvE'],state:data['northline.pve.v1'],hideout:{generator:2}})
 assert.deepEqual(book.regular,{profile:data['northline.profile.PvP'],state:data['northline.pvp.v1'],hideout:{generator:1}})
 assert.deepEqual(book['pvp-season'],emptyProgress())
 const saved=updateSlot(book,'regular',emptyProgress)
 const restored=loadProgress(store({...data,[progressKey]:saved}),'regular')
 assert.deepEqual(restored.regular,emptyProgress())
 assert.deepEqual(restored.pve,book.pve)
})
test('one unscoped journal moves only into the active mode',()=>{
 for(const mode of modes){
  assert.equal(activeMode(mode),mode)
  const book=loadProgress(store({'northline.journal.levels.v1':{pmc:60,ll:{Prapor:3}},'northline.journal.v1':{tasks:{a:'active'},skip:[]},'northline.hideout.v1':{gym:1}}),mode)
  assert.equal(book[mode].profile.pmc,60)
  assert.equal(book[mode].state.tasks.a,'active')
  assert.equal(book[mode].hideout.gym,1)
  for(const other of modes.filter(g=>g!==mode))assert.deepEqual(book[other],emptyProgress())
 }
})
test('three separate catalogues use current progress for FIR, global needs and hideout-only shopping',()=>{
 const read=name=>JSON.parse(gunzipSync(readFileSync('public/catalog/'+name+'.pack')))
 const common=read('shared')
 let book=loadProgress(store({}),'pve')
 const max=Object.fromEntries(Object.entries(common.stations).map(([k,s])=>[k,s.levels.at(-1)]))
 book=updateSlot(book,'regular',s=>({...s,hideout:max}))
 for(const mode of modes){
  const data={...common,...read(mode)}
  assert.ok(data.quests.length)
  const ids=new Set(data.tasks.map(t=>t.id))
  for(const q of data.quests)assert.ok(ids.has(q.taskId))
  const stats=balance(data,book[mode].hideout,()=>mode==='pve'?'done':'pending',[],ids)
  const rows=[...stats.values()]
  assert.equal(shopping(stats).length>0,mode!=='regular')
  assert.equal(rows.some(x=>x.total>x.needed),mode!=='pve')
  assert.ok(rows.some(x=>x.fir>0))
  assert.ok(rows.every(x=>x.total>=x.fir))
 }
 const reset=updateSlot(book,'regular',s=>({...s,hideout:{}}))
 assert.deepEqual(reset.regular.hideout,{})
 assert.equal(reset.regular.profile,book.regular.profile)
 assert.equal(reset.regular.state,book.regular.state)
})

import {blank,currentLog,logLabel} from '../ui/log-sync.ts'
test('log evidence never crosses modes or carries over from an older snapshot',()=>{
 const pve={mode:'pve',log:{...blank,done:['a'],events:2,status:'ok'}}
 assert.equal(currentLog(pve,'pve').done[0],'a')
 for(const mode of ['regular','pvp-season'])assert.deepEqual(currentLog(pve,mode),blank)
 assert.deepEqual(currentLog({mode:'pve',log:{...blank,failed:['a']}},'pve').done,[])
 assert.equal(logLabel(pve.log,true),'2 task events')
 assert.equal(logLabel(pve.log,false),'2 条任务事件')
})
test('sync feedback distinguishes missing paths, empty sessions, modes and read errors',()=>{
 const states=['missing','unreadable','empty','noMode','noEvents','error']
 for(const en of [true,false]){
  const labels=states.map(status=>logLabel({...blank,status},en))
  assert.equal(new Set(labels).size,states.length)
  assert.ok(labels.every(s=>/[一-龥]/.test(s)!==en))
  assert.ok(labels[0].includes(en?'Settings':'设置'))
 }
})

import {cardPosition,description,effectiveLog,inlineItemTitle,materials,toggleObjective} from '../ui/objectives.ts'
import {clusterTasks,coversMarker,taskChoices,taskFootprint,taskPoints} from '../ui/task-clusters.ts'
import {hitGrid} from '../ui/overlay-cache.ts'
import {selected} from '../ui/atlas.ts'
test('live map and journal share objective checks in one slot, verified checks cannot be undone',()=>{
 const log={active:['q'],done:[],objectives:['verified'],at:1}
 const goal={task:'q',uid:'q/a',objectives:['first','verified']}
 const book=loadProgress(store({}),'pve')
 const saved=updateSlot(book,'pve',slot=>({...slot,state:toggleObjective(slot.state,log,'first')}))
 const data=loadProgress(store({[progressKey]:saved}),'regular')
 const state=data.pve.state
 assert.deepEqual(state.checked,['first'])
 assert.deepEqual(log.objectives,['verified'])
 assert.equal(toggleObjective(state,log,'verified'),state)
 assert.deepEqual(selected([goal],effectiveLog(log,state.checked),state),[])
 assert.deepEqual(selected([goal],log,toggleObjective(state,log,'first')),[goal])
 for(const mode of ['regular','pvp-season'])assert.equal(data[mode].state.checked,undefined)
})
test('every base objective has both translations and quest-only items have real names',()=>{
 const tasks=JSON.parse(readFileSync('maps/tasks.json','utf8'))
 for(const goal of tasks.flatMap(t=>t.goals)){
  assert.match(description(goal.id,false),/\p{Script=Han}/u)
  assert.doesNotMatch(description(goal.id,true),/\p{Script=Han}|\u00b7/u)
  assert.ok(!materials(goal,false,String).includes('未知物品'))
 }
})
const pin=(uid,sx,extra={},sy=60)=>({sx,sy,bx:sx,by:sy+15,anchor:uid,
 point:{uid,task:'q',name:'Name',objectives:[uid],bid:1,floor:1,...extra}})
test('same-task pins cluster across grid seams, inherit priority and separate on zoom',()=>{
 const a=pin('a',63),b=pin('b',90,{priority:true})
 const groups=clusterTasks([a,b])
 assert.equal(groups.length,1)
 assert.deepEqual(groups[0].rows,[a,b])
 assert.equal(groups[0].priority,true)
 assert.equal(clusterTasks([a,{...b,sx:91}]).length,2)
 assert.equal(clusterTasks([a,{...b,sx:117}]).length,2)
 assert.equal(clusterTasks([a,{...b,sy:78}]).length,2)
 assert.equal(clusterTasks([a,b,pin('c',102)]).length,2)
})
test('coincident pins respect task, preview, storey and current floor visibility',()=>{
 const a=pin('a',60),b=pin('b',60,{bid:2})
 for(const extra of [{task:'other'},{floor:-1},{floor:2},{preview:true}]){
  assert.equal(clusterTasks([a,pin('c',60,extra)]).length,2)
 }
 assert.equal(clusterTasks([a,b],new Map([[1,1],[2,2]])).length,2)
 assert.equal(clusterTasks([a,b],new Map([[1,1]])).length,2)
 assert.equal(clusterTasks([a,b],new Map([[1,1],[2,1]])).length,1)
 assert.equal(clusterTasks([a,b],new Map([[1,2],[2,2]])).length,1)
})
test('cluster badge uses the collision grid and both menus keep every location UID',()=>{
 const [group]=clusterTasks([pin('a',63,{objectives:['one','one','done']}),pin('b',66,{objectives:['one','two']})])
 const members=group.rows.map(r=>r.point)
 const hit={sx:63,sy:60,...taskFootprint(2),anchor:{goal:members[0],members,total:3}}
 const grid=hitGrid()
 grid.add(hit)
 const badge=grid.nearby(84,50,0,0).find(t=>coversMarker(t,84,50))
 assert.equal(badge,hit)
 assert.equal(coversMarker(hit,63+hit.w+1,60),false)
 assert.deepEqual(taskPoints(badge.anchor),members)
 const choices=taskChoices(taskPoints(badge.anchor),{objectives:['q:done']},name=>name)
 assert.deepEqual(choices.map(a=>[a.point.uid,a.id]),[['a','one'],['b','one'],['b','two']])
 assert.deepEqual(taskPoints({goal:members[1]}),[members[1]])
 assert.deepEqual(taskPoints(),[])
})
test('popover stays between floor controls and dock at screen edges',()=>{
 for(const width of [1280,1440])for(const height of [800,900]){
  const right=width-364,bottom=height-56-72
  for(const x of [0,301,width/2,width])for(const y of [0,420,height]){
   const p=cardPosition(x,y,66,354,492,152,right,bottom)
   assert.ok(p.left>=152&&p.left+354<=right&&p.top>=76&&p.top+492<=bottom)
  }
 }
})

import {forceRows,forceOf} from '../ui/hostiles.ts'
import {hasMotion} from '../ui/controls.ts'
import {shortPress,across,levelTag,shorten} from '../ui/marker-level.ts'
test('spawn registry counts physical candidates per faction, including shared and seasonal locations',()=>{
 const data=JSON.parse(readFileSync('maps/boss-spawns.json'))
 const counts=(map,mode='regular')=>forceRows(data[mode][map],mode).counts
 assert.equal(counts('reserve').raider,12)
 assert.equal(counts('the-lab').raider,42)
 assert.equal(counts('lighthouse').rogue,6)
 assert.equal(counts('icebreaker').rogue,12)
 assert.equal(counts('terminal').black,33)
 assert.equal(counts('icebreaker').black,9)
 assert.equal(counts('terminal').af,20)
 assert.equal(counts('shoreline').af,6)
 for(const [map,n] of Object.entries({customs:15,woods:12,shoreline:17}))assert.equal(counts(map).cultist,n)
 for(const [map,n] of Object.entries({customs:37,interchange:24,lighthouse:60,shoreline:49,'streets-of-tarkov':78,woods:48,'ground-zero-21':64})){
  assert.equal(counts(map,'pvp-season').untar,n)
  assert.equal(counts(map,'pve').untar,0)
 }
 const qrf=forceRows(data['pvp-season']['ground-zero-21'],'pvp-season')
 assert.equal(qrf.groups.filter(({byType:m})=>m.has('cultist')&&m.has('untar')).length,64)
 assert.equal(forceOf('scav','regular'),undefined)
 assert.equal(forceOf('bossUnknown','pve'),undefined)
})
test('objective toggle isolates tasks with shared IDs and undo never changes the whole quest',()=>{
 const log={active:['a','b'],done:[],objectives:[]}
 const goals=['a','b'].map(task=>({uid:task,task,objectives:['same']}))
 const old={tasks:{},skip:[],checked:['legacy']}
 const next=toggleObjective(old,log,'same','a')
 assert.deepEqual(next.checked,['legacy','a:same'])
 assert.deepEqual(selected(goals,effectiveLog(log,next.checked),next),[goals[1]])
 assert.deepEqual(toggleObjective(next,log,'same','a'),old)
 assert.deepEqual(toggleObjective(next,log,'legacy','a').checked,['a:same'])
 assert.deepEqual(next.tasks,{})
})
test('strict right click threshold, shortened label, indoor floor selection and cancelled key axes',()=>{
 assert.equal(shortPress(3.999,0),true)
 assert.equal(shortPress(4,0),false)
 assert.equal(shortPress(3,3),false)
 assert.equal(shorten('0123456789',s=>s.length*12),'0123456…')
 assert.equal(levelTag(-4),'B4')
 const cuts=new Map([[1,-4],[2,1]])
 assert.equal(across({bid:1,floor:-4},cuts),false)
 assert.equal(across({bid:2,floor:2},cuts),true)
 assert.equal(across({bid:2,floor:1},undefined),true)
 assert.equal(across({floor:1},undefined),false)
 for(const keys of ['qe','ad','ws','qeadws',''])assert.equal(hasMotion(new Set(keys)),false)
 assert.equal(hasMotion(new Set('qew')),true)
})

test('inline objective links replace only matching item suffixes',()=>{
 assert.equal(inlineItemTitle('在战局中找到物品：Salewa 急救包','Salewa急救包'),'在战局中找到物品：')
 assert.equal(inlineItemTitle('Hand over the items','Salewa first aid kit'),'Hand over the items')
 assert.equal(inlineItemTitle('Find tripwire','wire'),'Find tripwire')
 assert.equal(inlineItemTitle('Find BANDAGE','Bandage'),'Find')
})

import {currentGoal,pointIndex} from '../ui/objectives.ts'
import {raidDestination} from '../ui/map-modes.ts'
import {raidGoals} from '../ui/atlas.ts'

test('follow every known raid leg once, including repeat scenes and same-session transfers',()=>{
 const entries=JSON.parse(readFileSync('maps/manifest.json')).maps
 for(const {key} of entries){
  const clock={id:'one',raidMapId:key}
  const leg=raidDestination(clock,entries)
  assert.equal(leg.map,key)
  assert.equal(raidDestination({...clock},[...entries],leg.stamp),undefined)
  assert.equal(raidDestination({...clock,id:'two'},entries,leg.stamp).map,key)
  const other=entries.find(e=>e.key!==key).key
  assert.equal(raidDestination({...clock,raidMapId:other},entries,leg.stamp).map,other)
  assert.equal(raidDestination(clock,[]),undefined)
 }
 assert.equal(raidDestination(null,entries),undefined)
})

test('task focus requires a live UID, even with no objective evidence or an explicit preview',()=>{
 const pin={task:'quest',uid:'p',objectives:['a','b']}
 const render=(active,done,objectives,preview=[],hidden=[])=>currentGoal(
  raidGoals([pin],{active,done,objectives},{tasks:{},skip:[]},new Set(['quest']),preview,hidden,[]),pin)
 assert.deepEqual(render(['quest'],[],['quest:a']).objectives,['b'])
 assert.equal(render([],['quest'],[]),undefined)
 assert.equal(render([],['quest'],[],['quest']),undefined)
 assert.equal(render(['quest'],[],['a'],[],['quest:b']),undefined)
 assert.equal(currentGoal([{...pin,uid:'q'}],pin),undefined)
})

test('local objectives can address every distinct PvE point without duplicating repeated links',()=>{
 let multi=0,repeated=0
 for(const {key} of JSON.parse(readFileSync('maps/manifest.json')).maps){
  const map=JSON.parse(readFileSync('maps/'+key+'.json'))
  const marks=map.marksByMode?.pve??map.marks
  const indexes=new Map()
  for(const p of marks)for(const id of p.objectives){
   const k=p.task+':'+id
   if(!indexes.has(k))indexes.set(k,[])
   indexes.get(k).push(p)
  }
  for(const group of indexes.values()){
   if(group.length<2)continue
   const linked=[...new Set(group)]
   if(linked.length===1){repeated++;continue}
   multi++
   assert.equal(pointIndex(linked,'obsolete'),0)
   linked.forEach((p,i)=>{
    assert.equal(pointIndex(linked,p.uid),i)
    assert.equal(pointIndex(linked,p.uid,1),(i+1)%linked.length)
    assert.equal(pointIndex(linked,p.uid,-1),(i+linked.length-1)%linked.length)
   })
  }
 }
 assert(multi>0&&repeated>0)
})
