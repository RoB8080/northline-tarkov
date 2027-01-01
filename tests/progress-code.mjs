import test from 'node:test'
import assert from 'node:assert/strict'
import {gunzipSync,crc32,deflateRawSync} from 'node:zlib'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {tlv,encodeProgress,decodeProgress} from '../ui/progress-code.ts'
import {emptySnapshot,combine,differences} from '../ui/portable-progress.ts'
import {modes,progressKey} from '../ui/profile.ts'
import {progressJSON,decodeBackup,saveSnapshot,snapshot,desktopEvidence,importProgress} from '../ui/platform/storage.ts'
import {readSettings,settingsUpdates} from '../ui/portable-settings.ts'
import ids from '../ui/progress-ids.json' with {type:'json'}

test('v1 catalog keeps every released index, future IDs only append',()=>{
 assert.equal(new Set(ids).size,ids.length)
 assert.equal(createHash('sha256').update(JSON.stringify(ids.slice(0,9460))).digest('hex'),'76b6362d27d0ff6f36125dfb5ac8ceb9a3c7121de626a28cdad691f185c9087c')
})
const catalog=m=>JSON.parse(gunzipSync(readFileSync('public/catalog/'+m+'.pack')))
function sample(fraction){
 const value=emptySnapshot()
 if(!fraction)return value
 value.settings={...readSettings({getItem:()=>null}),game:'regular',language:'en'}
 for(const mode of modes){
  const p=value.profiles[mode]
  p.profile={side:'USEC',standing:-0.34,pmc:90*fraction,ll:{Ref:4*fraction,Skier:4*fraction}}
  const {tasks}=catalog(mode)
  const selected=tasks.slice(0,Math.floor(tasks.length*fraction))
  p.state.tasks=Object.fromEntries(selected.map((t,i)=>[t.id,fraction<1&&i%15===0?'active':'done']))
  p.state.checked=selected.flatMap(t=>t.goals.map(g=>t.id+':'+g.id))
  p.hideout=Object.fromEntries(Object.keys(catalog('shared').stations).map(id=>[id,Math.ceil(3*fraction)]))
 }
 return value
}
for(const n of [0,0.5,1])test('v1 deterministic round trip '+n,async()=>{
 const v=sample(n),code=await encodeProgress(v)
 assert.match(code,/^NL:[\w-]+$/)
 const bytes=Buffer.from(code.slice(3),'base64url')
 assert.equal(bytes[0],1)
 assert.equal(bytes[1],Number(n>0))
 assert.equal(bytes.readUInt32BE(bytes.length-4),crc32(bytes.subarray(0,-4)))
 const restored=await decodeProgress(code)
 assert.deepEqual(restored,v)
 assert.equal(await encodeProgress(restored),code)
 console.log({fraction:n,tlv:tlv(v).length,characters:code.length})
})
function frame(payload,version=1,flags=0){
 const data=Buffer.from([version,flags,...payload,0,0,0,0])
 data.writeUInt32BE(crc32(data.subarray(0,-4)),data.length-4)
 return 'NL:'+data.toString('base64url')
}
test('skip unknown tags, reject newer versions, invalid flags, CRC, partial or oversized frames',async()=>{
 assert.deepEqual(await decodeProgress(frame([254,2,4,5,1,2,1,1])),{...emptySnapshot(),settings:{game:'regular',language:'en'}})
 await assert.rejects(decodeProgress(frame([],2)),/newer/)
 const valid=frame([254,1,1])
 for(const bad of [frame([],1,2),valid.slice(0,-2),valid.slice(0,6)+'A'+valid.slice(7),frame([16,2,0]),frame([19,1,127,19,1,21]),frame([4,128]),frame(deflateRawSync(Buffer.alloc(1048577)),1,1)]){
  await assert.rejects(decodeProgress(bad))
 }
})
test('overflow IDs, ordered goals, evidence and counts survive with no history or paths',async()=>{
 const a=emptySnapshot(),p=a.profiles.pve
 p.state={tasks:{future:'pending'},skip:['opaque:4'],checked:['x:y','123'],counts:{物品:373,foo:0}}
 p.hideout['new-station']=3
 a.evidence.regular={done:['abc'],failed:['xyz'],active:['123'],objectives:['456']}
 const code=await encodeProgress({...a,raids:['secret']})
 assert.deepEqual(await decodeProgress(code),a)
 assert.equal(await encodeProgress(await decodeProgress(code)),code)
})
test('merge is non-mutating and keeps local decisions, max levels/counts and union of checks; replace clears absent keys',()=>{
 const a=emptySnapshot(),b=emptySnapshot()
 a.profiles.pve.state={tasks:{a:'pending'},skip:[],checked:['old'],counts:{item:3}}
 b.profiles.pve.state={tasks:{a:'done',b:'active'},skip:[],checked:['new'],counts:{item:1}}
 b.profiles.pve.hideout.station=2
 a.evidence.pve.failed=['closed']
 b.evidence.pve.done=['closed']
 b.settings={game:'regular',language:'en'}
 const c=combine(a,b,false)
 assert.deepEqual(c.profiles.pve.state,{tasks:{a:'pending',b:'active'},skip:[],checked:['old','new'],counts:{item:3}})
 assert.deepEqual(c.evidence.pve,a.evidence.pve)
 assert.deepEqual(differences(a,c)[0],{mode:'pve',tasks:1,goals:1,hideout:1,counts:0,profile:0})
 assert.equal(c.settings,undefined)
 assert.deepEqual(combine(a,b,true,true),b)
 assert.equal(combine(a,b,true,false).settings,undefined)
 assert.deepEqual(combine(a,b,false,true).settings,b.settings)
 assert.deepEqual(combine(b,a,true,true).settings,b.settings)
 assert.equal(a.profiles.pve.hideout.station,undefined)
})
test('JSON retains raid history, codes leave it in place, quota rollback and live log precedence',async()=>{
 const memory=new Map(),key='northline.raids.v1.pve'
 globalThis.localStorage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)}
 try{
  const x=emptySnapshot()
  x.settings=readSettings(localStorage)
  x.evidence.pve.active=['event']
  await saveSnapshot(x)
  const history=JSON.stringify([{mode:'pve',id:'a',map:'shoreline',start:1,end:2,duration:1,points:[],pins:[],tasks:[],done:[],goals:[]}])
  memory.set(key,history)
  const full=progressJSON()
  memory.delete(key)
  await importProgress(new File([full],'backup.json'))
  assert.equal(memory.get(key),history)
  assert.deepEqual(snapshot(),x)
  assert.deepEqual(decodeBackup(JSON.stringify({profiles:x.profiles,format:'northline-progress-1'})),x.profiles)
  const live={done:['event'],active:[],objectives:[],events:1,at:42}
  assert.deepEqual(desktopEvidence('pve',live,false),live)
  const prior=memory.get(progressKey)
  const next=sample(0.5)
  localStorage.setItem=(k,v)=>{if(k==='northline.game')throw Error('quota');memory.set(k,v)}
  await assert.rejects(saveSnapshot(next),/quota/)
  assert.equal(memory.get(progressKey),prior)
  assert.equal(memory.get(key),history)
 }finally{delete globalThis.localStorage}
})
test('portable preferences round trip with no paths, custom pins, search history or machine keys',async()=>{
 const doc='doc:1234567890abcdef12345678'
 const raw={
  'northline.game':'pvp-season','northline.locale':'en',
  'northline.map.v1.layers':JSON.stringify({pois:['lock','hide-task-pins','private',doc],trail:false,cutRadius:25}),
  'northline.map.v1.loot':JSON.stringify({enabled:['medical','loose','private'],pins:['private'],query:'private'}),
  'northline.coating.v1':'winter','northline.map.v1.btr':'false',
  'northline.mapLayout.v1':'{"filterDockOpen":true}',
  'northline.map-layout.v1':'{"side":"float","x":34.5,"y":16,"path":"private"}',
  'northline.boundary.v1':'{"style":"walnut","summer":"charcoal","winter":"grey"}'
 }
 const prefs=readSettings({getItem:k=>raw[k]??'private'})
 assert.doesNotMatch(JSON.stringify(prefs),/private/)
 assert.deepEqual(prefs.display.pois,['lock','hide-task-pins',doc])
 assert.deepEqual(prefs.display.loot,['medical','loose'])
 assert.equal(prefs.display.winter,true)
 assert.equal(prefs.display.trail,false)
 const v={...emptySnapshot(),settings:prefs}
 const restored=await decodeProgress(await encodeProgress(v))
 assert.deepEqual(restored,v)
 const updates=settingsUpdates(restored.settings)
 assert.deepEqual(readSettings({getItem:k=>updates.get(k)}),prefs)
 assert.equal(updates.size,9)
 assert.equal((await decodeProgress(await encodeProgress(emptySnapshot()))).settings,undefined)
 await assert.rejects(decodeProgress(frame([1,3,1,0,255])))
})
test('opting out never writes even a default preference during replacement',async()=>{
 const memory=new Map([['northline.game','regular'],['northline.map.v1.layers','{"pois":[]}']])
 globalThis.localStorage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)}
 try{
  const v=sample(.5)
  v.settings.game='pve'
  await saveSnapshot(v,{},undefined,false)
  assert.equal(memory.get('northline.game'),'regular')
  assert.equal(memory.get('northline.map.v1.layers'),'{"pois":[]}')
  assert(!memory.has('northline.locale'))
  await saveSnapshot(v)
  assert.deepEqual(snapshot(),v)
 }finally{delete globalThis.localStorage}
})
