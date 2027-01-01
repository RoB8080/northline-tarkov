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

import {packReader} from '../ui/platform/packs.ts'
import {latest,downloads,releaseInfo} from '../ui/platform/releases.ts'
import {browserFeed} from '../ui/platform/browser-feed.ts'
const digest=v=>createHash('sha256').update(v).digest('hex')
function indexFor(bytes){
 const navigation={schema:'NNV1',version:bytes}
 const maps={a:{files:[{name:'a-v3.bin',bytes:bytes.length,sha256:digest(bytes)}]}}
 return {schema:2,version:digest(JSON.stringify({maps,navigation})).slice(0,20),maps,navigation}
}
function webReader(t,member,book=indexFor('new')){
 const old=indexFor('old'),body=JSON.stringify(old)
 const requests=[]
 const loc=Object.getOwnPropertyDescriptor(globalThis,'location')
 Object.defineProperty(globalThis,'location',{configurable:true,value:new URL('https://web.example/')})
 t.after(()=>{if(loc)Object.defineProperty(globalThis,'location',loc);else delete globalThis.location})
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  requests.push(String(url))
  assert.equal(options.credentials,'omit')
  assert.equal(options.cache,'no-store')
  if(url==='https://web.example/packs.json')return new Response(body)
  if(String(url)==='https://cdn.example/packs/manifest.json')return Response.json(book)
  return member(String(url))
 })
 const read=packReader({base:'https://cdn.example/packs/',version:old.version,digest:digest(body)})
 return {read,requests}
}
test('404 refreshes the index once across concurrent members, then uses the new digest and navigation',async t=>{
 const {read,requests}=webReader(t,url=>url.endsWith(digest('old'))?new Response(null,{status:404}):new Response('new'))
 const results=await Promise.all([read('./maps/a-v3.bin'),read('./maps/a-v3.bin')])
 for(const r of results)assert.equal(await r.text(),'new')
 assert.equal((await (await read('./maps/navmesh_manifest.json')).json()).version,'new')
 assert.equal(requests.filter(u=>u.endsWith('/manifest.json')).length,1)
 assert(requests.at(-1).endsWith(digest('new')))
})
test('second 404 stops with refresh advice',async t=>{
 const {read,requests}=webReader(t,()=>new Response(null,{status:404}))
 await assert.rejects(read('./maps/a-v3.bin'),e=>e==='refresh')
 assert.equal(requests.length,4)
})
test('404 cannot weaken manifest or file checks',async t=>{
 const {read,requests}=webReader(t,()=>new Response(null,{status:404}),{...indexFor('new'),version:'bogus'})
 await assert.rejects(read('./maps/a-v3.bin'),e=>e==='refresh')
 assert.equal(requests.length,3)
})
test('digest mismatch is never a reason to advance the pinned generation',async t=>{
 const {read,requests}=webReader(t,()=>new Response('bad'))
 await assert.rejects(read('./maps/a-v3.bin'),e=>e==='hash')
 assert.equal(requests.length,2)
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
