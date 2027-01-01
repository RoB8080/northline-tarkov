import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs'
import {crc32,inflateRawSync} from 'node:zlib'
import {catalogue} from '../scripts/map-distribution.mjs'
import {hash,exportAssets} from '../scripts/distribution-assets.mjs'
import {sync} from '../scripts/r2-sync.mjs'
import {store} from '../scripts/r2-store.mjs'

function fixture(t){
 mkdirSync('.local',{recursive:true})
 const dir=mkdtempSync('.local/r2-test-')
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const keys=['factory','night-factory','customs']
 writeFileSync(dir+'/manifest.json',JSON.stringify({maps:keys.map(key=>({key}))}))
 writeFileSync(dir+'/navmesh_manifest.json',JSON.stringify({schema:'NNV1',maps:{}}))
 for(const key of keys)for(const ext of ['.json','.loot.json','-v3.bin','_v3_navmesh.bin.gz']){
  if(key==='night-factory'&&ext.endsWith('bin'))continue
  if(key==='night-factory'&&ext.endsWith('gz'))continue
  writeFileSync(dir+'/'+key+ext,ext.endsWith('.json')?'{}':key+ext)
 }
 const build=(exe,n=1)=>{
  writeFileSync(dir+'/factory-v3.bin','mesh'+n)
  return exportAssets(dir,dir,catalogue(dir),Buffer.from(exe),{NORTHLINE_CDN_BASE:'https://cdn.example.org'})
 }
 return {dir,build}
}

function unzip(bytes){
 const files={}
 const end=bytes.length-22
 assert.equal(bytes.readUInt32LE(end),0x06054b50)
 let offset=bytes.readUInt32LE(end+16)
 for(let i=0;i<bytes.readUInt16LE(end+10);i++){
  assert.equal(bytes.readUInt32LE(offset),0x02014b50)
  const start=bytes.readUInt32LE(offset+42)
  assert.equal(bytes.readUInt32LE(start),0x04034b50)
  const length=bytes.readUInt16LE(offset+28)
  const name=bytes.subarray(start+30,start+30+length).toString()
  const payload=bytes.subarray(start+30+length,start+30+length+bytes.readUInt32LE(offset+20))
  const file=bytes.readUInt16LE(start+8)===8?inflateRawSync(payload):payload
  assert.equal(crc32(file),bytes.readUInt32LE(offset+16))
  files[name]=file
  offset+=46+length
 }
 assert.equal(offset,end)
 return files
}

test('flat ZIPs contain a scoped schema 2 catalogue plus exactly the selected files',t=>{
 const {dir,build}=fixture(t)
 const latest=build('one')
 const manifest=readFileSync(dir+'/packs/manifest.json')
 const {maps,schema,navigation}=JSON.parse(manifest)
 assert.equal(schema,2)
 assert.equal(navigation.schema,'NNV1')
 const extract=a=>unzip(readFileSync(dir+'/'+a.path))
 assert.equal(extract(latest.zip)['Northline.exe'].toString(),'one')
 assert.match(extract(latest.zip)['使用说明.txt'].toString(),/https:\/\/cdn\.example\.org\/index.html/)
 assert.deepEqual(latest.maps.factory.keys,['factory','night-factory'])
 for(const [id,asset] of Object.entries({...latest.maps,all:latest.all})){
  const files=extract(asset)
  assert.deepEqual(JSON.parse(files['manifest.json']).maps,id==='all'?maps:{[id]:maps[id]})
  const expected=id==='all'?Object.values(maps).flatMap(p=>p.files):maps[id].files
  assert.equal(Object.keys(files).length,expected.length+1)
  for(const f of expected)assert.equal(hash(files[f.name]),f.sha256)
 }
 const second=build('two')
 assert.equal(latest.version,second.version)
 assert.notEqual(latest.release,second.release)
})

test('incremental publication, rollback, dry run, failed upload and scoped two-release GC',async t=>{
 const {dir,build}=fixture(t)
 const objects=new Map(),writes=[]
 const remote={
  get:k=>objects.get(k)?.toString(),
  head:k=>objects.has(k)?hash(objects.get(k)):null,
  put(k,b,cache){
   assert.match(cache,k.startsWith('releases/')||k.startsWith('packs/blobs/')||k.startsWith('packs/archives/')?/immutable/:/no-cache/)
   objects.set(k,b)
   writes.push(k)
  },
  remove:k=>objects.delete(k),
  list:p=>[...objects.keys()].filter(k=>k.startsWith(p))
 }
 const publish=(action='sync',dry=false)=>sync(remote,{action,dry,dir,log:()=>{}})
 const one=build('one')
 await publish('sync',true)
 assert.equal(objects.size,0)
 await publish()
 assert.equal(writes.at(-1),'latest.json')
 const blob=n=>'packs/blobs/'+hash('mesh'+n)
 assert(objects.has(blob(1)))
 const two=build('two',2)
 writes.length=0
 await publish()
 assert.deepEqual(writes.filter(k=>k.startsWith('packs/blobs/')),[blob(2)])
 assert.deepEqual(writes.filter(k=>k.startsWith('packs/archives/')),[two.maps.factory.path])
 assert.equal((await publish()).previous,one.release)
 assert.equal((await publish('rollback',true)).release,one.release)
 assert.equal(JSON.parse(remote.get('latest.json')).release,two.release)
 assert.equal((await publish('rollback')).release,one.release)
 assert.equal(JSON.parse(remote.get('packs/manifest.json')).version,one.version)
 assert(remote.get('index.html').includes(two.exe.path))
 for(const line of remote.get('SHA256SUMS').trim().split('\n')){
  const [digest,key]=line.split('  ')
  assert.equal(remote.head(key),digest)
 }
 await publish('rollback')
 objects.set('releases/unrelated','keep')
 const three=build('three',3)
 const put=remote.put
 remote.put=()=>{throw Error('network')}
 await assert.rejects(publish(),/network/)
 assert.equal(JSON.parse(remote.get('latest.json')).release,two.release)
 remote.put=put
 await publish()
 assert(!objects.has(blob(1)))
 assert(!objects.has(one.exe.path))
 assert(objects.has(blob(2))&&objects.has(blob(3)))
 assert(objects.has(two.exe.path)&&objects.has(three.exe.path))
 assert(objects.has('releases/unrelated'))
 objects.set(blob(4),'orphan')
 await publish('gc',true)
 assert(objects.has(blob(4)))
 await publish('gc')
 assert(!objects.has(blob(4)))
})

test('S3 requests sign UTF-8 paths, preserve pagination and reject server errors',async()=>{
 const calls=[]
 const api=store({R2_ENDPOINT:'https://bucket.example.org',R2_BUCKET:'maps',R2_ACCESS_KEY_ID:'fixture',R2_SECRET_ACCESS_KEY:'fixture'},async(url,options)=>{
  calls.push({url,...options})
  if(options.method==='DELETE')return new Response('',{status:403})
  return new Response(calls.length===2?'<Key>releases%2Fa</Key><IsTruncated>true</IsTruncated><NextContinuationToken>a+b/</NextContinuationToken>':'<Key>releases%2Fb</Key>')
 })
 await api.put('使用说明.txt','abc','immutable')
 assert.equal(calls[0].url,'https://bucket.example.org/maps/'+encodeURIComponent('使用说明.txt'))
 assert.equal(calls[0].headers['x-amz-content-sha256'],hash('abc'))
 assert.match(calls[0].headers.authorization,/^AWS4-HMAC-SHA256 /)
 assert.deepEqual(await api.list('releases/'),['releases/a','releases/b'])
 assert.match(calls[2].url,/continuation-token=a%2Bb%2F/)
 await assert.rejects(api.remove('file'),/403/)
})

test('recovery page is standalone, escapes notes, and only uses a configured GitHub mirror for combined downloads',async t=>{
 const {dir,build}=fixture(t)
 const {recovery,mirror}=await import('../scripts/recovery.mjs')
 const first=build('one'),latest=build('two')
 const l={...latest,github:'https://github.com/example/project/releases',notes:'<script>alert(1)</script>'}
 assert.equal(mirror(first),'')
 assert.equal(mirror(l),'https://github.com/example/project/releases/download/cdn-'+l.release+'/Northline-maps.zip')
 const html=recovery(l,first,true)
 assert.ok(html.includes(mirror(l)))
 assert.match(html,/class="support"[^>]+afdian[.]com[/]a[/][^"]+"><svg/)
 assert.ok(html.includes('爱发电支持')&&html.includes('Support on Afdian'))
 assert.ok(html.includes(first.exe.path)&&html.includes(l.maps.factory.path))
 assert.ok(html.includes('已复制')&&html.includes('Copied'))
 assert.doesNotMatch(html,/<script[^>]+src|@import|<link |<script>alert|\u00b7/i)
 assert.ok(!recovery(l,first).includes(mirror(l)))
})

test('signed installer and updater pointer follow publication and rollback independently of map version',async t=>{
 const {dir,build}=fixture(t),objects=new Map(),writes=[]
 const remote={get:k=>objects.get(k)?.toString(),head:k=>objects.has(k)?hash(objects.get(k)):null,
  put(k,b){objects.set(k,b);writes.push(k)},remove:k=>objects.delete(k),list:p=>[...objects.keys()].filter(k=>k.startsWith(p))}
 const publish=(action='sync')=>sync(remote,{action,dir,log:()=>{}})
 build('legacy')
 await publish()
 const signed=exportAssets(dir,dir,catalogue(dir),Buffer.from('desktop'),{NORTHLINE_CDN_BASE:'https://dl.imsjj.xyz'},
  {bytes:Buffer.from('setup'),version:'0.1.1',signature:'fixture'},{
   slim:{bytes:Buffer.from('desktop'),version:'0.1.1',signature:'portable-slim'},
   embedded:{bytes:Buffer.from('offline'),version:'0.1.1',signature:'portable-embedded'}
  })
 assert.equal(signed.portable.slim.path,signed.exe.path)
 assert.equal(signed.portable.embedded.sha256,hash('offline'))
 await publish()
 const pointer='updater/latest.json',update=JSON.parse(remote.get(pointer))
 assert.equal(update.version,'0.1.1')
 assert.deepEqual(update.platforms['windows-x86_64'],{url:'https://dl.imsjj.xyz/'+signed.setup.path,signature:'fixture'})
 assert.equal(remote.get(signed.sig.path),'fixture')
 assert.equal(remote.get(signed.portable.embedded.path),'offline')
 assert.equal(JSON.parse(remote.get('latest.json')).portable.slim.signature,'portable-slim')
 assert.equal(remote.get(signed.setup.path),'setup')
 assert(remote.get('index.html').includes(signed.setup.sha256))
 assert(remote.get('SHA256SUMS').includes(hash(remote.get(pointer))+'  '+pointer))
 assert.equal(writes.at(-1),'latest.json')
 await publish('rollback')
 assert(!objects.has(pointer))
 await publish('rollback')
 assert.deepEqual(JSON.parse(remote.get(pointer)),update)
})

import {generateKeyPairSync,createHash} from 'node:crypto'
import {references,feeds} from '../scripts/r2-feeds.mjs'
import {envelope} from '../scripts/resource-store.mjs'
import {mapVersion} from '../scripts/distribution-assets.mjs'
function feedFixture(){
 const {privateKey,publicKey}=generateKeyPairSync('ed25519')
 const maps={},navigation={schema:'NNV1',maps:{}},groups={},local=new Map()
 const entry=name=>{
  const f={name,bytes:name.length,sha256:hash(name)}
  for(const base of ['data/v1','packs'])local.set(base+'/blobs/'+f.sha256,Buffer.from(name))
  return f
 }
 for(let i=0;i<14;i++){
  const id='map'+i,keys=[id],files=[entry(id+'-v3.bin'),entry(id+'_v3_navmesh.bin.gz')]
  maps[id]={keys,files}
  navigation.maps[id]={file:files[1].name}
  groups[id]=envelope(id,keys,files,privateKey)
 }
 groups.data=envelope('data',[],[entry('tasks.json')],privateKey)
 const names=['packs/manifest.json','data/v1/manifest.json']
 const docs=[JSON.stringify({schema:2,maps,navigation,version:mapVersion(maps,navigation)}),JSON.stringify(groups)]
 names.forEach((k,i)=>local.set(k,Buffer.from(docs[i])))
 const pub=publicKey.export({format:'jwk'}).x
 const key=Buffer.from(pub,'base64url').toString('base64')
 const refs=references(docs,key)
 const bucket=new Map([...local].filter(([k])=>refs.has(k)||names.includes(k)))
 const writes=[]
 const remote={
  get:k=>bucket.get(k)?.toString(),
  put(k,b){writes.push('put '+k);bucket.set(k,Buffer.from(b))},
  list:()=>Array.from(bucket,([key,b])=>({key,size:b.length,etag:createHash('md5').update(b).digest('hex')})),
  remove(k){writes.push('del '+k);bucket.delete(k)}
 }
 return {remote,bucket,docs,names,refs,writes,publicKey:key,source:k=>local.get(k),log:()=>{}}
}
test('dual feed publication verifies all active hashes, switches pointers before scoped cleanup',async()=>{
 const f=feedFixture(),{bucket,writes,remote,names,refs}=f
 const missing=refs.keys().next().value
 bucket.delete(missing)
 const orphan=['data/v1','packs'].map(p=>p+'/blobs/'+hash('retired'))
 for(const k of [...orphan,'packs/blobs/notes','releases/a/file'])bucket.set(k,Buffer.from('old'))
 for(const name of names)bucket.set(name,Buffer.from('older pointer'))
 const result=await feeds(remote,f)
 assert.equal(result.orphan.objects,2)
 assert.equal(writes.length,0)
 await feeds(remote,{...f,dry:false})
 assert.deepEqual(writes,['put '+missing,...names.map(k=>'put '+k),...orphan.map(k=>'del '+k)])
 for(const k of [...refs.keys(),...names,'packs/blobs/notes','releases/a/file'])assert(bucket.has(k))
})
test('prune refuses invalid signatures, missing objects and racing pointers, with zero deletes',async()=>{
 for(const kind of ['signature','missing','race']){
  const f=feedFixture(),{bucket,remote,names,refs,writes}=f
  bucket.set('packs/blobs/'+hash('old'),Buffer.from('retired'))
  if(kind==='signature'){
   const bad=JSON.parse(f.docs[1]);bad.data.signature=bad.map0.signature
   bucket.set(names[1],Buffer.from(JSON.stringify(bad)))
  }else if(kind==='missing')bucket.delete(refs.keys().next().value)
  else{const list=remote.list;remote.list=()=>{bucket.set(names[0],Buffer.from('{}'));return list()}}
  await assert.rejects(feeds(remote,{...f,source:undefined,dry:false}))
  assert.deepEqual(writes,[])
 }
})
