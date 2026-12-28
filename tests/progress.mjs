import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {activeMode,emptyProgress,loadProgress,modes,progressKey,updateSlot} from '../ui/profile.ts'
import {balance,shopping} from '../ui/item-index.ts'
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
  const ids=new Set([...JSON.parse(readFileSync('maps/tasks.json')),...data.extra].map(t=>t.id))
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

import {atPoint,cardPosition,description,effectiveLog,materials,toggleObjective} from '../ui/objectives.ts'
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
test('coincident task pins can be selected separately without crossing storeys',()=>{
 const a={x:1,y:2,z:3,floor:1,uid:'a'},b={...a,uid:'b'}
 assert.deepEqual(atPoint(a,[a,b,{...b,floor:2},{...b,x:9}]),[a,b])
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
