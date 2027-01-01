import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as tick} from 'node:timers/promises'
import {fieldKey,matchField,cachedFog,readField} from '../ui/v3/field-cache.mjs'
import {singleSlot} from '../ui/v3/preload.mjs'
import {afterFirstFrame,intent} from '../ui/preheat.ts'
import {mapLoad} from '../ui/map-load.ts'

const extent={playable:[[0,0],[5,0],[1,2]],clip:[],borders:[]}
test('field identity includes geometry, map and algorithm; corrupt packets do not reach the GPU',async()=>{
 const key=await fieldKey('a',extent)
 assert.equal(key,await fieldKey('a',structuredClone(extent)))
 assert.notEqual(key,await fieldKey('a',extent,1))
 assert.notEqual(key,await fieldKey('b',extent))
 assert.notEqual(key,await fieldKey('a',{...extent,roomIslands:[extent.playable]}))
 assert.equal(key,await fieldKey('a',{playable:extent.playable}))
 assert.notEqual(key,await fieldKey('a',{...extent,playable:[[0,0],[5,0],[1,3]]}))
 const field={box:[0,0,2,2],step:1,w:2,h:2,data:new Uint16Array([0,3,2,1])}
 const digest=Buffer.from(await crypto.subtle.digest('SHA-256',field.data)).toString('hex')
 const entry={key,field,check:JSON.stringify([field.box,1,2,2,digest])}
 assert.equal(await cachedFog('a',extent,undefined,Promise.resolve(entry),()=>assert.fail()),field)
 assert.equal(await matchField(entry,key+'?'),undefined)
 field.w=3
 assert.equal(await matchField(entry,key),undefined)
 field.w=2
 field.data[3]++
 assert.equal(await matchField(entry,key),undefined)
})

test('missing storage recomputes; cancelled loads do not start a worker',async()=>{
 const controller=new AbortController()
 assert.equal(await readField('a'),undefined)
 const result=await cachedFog('a',extent,controller.signal,readField('a'),()=>42)
 assert.equal(result,42)
 controller.abort()
 assert.equal(await cachedFog('a',extent,controller.signal,undefined,()=>assert.fail()),undefined)
})

test('one speculative reader: replace, cancel, reuse in flight, consume once',async()=>{
 let active=0,peak=0
 const seen=[]
 const slot=singleSlot(async(key,signal)=>{
  seen.push(key)
  peak=Math.max(peak,++active)
  await tick()
  active--
  return signal.aborted?undefined:key
 })
 slot.warm('a');slot.warm('a')
 await Promise.resolve()
 slot.warm('b');slot.warm('c')
 assert.equal(await slot.take('c'),'c')
 assert.deepEqual(seen,['a','c'])
 assert.equal(await slot.take('c'),undefined)
 assert.equal(peak,1)
 slot.warm('d')
 const c=new AbortController(),take=slot.take('d',c.signal)
 c.abort()
 assert.equal(await take,undefined)
})

test('sweeping across tabs issues no reads and stale archives expire',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 let calls=0
 const action=()=>calls++
 const hover=intent()
 hover.hint(action);t.mock.timers.tick(74);hover.cancel()
 hover.hint(action);t.mock.timers.tick(50);hover.hint(action)
 t.mock.timers.tick(74);assert.equal(calls,0)
 t.mock.timers.tick(1);assert.equal(calls,1)
 const slot=singleSlot(async()=>42)
 slot.warm('d')
 t.mock.timers.tick(12001)
 assert.equal(await slot.take('d'),undefined)
})

test('idle work waits for GPU completion, delay and idle budget, and can be cancelled',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const load=mapLoad('map'),calls=[]
 let idle
 globalThis.requestIdleCallback=f=>{idle=f;return 1}
 globalThis.cancelIdleCallback=()=>{idle=undefined}
 try{
  const cancel=afterFirstFrame(load,[()=>calls.push(1),()=>calls.push(2)])
  load.report('upload',1,1)
  t.mock.timers.tick(10000)
  assert.equal(idle,undefined)
  load.finish()
  t.mock.timers.tick(649);assert.equal(idle,undefined)
  t.mock.timers.tick(1);idle({timeRemaining:()=>0})
  await tick();assert.deepEqual(calls,[])
  t.mock.timers.tick(80);idle({timeRemaining:()=>25})
  await tick();assert.deepEqual(calls,[1])
  cancel();t.mock.timers.tick(200)
  await tick();assert.deepEqual(calls,[1])
 }finally{delete globalThis.requestIdleCallback;delete globalThis.cancelIdleCallback}
})
