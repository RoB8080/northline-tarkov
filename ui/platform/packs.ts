// Web map reads (including worker reads and speculative preloads) are cache-only.
// Only download() may fetch blobs. Desktop continues to use the native protocol.
type Entry={name:string;sha256:string;bytes:number}
type Group={keys:string[];files:Entry[]}
type Index={schema:number;version:string;maps:Record<string,Group>;navigation:{schema:string}}
type Edition={base:string;version:string;digest:string}
declare const __WEB_PACKS__:Edition
const edition=typeof __WEB_PACKS__==='undefined'?undefined:__WEB_PACKS__
const cacheName='northline-packs-v2'
const storage=()=>globalThis.caches?.open(cacheName).catch(()=>undefined)
const request={credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',cache:'no-store'} as const
const hex=(bytes:ArrayBuffer)=>Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('')
const digest=async(bytes:ArrayBuffer)=>hex(await crypto.subtle.digest('SHA-256',bytes))
const address=(root:URL,hash:string)=>new URL('/.northline/sha256/'+hash,root).href
export type DownloadStats={received:number;total:number;speed:number}
export function transferMeter(total:number,start:number){
 const samples=[{at:start,bytes:0}]
 let received=0
 return (delta:number,now:number):DownloadStats=>{
  received+=delta
  if(now-samples[samples.length-1].at>=100)samples.push({at:now,bytes:received})
  while(samples.length>1&&samples[1].at<=now-2000)samples.shift()
  const {at,bytes}=samples[0]
  return {received,total,speed:now>at?(received-bytes)*1000/(now-at):0}
 }
}
async function cached(cache:Cache|undefined,id:string,hash:string,length?:number){
 const hit=await cache?.match(id).catch(()=>undefined)
 if(!hit)return
 const bytes=await hit.arrayBuffer().catch(()=>undefined)
 if(bytes&&(length===undefined||bytes.byteLength===length)&&await digest(bytes)===hash)return bytes
 await cache?.delete(id).catch(()=>{})
}
async function stream(url:string,file:Entry,signal:AbortSignal,count:(delta:number)=>void){
 const res=await fetch(url,{...request,signal})
 if(res.status===404)throw 'missing_blob'
 if(!res.ok||!res.body)throw 'network'
 const reader=res.body.getReader(),out=new Uint8Array(file.bytes)
 let pos=0
 const abort=()=>{void reader.cancel().catch(()=>{})}
 signal.addEventListener('abort',abort,{once:true})
 try{
  for(;;){
   signal.throwIfAborted()
   const {value,done}=await reader.read()
   if(done)break
   if(pos+value.length>out.length){abort();throw 'hash'}
   out.set(value,pos);pos+=value.length;count(value.length)
  }
 }finally{
  signal.removeEventListener('abort',abort)
  reader.releaseLock()
 }
 signal.throwIfAborted()
 if(pos!==file.bytes||await digest(out.buffer)!==file.sha256)throw 'hash'
 return out.buffer
}
function parse(raw:ArrayBuffer){
 const data:Index=JSON.parse(new TextDecoder().decode(raw))
 if(data.schema!==2||data.navigation?.schema!=='NNV1'||!data.maps||!Object.keys(data.maps).length)throw 'version'
 const files=new Map<string,Entry>(),groups=new Map<string,Entry[]>()
 for(const map of Object.values(data.maps)){
  if(!map.keys?.length||!map.files?.length)throw 'version'
  for(const key of map.keys){
   if(groups.has(key)||!/^[a-z0-9_-]+$/.test(key))throw 'version'
   groups.set(key,map.files)
  }
  for(const f of map.files){
   if(!/^[a-z0-9_-]+\.(?:json|loot\.json|(?:relief\.)?bin(?:\.gz)?)$/.test(f.name)||files.has(f.name)||
    !/^[0-9a-f]{64}$/.test(f.sha256)||!Number.isSafeInteger(f.bytes)||f.bytes<=0||f.bytes>128*1024*1024)throw 'version'
   files.set(f.name,f)
  }
 }
 return {data,files,groups}
}
type Book=ReturnType<typeof parse>
async function manifest(url:URL,signal?:AbortSignal){
 const res=await fetch(url.href,{...request,signal})
 if(!res.ok)throw 'refresh'
 const raw=await res.arrayBuffer()
 if(raw.byteLength>524288)throw 'refresh'
 return raw
}
// Remember the selected map within this tab, without changing desktop startup.
const tabKey='northline.web.selectedMap'
export function tabMap(entries:readonly {key:string}[]){
 try{
  const key=sessionStorage.getItem(tabKey)
  if(key&&entries.some(e=>e.key===key))return key
 }catch{/* Storage may be disabled. */}
 return entries[0].key
}
function remember(key:string){
 try{sessionStorage.setItem(tabKey,key)}catch{/* Keep navigation usable in private browsing. */}
}
export function packReader(config:Edition){
 const root=new URL(config.base,location.href),endpoint=new URL('manifest.json',root)
 const snapshot=new URL('/.northline/rollover/'+config.digest,root).href
 let ready:Promise<Book>|undefined
 // If persistence is denied, hold at most the current pack in this tab.
 let volatile=new Map<string,ArrayBuffer>()
 async function initial(){
  const cache=await storage()
  const remote=await manifest(endpoint).catch(()=>undefined)
  if(remote){
   const hash=await digest(remote)
   if(hash===config.digest){
    const index=parse(remote)
    if(index.data.version!==config.version)throw 'version'
    return index
   }
   // Workers opened after a 404 must see the same validated replacement generation.
   if(hash===await cache?.match(snapshot).then(hit=>hit?.text()).catch(()=>undefined))return parse(remote)
  }
  const local=await manifest(new URL('packs.json',location.href))
  if(await digest(local)!==config.digest)throw 'hash'
  const index=parse(local)
  if(index.data.version!==config.version)throw 'version'
  return index
 }
 function book(){
  return ready??=initial().catch(e=>{ready=undefined;throw e})
 }
 async function latest(previous:Book,signal:AbortSignal){
  const raw=await manifest(endpoint,signal)
  const index=parse(raw),{data}=index
  const bytes=new TextEncoder().encode(JSON.stringify({maps:data.maps,navigation:data.navigation}))
  if(data.version!==(await digest(bytes.buffer)).slice(0,20))throw 'refresh'
  for(const [key,old] of previous.groups){
   const current=index.groups.get(key)
   if(!current||old.some(f=>!current.some(n=>n.name===f.name)))throw 'refresh'
  }
  signal.throwIfAborted()
  const cache=await storage()
  await cache?.put(snapshot,new Response(await digest(raw))).catch(()=>{})
  return index
 }
 async function local(file:Entry,cache:Cache|undefined){
  return volatile.get(file.sha256)??cached(cache,address(root,file.sha256),file.sha256,file.bytes)
 }
 async function plan(key:string,signal:AbortSignal){
  const index=await book(),cache=await storage()
  const members=index.groups.get(key)
  if(!members)throw 'version'
  const missing:Entry[]=[]
  for(const file of new Map(members.map(f=>[f.sha256,f])).values()){
   signal.throwIfAborted()
   if(!await local(file,cache))missing.push(file)
  }
  signal.throwIfAborted()
  return {key,index,missing,total:missing.reduce((n,f)=>n+f.bytes,0)}
 }
 async function download(key:string,signal:AbortSignal,report:(p:DownloadStats)=>void){
  for(let attempt=0;;attempt++){
   const {index,missing,total}=await plan(key,signal)
   if(!total)return
   const staged=new Map<string,ArrayBuffer>()
   const meter=transferMeter(total,performance.now())
   const tick=()=>report(meter(0,performance.now()))
   tick()
   const timer=setInterval(tick,160)
   try{
    for(const f of missing){
     signal.throwIfAborted()
     const bytes=await stream(new URL('blobs/'+f.sha256,root).href,f,signal,n=>meter(n,performance.now()))
     staged.set(f.sha256,bytes)
    }
    tick()
   }catch(e){
    signal.throwIfAborted()
    if(e!=='missing_blob')throw e
    if(attempt)throw 'refresh'
    try{
     const next=await latest(index,signal)
     signal.throwIfAborted()
     ready=Promise.resolve(next)
    }catch{signal.throwIfAborted();throw 'refresh'}
    continue
   }finally{clearInterval(timer)}
   // Commit only after every missing member passed length and SHA-256 checks.
   const cache=await storage(),written:string[]=[]
   try{
    if(!cache)throw 'storage'
    for(const [hash,bytes] of staged){
     signal.throwIfAborted()
     const id=address(root,hash)
     await cache.put(id,new Response(bytes))
     written.push(id)
    }
    signal.throwIfAborted()
   }catch{
    await Promise.all(written.map(id=>cache?.delete(id).catch(()=>{})))
    signal.throwIfAborted()
    volatile=staged
   }
   return
  }
 }
 async function read(path:string|URL,init?:RequestInit){
  const name=new URL(path,location.href).pathname.split('/').pop()!
  if(['manifest.json','transit.json','tasks.json','boss-spawns.json'].includes(name))return fetch(path,init)
  const index=await book()
  if(name==='navmesh_manifest.json')return Response.json(index.data.navigation)
  const file=index.files.get(name)
  if(!file)return fetch(path,init)
  const bytes=await local(file,await storage())
  init?.signal?.throwIfAborted()
  if(!bytes)throw 'missing_blob'
  return new Response(bytes,{headers:{'Content-Length':String(file.bytes),'Content-Type':name.endsWith('.json')?'application/json':'application/octet-stream'}})
 }
 return {read,plan,download,tabMap,remember}
}
const web=edition?packReader(edition):undefined
export const packs={
 web,
 read:web?.read??((path:string|URL,init?:RequestInit)=>fetch(path,init)),
 marks:(key:string,signal:AbortSignal)=>fetch('./maps/'+key+'.json',{signal})
}
