import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {LogTail,missions,channelOf,shot} from '../ui/platform/log-reader.ts'
import {transferMeter} from '../ui/platform/packs.ts'
import {progressJSON,decodeBackup} from '../ui/platform/storage.ts'
import {pairRaid} from '../ui/raid-clock.ts'
import {progressKey,emptyProgress} from '../ui/profile.ts'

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

import {packReader} from '../ui/platform/packs.ts'
import {latest,downloads,releaseInfo} from '../ui/platform/releases.ts'
import {browserFeed,screenAccess} from '../ui/platform/browser-feed.ts'
test('screenshot source activates only after a successful grant or one-time import',()=>{
 for(const state of ['idle','restore','reading','error'])assert.equal(screenAccess(state),'unavailable')
 for(const state of ['watching','volatile'])assert.equal(screenAccess(state),'watching')
 assert.equal(screenAccess('snapshot'),'snapshot')
})
const digest=v=>createHash('sha256').update(v).digest('hex')
function indexFor(bytes,nav=''){
 const navigation={schema:'NNV1',version:bytes}
 const files=[{name:'a-v3.bin',bytes:bytes.length,sha256:digest(bytes)}]
 if(nav)files.push({name:'a_v3_navmesh.bin.gz',bytes:nav.length,sha256:digest(nav)})
 const maps={a:{keys:['a','a-night'],files}}
 return {schema:2,version:digest(JSON.stringify({maps,navigation})).slice(0,20),maps,navigation}
}
function webReader(t,member,book=indexFor('new'),old=indexFor('old')){
 const body=JSON.stringify(old),requests=[],cache=new Map()
 const loc=Object.getOwnPropertyDescriptor(globalThis,'location'),storage=Object.getOwnPropertyDescriptor(globalThis,'caches')
 Object.defineProperty(globalThis,'location',{configurable:true,value:new URL('https://web.example/')})
 Object.defineProperty(globalThis,'caches',{configurable:true,value:{open:async()=>({
  put:async(k,v)=>{cache.set(k,v)},match:async k=>cache.get(k)?.clone(),delete:async k=>cache.delete(k)
 })}})
 t.after(()=>{
  if(loc)Object.defineProperty(globalThis,'location',loc);else delete globalThis.location
  if(storage)Object.defineProperty(globalThis,'caches',storage);else delete globalThis.caches
 })
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  requests.push(String(url))
  assert.equal(options.credentials,'omit')
  assert.equal(options.cache,'no-store')
  if(url==='https://web.example/packs.json')return new Response(body)
  if(String(url)==='https://cdn.example/packs/manifest.json')return Response.json(requests.length===1?old:book)
  return member(String(url),options.signal)
 })
 const create=()=>packReader({base:'https://cdn.example/packs/',version:old.version,digest:digest(body)})
 const {read,plan,download}=create(),controller=new AbortController()
 return {read,requests,cache,create,controller,plan:()=>plan('a',controller.signal),start:(report=()=>{})=>download('a',controller.signal,report)}
}
test('web starts on the manifest alone, missing bytes exclude cached members, variants reuse the whole group',async t=>{
 const env=webReader(t,url=>new Response(url.endsWith(digest('NNV1'))?'NNV1':'old'),undefined,indexFor('old','NNV1'))
 const {read,requests,cache,plan,start,create}=env
 assert.equal((await plan()).total,7)
 await assert.rejects(read('./maps/a-v3.bin'),e=>e==='missing_blob')
 assert.deepEqual(requests,['https://cdn.example/packs/manifest.json'])
 const navKey='https://cdn.example/.northline/sha256/'+digest('NNV1')
 cache.set(navKey,new Response('NNV1'))
 assert.equal((await plan()).total,3)
 const stats=[]
 await start(x=>stats.push(x))
 assert.equal(stats.at(-1).received,3)
 assert.equal(stats.at(-1).total,3)
 assert.equal(await (await read('./maps/a-v3.bin')).text(),'old')
 assert.equal((await create().plan('a-night',new AbortController().signal)).total,0)
 assert.equal(requests.filter(u=>u.includes('/blobs/')).length,1)
 cache.set(navKey,new Response('fake'))
 assert.equal((await plan()).total,4)
 assert.equal(cache.has(navKey),false)
})
test('web reload keeps a non-default map in the same tab and rejects obsolete keys',t=>{
 const original=Object.getOwnPropertyDescriptor(globalThis,'sessionStorage')
 let saved
 Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:{getItem:()=>saved,setItem:(_,value)=>{saved=value}}})
 t.after(()=>{if(original)Object.defineProperty(globalThis,'sessionStorage',original);else delete globalThis.sessionStorage})
 const {create}=webReader(t,()=>assert.fail('must not download'))
 const entries=[{key:'a'},{key:'a-night'}]
 assert.equal(create().tabMap(entries),'a')
 create().remember('a-night')
 assert.equal(create().tabMap(entries),'a-night')
 assert.equal(create().tabMap(entries.slice(0,1)),'a')
})
test('stream counts chunks as they arrive and cancellation drops staged files and the incomplete reader',async t=>{
 let cancelled=false,seen
 const gotBytes=new Promise(resolve=>{seen=resolve})
 const env=webReader(t,url=>url.endsWith(digest('old'))?new Response('old'):new Response(new ReadableStream({
  start(c){c.enqueue(new TextEncoder().encode('NN'))},cancel(){cancelled=true}
 })),undefined,indexFor('old','NNV1'))
 const pending=env.start(p=>{if(p.received===5)seen(p)})
 const p=await gotBytes
 assert.equal(p.total,7)
 assert.ok(p.speed>0)
 env.controller.abort()
 await assert.rejects(pending,{name:'AbortError'})
 assert.equal(cancelled,true)
 assert.equal(env.cache.size,0)
})
test('transfer rate follows actual bytes in the last two seconds and decays to zero',()=>{
 const meter=transferMeter(9000,0)
 assert.equal(meter(5000,500).speed,10000)
 assert.equal(meter(2000,1000).speed,7000)
 assert.equal(meter(0,2500).speed,1000)
 assert.deepEqual(meter(0,3500),{received:7000,total:9000,speed:0})
})
test('404 refreshes once and publishes the replacement generation for scenes and navigation',async t=>{
 const {read,requests,start}=webReader(t,url=>url.endsWith(digest('old'))?new Response(null,{status:404}):new Response('new'))
 await start()
 for(const r of await Promise.all([read('./maps/a-v3.bin'),read('./maps/a-v3.bin')]))assert.equal(await r.text(),'new')
 assert.equal((await (await read('./maps/navmesh_manifest.json')).json()).version,'new')
 assert.equal(requests.filter(u=>u.endsWith('/manifest.json')).length,2)
 assert(requests.at(-1).endsWith(digest('new')))
})
test('second 404 stops with refresh advice',async t=>{
 const {start,requests}=webReader(t,()=>new Response(null,{status:404}))
 await assert.rejects(start(),e=>e==='refresh')
 assert.equal(requests.length,4)
})
test('404 cannot weaken manifest or file checks',async t=>{
 const {start,requests}=webReader(t,()=>new Response(null,{status:404}),{...indexFor('new'),version:'bogus'})
 await assert.rejects(start(),e=>e==='refresh')
 assert.equal(requests.length,3)
})
test('digest and length mismatch never advance the pinned generation or publish bytes',async t=>{
 let payload='bad'
 const {start,requests,cache}=webReader(t,()=>new Response(payload))
 for(payload of ['bad','x','toolong'])await assert.rejects(start(),e=>e==='hash')
 assert.equal(requests.length,4)
 assert.equal(cache.size,0)
})
test('map opt-in gates scene creation in the web shell and suppresses hover prefetch',()=>{
 const main=readFileSync('ui/main.tsx','utf8'),panel=readFileSync('ui/WebMapDownload.tsx','utf8')
 assert.match(main,/if\(pendingPack\).*setLoader\(undefined\);return/)
 assert.match(main,/capabilities.web&&webGate&&<WebMapDownload/)
 assert.match(readFileSync('ui/Region.tsx','utf8'),/if\(webEdition\|\|!key/)
 assert.match(panel,/Download Map Pack/)
 assert.doesNotMatch(panel,/DesktopDownload|桌面版/)
 assert.doesNotMatch(readFileSync('ui/web-map-download.css','utf8'),/#[\da-f]{3,8}\b/i)
})
test('download links survive API failure, with no signature claims inferred from version alone',async t=>{
 const signal=new AbortController().signal
 let tag='unsigned-0.1.1'
 t.mock.method(globalThis,'fetch',async()=>tag?Response.json({tag_name:tag,published_at:'2027-01-01T08:25:18Z'}):new Response(null,{status:403}))
 const info=await releaseInfo(signal)
 assert.equal(info.tag,tag)
 assert.equal(info.version,'0.1.1')
 assert.equal(info.unsigned,true)
 tag='v1.2.3'
 assert.equal((await releaseInfo(signal)).unsigned,false)
 tag=''
 assert.equal(await releaseInfo(signal),undefined)
 assert.deepEqual(downloads.map(d=>d.url),['Northline-Setup.exe','northline.exe','SHA256SUMS.txt'].map(f=>latest+'/download/'+f))
 assert.match(readFileSync('ui/main.tsx','utf8'),/capabilities.web&&<DesktopDownload header/)
})
test('web desktop sheet keeps installation and signing details in keyboard-accessible help outside download links',()=>{
 const panel=readFileSync('ui/DesktopDownload.tsx','utf8')
 for(const phrase of ['下载安装版（推荐）','Download Installer (Recommended)','下载便携版','Download Portable','SmartScreen','SHA256SUMS.txt','NorthlineData','GitHub Releases'])assert.ok(panel.includes(phrase))
 assert.match(panel,/Tooltip.Trigger[^>]+aria-label=\{tag\?/)
 assert.match(panel,/closeOnClick=\{false\} onClick=/)
 assert.doesNotMatch(panel,/WebView2|每用户安装|per-user/)
 for(const [link] of panel.matchAll(/<a [^>]*>.*?<\/a>/gs))assert.doesNotMatch(link,/<Help/)
})
test('folder hints follow API availability, not the browser name',t=>{
 globalThis.window={}
 t.after(()=>delete globalThis.window)
 assert.equal(browserFeed.supportsPicker(),false)
 window.showDirectoryPicker={}
 assert.equal(browserFeed.supportsPicker(),false)
 window.showDirectoryPicker=()=>{}
 assert.equal(browserFeed.supportsPicker(),true)
 for(const name of ['ui/settings/WebData.tsx','ui/LogSync.tsx'])assert.match(readFileSync(name,'utf8'),/<FolderHint/)
})
