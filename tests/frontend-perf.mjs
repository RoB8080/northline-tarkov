import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Virtualizer} from '@tanstack/react-virtual'
import {contains,visibleCard,visibleLink,windowFor} from '../ui/graphWindow.ts'
import {fogField,halfField,prepareFog,wasmScan} from '../ui/v3/fog-field.mjs'
import {exteriorRing} from '../ui/v3/play.mjs'
import {fogOutline,protectSurvey} from '../ui/v3/outline.mjs'
import {perimeter} from '../ui/v3/rim.mjs'

test('fixed row windows keep first, middle and last entries reachable and handle empty filters',()=>{
 for(const [count,size] of [[5787,46],[542,56],[123,50],[0,50]]){
  for(const offset of [0,Math.floor(count/2)*size,Math.max(0,count*size-600)]){
   const list=new Virtualizer({count,getScrollElement:()=>null,initialRect:{width:270,height:600},
    initialOffset:offset,estimateSize:()=>size,overscan:5})
   const rows=list.getVirtualItems()
   assert.equal(list.getTotalSize(),count*size)
   assert.ok(rows.length<=Math.ceil(600/size)+11)
   if(!count){assert.equal(rows.length,0);continue}
   assert.ok(rows[0].start<=offset)
   assert.ok(rows.at(-1).end>=offset+600)
   assert.deepEqual(rows.map(r=>r.start),rows.map(r=>r.index*size))
  }
 }
})

test('graph viewport retains crossing dependencies without mounting distant endpoints',()=>{
 const camera={scale:.5,x:-500,y:0},frame=windowFor(camera,800,600)
 const a={x:-50,y:100},b={x:4000,y:700}
 assert.equal(visibleCard(frame,a),false)
 assert.equal(visibleCard(frame,b),false)
 assert.equal(visibleLink(frame,a,b),true)
 assert.equal(visibleCard(frame,{x:1000,y:0}),true)
 assert.ok(contains(frame,windowFor({...camera,x:-600},800,600,16)))
 assert.ok(!contains(frame,windowFor({...camera,x:-800},800,600,16)))
})

test('JS and shipped Rust field preserve both float signs and every survey half-float',()=>{
 const module=new WebAssembly.Module(readFileSync(new URL('../wasm/field.wasm',import.meta.url)))
 for(const ring of [[[0,0],[1,0],[1,1],[0,1]], [[-92,0],[7,-88],[5,20],[11,19],[8,40],[0,1],[-92,0]]]){
  const extent={clip:[[ring]],borders:[]}
  const raw=exteriorRing(extent),legacy=perimeter([raw,fogOutline(extent)],()=>17)
  protectSurvey(legacy,raw)
  const js=fogField(extent)
  assert.deepEqual(js.data,halfField(legacy.field))
  assert.deepEqual(fogField(extent,wasmScan(new WebAssembly.Instance(module).exports)),js)
 }
})

test('field worker handles transfer, refusal, cancellation and cleanup',async()=>{
 const ac=new AbortController(), data={data:new Uint16Array([0,200,65535])}
 let stops=0
 const make=()=>({postMessage(){},terminate(){stops++}})
 const ok=()=>({...make(),postMessage(){this.onmessage({data})}})
 assert.equal(await prepareFog({},ac.signal,ok),data)
 assert.equal(await prepareFog({},ac.signal,()=>{throw Error()}),undefined)
 assert.equal(await prepareFog({},ac.signal,()=>({...make(),postMessage(){this.onerror({preventDefault(){}})}})),undefined)
 const p=prepareFog({},ac.signal,make)
 ac.abort()
 assert.equal(await p,undefined)
 assert.equal(await prepareFog({},ac.signal,ok),undefined)
 assert.equal(stops,3)
})
