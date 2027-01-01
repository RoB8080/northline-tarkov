// Single writer for the live Web and signed external-data feeds. Never collect
// release archives, updater files or any object outside the two hash namespaces.
import {createHash,createPublicKey,verify} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {hash,mapVersion} from './distribution-assets.mjs'

const pointers=['packs/manifest.json','data/v1/manifest.json']
const managed=/^(?:packs|data\/v1)\/blobs\/[0-9a-f]{64}$/
const pointerCache='no-cache, max-age=0, must-revalidate'
const immutable='public, max-age=31536000, immutable'
function requireValid(value,message='Invalid resource index'){
 if(!value)throw Error(message)
}
export function references([packs,signed],publicKey){
 requireValid(typeof publicKey==='string','Set NORTHLINE_STORE_PUBLIC_KEY')
 const raw=Buffer.from(publicKey,'base64')
 requireValid(raw.length===32&&raw.toString('base64')===publicKey,'Invalid resource public key')
 const key=createPublicKey({format:'jwk',key:{kty:'OKP',crv:'Ed25519',x:raw.toString('base64url')}})
 const {schema,version,maps,navigation}=JSON.parse(packs),index=JSON.parse(signed)
 const ids=Object.keys(maps)
 requireValid(schema===2&&navigation.schema==='NNV1'&&version===mapVersion(maps,navigation))
 requireValid(ids.length===14&&Object.keys(navigation.maps).length===14&&Object.keys(index).length===15&&index.data)
 const refs=new Map()
 function add(prefix,files){
  requireValid(Array.isArray(files)&&files.length>0&&files.length<=256)
  for(const f of files){
   const path=prefix+'/blobs/'+f.sha256
   requireValid(managed.test(path)&&Number.isSafeInteger(f.bytes)&&f.bytes>0&&f.bytes<=128*1024*1024)
   requireValid(/^[a-z0-9_-]+[.][a-z0-9_.-]+$/.test(f.name)&&(!refs.has(path)||refs.get(path).bytes===f.bytes))
   refs.set(path,f)
  }
 }
 for(const id of [...ids,'data']){
  const {payload,signature}=index[id]
  requireValid(verify(null,Buffer.from(payload),key,Buffer.from(signature,'base64')),'Invalid signature for '+id)
  const group=JSON.parse(payload)
  requireValid(group.schema===1&&group.id===id&&group.generation===hash(JSON.stringify(group.files)))
  if(id!=='data'){
   requireValid(/^[a-z0-9_]+$/.test(id)&&navigation.maps[id]?.file===id+'_v3_navmesh.bin.gz')
   const pack=maps[id]
   requireValid(pack.keys.length&&JSON.stringify(pack.keys)===JSON.stringify(group.keys))
   for(const suffix of ['-v3.bin','_v3_navmesh.bin.gz']){
    const f=pack.files.find(file=>file.name===id+suffix)
    requireValid(f&&group.files.some(g=>g.name===f.name&&g.sha256===f.sha256&&g.bytes===f.bytes),'Feed mismatch: '+id)
   }
   add('packs',pack.files)
  }
  add('data/v1',group.files)
 }
 return refs
}
async function parallel(list,run){
 const pending=list.values()
 await Promise.all(Array.from({length:5},async()=>{for(const item of pending)await run(item)}))
}
function summary(rows){return {objects:rows.length,bytes:rows.reduce((n,r)=>n+r.size,0)}}
export async function feeds(remote,{publicKey,source,dry=true,log=console.log}){
 const read=()=>Promise.all(pointers.map(k=>remote.get(k)))
 const before=await read()
 const next=source?pointers.map(k=>source(k).toString()):before
 const refs=references(next,publicKey)
 const listing=await remote.list()
 const objects=new Map(listing.map(row=>[row.key,row]))
 requireValid(objects.size===listing.length,'Duplicate listing')
 const stale=listing.filter(r=>managed.test(r.key)&&!refs.has(r.key))
 const changes=[]
 for(const [path,f] of refs){
  const found=objects.get(path)
  if(!found)requireValid(source,'Missing live blob '+path)
  if(source){
   const buf=source(path,f)
   requireValid(buf.length===f.bytes&&hash(buf)===f.sha256,'Invalid local blob '+path)
   if(!found||found.etag!==createHash('md5').update(buf).digest('hex'))changes.push(path)
  }
  if(found)requireValid(found.size===f.bytes,'Unexpected object size '+path)
 }
 const result={dry,before:summary(listing),referenced:refs.size,upload:changes.length,orphan:summary(stale)}
 log(JSON.stringify(result))
 for(const row of stale)log((dry?'WOULD DELETE ':'ORPHAN ')+row.key)
 const unchanged=async expected=>{
  const latest=await read()
  requireValid(latest.every((s,i)=>s===expected[i]),'Feed changed, refusing cleanup')
 }
 await unchanged(before)
 if(dry)return result
 if(source){
  await parallel(changes,async path=>{
   const f=refs.get(path),buf=source(path,f)
   requireValid(hash(buf)===f.sha256)
   await remote.put(path,buf,immutable)
  })
  if(changes.length){
   const fresh=new Map((await remote.list()).map(row=>[row.key,row]))
   for(const path of changes){
    const f=refs.get(path),row=fresh.get(path)
    requireValid(row?.size===f.bytes&&row.etag===createHash('md5').update(source(path,f)).digest('hex'),'Upload verification failed')
   }
  }
  await unchanged(before)
  for(const [i,path] of pointers.entries()){
   if(before[i]!==next[i])await remote.put(path,next[i],pointerCache)
  }
 }
 // Compare both pointers before every delete batch. Only consider objects
 // present at the start of this run, never in-flight uploads by a later run.
 await unchanged(next)
 for(let i=0;i<stale.length;i+=10){
  if(i)await unchanged(next)
  await parallel(stale.slice(i,i+10),r=>remote.remove(r.key))
 }
 await unchanged(next)
 const final=await remote.list(),remaining=new Map(final.map(r=>[r.key,r.size]))
 for(const [k,f] of refs)requireValid(remaining.get(k)===f.bytes,'Missing active blob '+k)
 requireValid(stale.every(r=>!remaining.has(r.key)),'Cleanup incomplete')
 result.after=summary(final)
 log(JSON.stringify(result))
 return result
}

function cloudflare({CLOUDFLARE_ACCOUNT_ID:account,R2_BUCKET:bucket,CLOUDFLARE_API_TOKEN:token}){
 requireValid(/^[a-f0-9]{32}$/.test(account)&&bucket&&/^[a-z0-9-]+$/.test(bucket)&&token,'Missing Cloudflare configuration')
 const root='https://api.cloudflare.com/client/v4/accounts/'+account+'/r2/buckets/'+bucket+'/objects'
 async function request(path,method='GET',body,headers={}){
  const r=await fetch(root+path,{method,body,redirect:'error',headers:{...headers,Authorization:'Bearer '+token}})
  if(!r.ok)throw Error('R2 '+method+' failed: HTTP '+r.status)
  return r
 }
 return {
  get:async k=>(await request('/'+k)).text(),
  async list(){
   const rows=[],seen=new Set()
   let cursor
   do{
    const query=new URLSearchParams({per_page:'1000'})
    if(cursor)query.set('cursor',cursor)
    const page=await (await request('?'+query)).json()
    requireValid(page.success&&Array.isArray(page.result))
    for(const r of page.result){
     requireValid(typeof r.key==='string'&&Number.isSafeInteger(Number(r.size)))
     rows.push({key:r.key,size:Number(r.size),etag:r.etag.replaceAll('"','')})
    }
    cursor=page.result_info?.cursor
    requireValid(!seen.has(cursor),'Invalid cursor')
    seen.add(cursor)
   }while(cursor)
   return rows
  },
  async put(k,body,cache){
   const r=await request('/'+k,'PUT',body,{'Content-Type':k.endsWith('.json')?'application/json':'application/octet-stream','Cache-Control':cache})
   requireValid((await r.json()).success,'R2 upload failed')
  },
  async remove(k){
   requireValid(managed.test(k))
   const r=await request('/'+k,'DELETE')
   if(r.status!==204)requireValid((await r.json()).success,'R2 delete failed')
  }
 }
}
export async function runFeeds(action,dir,dry){
 if(action==='prune'&&dir)throw Error('prune reads both live manifests, no directory expected')
 const source=action==='feeds'?(path,f)=>readFileSync(path==='packs/manifest.json'?'dist-web/packs.json':
  path.startsWith('packs/blobs/')?resolve('maps',f.name):resolve(dir??'.local/store-feed/cdn',path)):undefined
 await feeds(cloudflare(process.env),{source,publicKey:process.env.NORTHLINE_STORE_PUBLIC_KEY,dry})
}
