import test from 'node:test'
import assert from 'node:assert/strict'
import {mergePins} from '../ui/qa-data.ts'
import {parseQA,local} from '../scripts/qa-server.ts'
const p={x:1,y:2,z:3},mapId='reserve'
const row={mapId,id:1,tag:'地图纠错',note:'平台',created:'2026-12-26T00:00:00Z',scene:p,world:{...p,x:-1},
 floor:1,cut:{mode:'D',override:0,bid:0},screen:{u:.5,v:.2},kind:'walls',layer:'Survey',
 camera:{position:p,target:p,view:{x:1,z:3,pitch:35,range:33,yaw:0}}}
const pack=(rows,extra={})=>JSON.stringify({version:1,mapId,annotations:rows,...extra})
test('map pins merge per map without overwriting or duplicating a previous import',()=>{
 const rows=mergePins([],pack([row]),mapId)
 assert.equal(rows[0].image,'pin_01.png')
 assert.equal(mergePins(rows,pack([row]),mapId).length,1)
 assert.equal(mergePins(rows,pack([{...row,note:'楼板'}]),mapId)[1].id,2)
 assert.throws(()=>mergePins([],pack([row]),'customs'))
})
test('invalid projections, poses and malformed metadata cannot replace pins',()=>{
 for(const patch of [{screen:{u:-1,v:0}},{camera:{}},{kind:{}},{scene:{x:null}},{tag:'xx'},{note:'a'.repeat(241)}]){
  assert.throws(()=>mergePins([],pack([{...row,...patch}]),mapId))
 }
})
test('agent endpoint only accepts local same-origin requests at 5179',()=>{
 const headers={host:'127.0.0.1:5179',origin:'http://127.0.0.1:5179','content-type':'application/json'}
 const socket={localPort:5179,remoteAddress:'127.0.0.1'}
 assert.ok(local({headers,socket}))
 assert.ok(!local({headers:{...headers,origin:'https://example.org'},socket}))
 assert.ok(!local({headers,socket:{...socket,localPort:5180}}))
 assert.ok(!local({headers,socket:{...socket,remoteAddress:'192.0.2.1'}}))
})
test('agent output names are assigned by the server, paths and invalid images rejected',()=>{
 const keys=new Set([mapId]),png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWXsAAAAASUVORK5CYII='
 assert.equal(parseQA(pack([{...row,image:'../x'}],{images:[png]}),keys).files[0].name,'pin_01.png')
 assert.throws(()=>parseQA(pack([row],{mapId:'../bad',images:[png]}),keys))
 assert.throws(()=>parseQA(pack([row],{images:['bad']}),keys))
})
import {temporaryPins,setTemporary,colors} from '../ui/temp-pins.ts'
test('temporary annotations keep colour and note isolated by map until cleared',()=>{
 const pin={mapId:'woods',color:colors[1],note:'meet here'}
 setTemporary('woods',[pin])
 assert.throws(()=>setTemporary('shoreline',[pin]))
 assert.deepEqual(temporaryPins('shoreline'),[])
 assert.deepEqual(temporaryPins('woods'),[pin])
 setTemporary('woods',[])
 assert.deepEqual(temporaryPins('woods'),[])
})
