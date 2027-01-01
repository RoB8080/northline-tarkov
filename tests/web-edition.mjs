import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {LogTail,missions,channelOf,shot} from '../ui/platform/log-reader.ts'
import {verified} from '../ui/platform/packs.ts'
import {progressJSON,decodeBackup} from '../ui/platform/storage.ts'
import {pairRaid} from '../ui/raid-clock.ts'
import {progressKey,emptyProgress} from '../ui/profile.ts'

test('Web cache is addressed by digest, rechecks length and rejects damaged upstream bytes',async t=>{
 const cache=new Map()
 const old=Object.getOwnPropertyDescriptor(globalThis,'caches')
 Object.defineProperty(globalThis,'caches',{configurable:true,value:{open:async()=>({
  put:(k,v)=>Promise.resolve(cache.set(k,v)),match:k=>Promise.resolve(cache.get(k)?.clone()),delete:k=>Promise.resolve(cache.delete(k))
 })}})
 t.after(()=>{if(old)Object.defineProperty(globalThis,'caches',old);else delete globalThis.caches})
 let payload='NNV1'
 const get=t.mock.method(globalThis,'fetch',async()=>new Response(payload))
 const hash=createHash('sha256').update(payload).digest('hex')
 const read=()=>verified('https://assets.example/packs/blobs/'+hash,hash,4)
 assert.equal(new TextDecoder().decode(await read()),payload)
 assert.equal(new TextDecoder().decode(await read()),payload)
 assert.equal(get.mock.callCount(),1)
 cache.set([...cache.keys()][0],new Response('fake'))
 await read()
 assert.equal(get.mock.callCount(),2)
 payload='oops'
 cache.clear()
 await assert.rejects(read(),e=>e==='hash')
 assert.equal(cache.size,0)
})

test('Browser reader resumes at byte boundaries, handles split notifications and file rollover',async()=>{
 const id='0123456789abcdef01234567'
 const app=new LogTail(),messages=new LogTail()
 const file=(text,n)=>new File([text],'a.log',{lastModified:n})
 const line=(s,channel,body)=>'2026-04-07 11:00:0'+s+'.000|1|Info|'+channel+'|'+body+'\n'
 const row=(s,body)=>line(s,'application',body)
 const text=row(1,'Session mode: Pve')+row(2,'ProfileId:'+id+' AccountId:1')+row(3,'scene preset path:maps/woods.bundle')+row(4,'GameStarted: real:1')
 const at=new Date(2026,3,7,11,0,5).getTime()
 const notification=line(5,'push-notifications','Got notification | ChatMessageReceived')+
  JSON.stringify({message:{dt:at/1000,type:10,templateId:id+' description'}})
 const channel=channelOf('a push-notifications_000.log')
 assert.equal(channel,'push-notifications')
 await app.update(file(text,1),'application')
 assert.equal(await app.update(file(text,1),'application'),false)
 assert.equal(pairRaid(app.rows,{woods:40},at,'pve').raidMapId,'woods')
 await messages.update(file(notification.slice(0,-4),1),channel)
 const scan=mode=>missions([[...app.facts,...messages.snapshot(channel).facts]],mode)
 assert.equal(scan('pve').status,'noEvents')
 const more=file(notification,2),before=messages.size
 more.slice=(start,end)=>{assert.equal(start,before);return Blob.prototype.slice.call(more,start,end)}
 await messages.update(more,channel)
 assert.deepEqual(scan('pve').active,[id])
 assert.deepEqual(scan('regular').active,[])
 await messages.update(file('',3),channel)
 assert.deepEqual(scan('pve').active,[])
 await app.update(file(text+row(6,'Disconnected'),2),'application')
 assert.equal(pairRaid(app.rows,{woods:40},at+2000,'pve'),null)
})
test('Only screenshot filename coordinates with a valid quaternion are accepted',()=>{
 assert.deepEqual(shot('2026-12-24[18-11]_22,2,5_0,0,0,1.png'),[22,2,5,0])
 assert.equal(shot('2026-12-24[18-11]_22,2,5_0,0,0,0.png'),undefined)
 assert.equal(shot('unexpected.png'),undefined)
})
test('Portable progress includes all modes and no directory handles, raw logs or market caches',()=>{
 const pve=emptyProgress()
 pve.hideout.table=2
 const log={active:['0123456789abcdef01234567'],roots:['sensitive']}
 const json=progressJSON({getItem:k=>k===progressKey?JSON.stringify({pve}):k==='northline.log.pve'?JSON.stringify(log):null})
 assert.deepEqual(JSON.parse(json).evidence.pve.active,log.active)
 assert.equal(decodeBackup(json).pve.hideout.table,2)
 assert.deepEqual(decodeBackup(json).regular,emptyProgress())
 assert.throws(()=>decodeBackup('{}'))
 assert.doesNotMatch(json,/sensitive/)
})
test('Static build uses browser boot and contains no local directory or dev middleware routes',()=>{
 const config=readFileSync('vite.config.mts','utf8')
 const plugin=config.slice(config.indexOf("name:'static-pages'"),config.indexOf("name:'external-game-data'"))
 assert.match(plugin,/VITE_PACKS_BASE_URL/)
 assert.match(plugin,/platform\/boot\.ts/)
 assert.doesNotMatch(plugin,/progress\.json|raid-clock\.json|\.local\//)
})
