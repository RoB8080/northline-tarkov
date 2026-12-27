import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {groupDoors,matchesKey,chosen,toggleKey,readKeys,saveKeys,doorLevel} from '../ui/door-keys.ts'
import {surveyDepth} from '../ui/depth.ts'

const {items,doors}=JSON.parse(gunzipSync(readFileSync('public/catalog/shared.pack')))
const load=key=>JSON.parse(readFileSync('maps/'+key+'.json'))
const groups=(key,en=false)=>groupDoors(load(key).pois,items,en,doors,key)
test('door index covers each surveyed lock exactly once with bilingual item links',()=>{
 let total=0
 for(const {key} of load('manifest').maps){
  const rows=groups(key,true)
  const all=load(key).pois.filter(p=>p.type==='lock')
  assert.equal(rows.reduce((n,g)=>n+g.doors.length,0),all.length)
  total+=all.length
  for(const g of rows){
   assert.ok(!/\p{Script=Han}/u.test(g.title))
   assert.deepEqual(g.doors.map(p=>[p.x,p.y,p.z]),doors[g.id].filter(r=>r[0]===key).map(r=>r.slice(1)))
  }
 }
 assert.equal(total,Object.values(doors).flat().length)
 assert.equal(groups('customs').find(g=>g.title==='折叠车钥匙').id,'59136f6f86f774447a1ed173')
})
test('keys search both languages, abbreviations and aliases independently of UI locale',()=>{
 for(const en of [false,true]){
  const r=groups('reserve',en)
  const bk=r.find(g=>matchesKey(g,'rb-bk'))
  for(const q of ['RB BK','标记','marked','符号'])assert.ok(matchesKey(bk,q))
  assert.ok(groups('customs',en).some(g=>matchesKey(g,'314')))
  assert.ok(groups('shoreline',en).some(g=>matchesKey(g,'226')))
  assert.equal(r.find(g=>matchesKey(g,'RB-KPRL')).doors.length,2)
 }
})
test('legacy locks without IDs survive clear, multi-selection and per-map persistence',()=>{
 const a={x:1,y:2,z:3,type:'lock',name:''}
 const r=groupDoors([a,{...a,keyId:'one'},{...a,keyId:'two'}],[],true)
 const db=new Map()
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:k=>db.get(k),setItem:(k,v)=>db.set(k,v),removeItem:k=>db.delete(k)}})
 try{
  assert.equal(r.find(g=>g.id==='unknown').doors.length,1)
  saveKeys('a',[]);assert.deepEqual(readKeys('a'),[])
  assert.equal(readKeys('b'),null)
  const pair=toggleKey(r,toggleKey(r,[],'one'),'two')
  saveKeys('b',pair)
  assert.ok(chosen(readKeys('b'),'one')&&!chosen(readKeys('b'),'unknown'))
  assert.equal(toggleKey(r,pair,'unknown'),null)
  saveKeys('a',null);assert.equal(readKeys('a'),null)
  assert.deepEqual(readKeys('b'),pair)
 }finally{delete globalThis.localStorage}
})
test('a door below a surface building resolves to its surveyed basement, even with a stale floor',()=>{
 const near=()=>[1,-1].map(ordinal=>({b:{levels:[{ordinal,floor_y:ordinal*3,ceiling_y:ordinal*3+2.9}]},d:0}))
 assert.equal(doorLevel({near},{x:0,y:-2,z:0,floor:1}).ordinal,-1)
 assert.equal(doorLevel({near},{x:0,y:4,z:0,floor:-1}).ordinal,1)
 const site={levels:[
  {ordinal:1,floor_y:0,ceiling_y:3.6,sheet:'lower',footprint:[[[[0,0],[5,0],[5,5],[0,5]]]]},
  {ordinal:2,floor_y:4.1,ceiling_y:7.7,sheet:'upper',footprint:[]}
 ]}
 const doors={near:()=>[{b:site,d:0}]}
 assert.equal(doorLevel(doors,{x:1,y:5.1,z:2}).ordinal,2)
 assert.equal(doorLevel(doors,{x:1,y:10,z:2}),undefined)
})
test('survey depth resolves 2 mm on distant paving without cutting close rooms or far corners',()=>{
 const bounds=[[-600,-500],[580,480]]
 for(const range of [250,400]){
  const {near,far}=surveyDepth(range,0,0,bounds)
  assert.ok(near>=range*.03&&far>=range+Math.hypot(600,500))
  assert.ok(range*range*(1/near-1/far)/(2**24-1)<.001)
 }
 assert.equal(surveyDepth(20,0,0,bounds).near,.5)
})
