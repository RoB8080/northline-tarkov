import {gzipSync,gunzipSync} from 'node:zlib'
import {generateKeyPairSync} from 'node:crypto'
import {createServer} from 'node:http'
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs'
import {resolve} from 'node:path'
import {spawn} from 'node:child_process'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {generate,seed,envelope} from './resource-store.mjs'
import {hash} from './distribution-assets.mjs'
const {privateKey,publicKey}=generateKeyPairSync('ed25519')
const dir=mkdtempSync(resolve('.local/iso-test-'))
const root=dir+'/NorthlineData/store'
const index=generate(dir,privateKey)
seed(dir,index,root,'starter')
const thin=seed(dir,index,dir+'/thin','thin')
assert.deepEqual(thin,['seed.json'])
assert.equal(JSON.parse(readFileSync(root+'/seed.json')).ids.length,12)
for(const name of ['maps/tasks.json','maps/customs-v3.bin','data/loot-tables.json','catalog/pve.pack']){
 assert.equal(readFileSync('.local/iso-shell/'+name).length,0)
}
const expected=[]
for(const [id,name] of [['data','tasks.json'],['customs','customs.json']]){
 const {keys,files}=JSON.parse(index[id].payload)
 const f=files.find(f=>f.name===name)
 const value=JSON.parse(gunzipSync(readFileSync(dir+'/blobs/'+f.sha256)))
 if(id==='data')value[0].name='Updated test task'
 else value.testGeneration=2
 const bytes=gzipSync(JSON.stringify(value))
 f.sha256=hash(bytes);f.bytes=bytes.length
 writeFileSync(dir+'/blobs/'+f.sha256,bytes)
 index[id]=envelope(id,keys,files,privateKey)
 expected.push(f.sha256)
}
expected.push(JSON.parse(index.customs.payload).files[0].sha256)
expected.push(JSON.parse(index.data.payload).files.find(f=>f.name==='shared.pack').sha256)
const customs=JSON.parse(index.customs.payload).files
expected.push(...customs.map(f=>f.sha256))
const shared=new Set(Object.entries(index).filter(([id])=>!['customs','end_of_line','labs','labyrinth'].includes(id)).flatMap(([,h])=>JSON.parse(h.payload).files.map(f=>f.sha256)))
expected.push(...customs.filter(f=>!shared.has(f.sha256)).map(f=>f.sha256))
const stale=JSON.parse(index.data.payload)
const removed=hash('retired object')
stale.files.find(f=>f.name==='tasks.json').sha256=removed
const retired=envelope('data',stale.keys,stale.files,privateKey)
let checks=0,missing=0
const reads=[]
const server=createServer((req,res)=>{
 if(req.url==='/data/v1/manifest.json'){
  if(++checks===1)return res.end(JSON.stringify({...index,data:retired}))
  if(checks>2)index.data.signature=index.customs.signature
  return res.end(JSON.stringify(index))
 }
 const sha=req.url.match(/^\/data\/v1\/blobs\/([0-9a-f]{64})$/)?.[1]
 if(sha===removed){missing++;res.writeHead(404);return res.end()}
 if(!sha||!expected.includes(sha)){res.writeHead(500);return res.end()}
 reads.push(sha)
 res.end(readFileSync(dir+'/blobs/'+sha))
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
try{
 const env={...process.env,ISO_TEST_ROOT:root,ISO_TEST_URL:'http://127.0.0.1:'+server.address().port,
 ISO_TEST_PUB:publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('base64')}
 env.NORTHLINE_STORE_PUBLIC_KEY=env.ISO_TEST_PUB
 const child=spawn('cargo',['test','--locked','--offline','--features','iso-store','--manifest-path','src-tauri/Cargo.toml','signed_pool_lifecycle','--','--ignored','--nocapture'],{stdio:'inherit',env})
 assert.equal((await once(child,'exit'))[0],0)
 assert.deepEqual(reads,expected)
 assert.equal(missing,1)
 assert.equal(checks,3)
 console.log({dir,checks,reads})
}finally{server.close()}
