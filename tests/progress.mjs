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
