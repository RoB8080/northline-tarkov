import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {catalogue} from '../scripts/map-distribution.mjs'
import {ensurePack,packMessage,transferLabel} from '../ui/packs.ts'
import {mapLoad} from '../ui/map-load.ts'

test('14 map packages cover 16 entries exactly once without progress or user files',()=>{
 const {maps,version}=catalogue('maps')
 assert.match(version,/^[a-f\d]{20}$/)
 assert.equal(Object.keys(maps).length,14)
 const keys=JSON.parse(readFileSync('maps/manifest.json','utf8')).maps.map(m=>m.key)
 assert.deepEqual(Object.values(maps).flatMap(m=>m.keys).sort(),keys.sort())
 const files=Object.values(maps).flatMap(m=>m.files.map(f=>f.name))
 assert.deepEqual(files.sort(),readdirSync('maps').filter(n=>/\.bin(\.gz)?$/.test(n)||keys.some(k=>n===k+'.json'||n===k+'.loot.json')).sort())
 for(const [id,pack] of Object.entries(maps)){
  assert.equal(pack.files.filter(f=>f.name===id+'-v3.bin').length,1)
  assert.equal(pack.files.filter(f=>f.name===id+'_v3_navmesh.bin.gz').length,1)
 }
})

test('download channel is scoped to one request and stops accepting stale events after abort',async()=>{
 const load=mapLoad('factory'),controller=new AbortController()
 let finish,call,cancel
 const core={Channel:class {},invoke:async(cmd,args)=>{
  if(cmd==='pack_cancel'){cancel=args.id;return}
  call=args
  await new Promise(resolve=>{finish=resolve})
 }}
 const pending=ensurePack(core,'factory',false,controller.signal,p=>load.transfer(p,()=>controller.abort()))
 call.progress.onmessage({bytes:5000000,total:10000000})
 assert.equal(transferLabel(load.snapshot().download),'5.0 MB / 10.0 MB')
 load.snapshot().cancel()
 assert.equal(call.id,cancel)
 call.progress.onmessage({bytes:9,total:10})
 assert.equal(load.snapshot().download.bytes,5000000)
 finish()
 await assert.rejects(pending,e=>e==='cancel')
 assert.match(packMessage('offline',true),/maps/)
 assert.match(packMessage('hash',false),/校验/)
})

test('transfer labels keep byte counts, ETA, retries and paused states separate',async()=>{
 const {phase,telemetry,fraction}=await import('../ui/packs.ts')
 const p={bytes:10800000,total:33100000,speed:14200000,eta:2}
 assert.equal(telemetry(p,false),'10.8 / 33.1 MB　14.2 MB/s　剩余 2s')
 assert.equal(telemetry({...p,speed:32000},true),'10.8 / 33.1 MB　32 KB/s　ETA 2s')
 assert.equal(phase({...p,state:'retrying',retry:2},true),'Retry 2/3　1.5s')
 assert.equal(phase({...p,state:'paused'},false),'已暂停')
 assert.equal(fraction({...p,total:0,bytes:0}),0)
 assert.equal(fraction({...p,bytes:40000000}),1)
})

import {mapSummary,removable} from '../ui/packs.ts'
test('map management counts physical maps, protects external and built-in rows and batches missing updates',()=>{
 const rows=[
  {key:'factory',ready:true,local:true,size:110,bytes:100,update:true},
  {key:'woods',ready:true,builtin:true,stored:0,size:102,bytes:102},
  {key:'customs',ready:true,local:false,size:12,bytes:20,update:true},
  {key:'labs',ready:false,local:false,size:0,bytes:10,partial:4}
 ]
 const summary=mapSummary(rows)
 assert.equal(summary.ready,3)
 assert.equal(summary.used,228)
 assert.deepEqual(summary.missing.map(x=>x.key),['customs','labs'])
 assert.deepEqual(rows.map(removable),[false,false,true,true])
 const ui=readFileSync('ui/MapPackages.tsx','utf8')
 assert.doesNotMatch(ui,/info\?\.version|generation\??\.slice|SHA-256|\.sha256/)
 assert.match(ui,/地图包管理/)
})
