// Shared by the main thread, the navigation worker and the route worker.
type Entry={name:string;sha256:string;bytes:number}
type Index={schema:number;version:string;maps:Record<string,{files:Entry[]}>;navigation:{schema:string}}
type Edition={base:string;version:string;digest:string}
declare const __WEB_PACKS__:Edition
const edition=typeof __WEB_PACKS__==='undefined'?undefined:__WEB_PACKS__
const cacheName='northline-packs-v2'
export async function verified(url:string,hash:string,length?:number,signal?:AbortSignal){
 const cache=await globalThis.caches?.open(cacheName).catch(()=>undefined)
 const id=new URL('/.northline/sha256/'+hash,url).href
 const hit=await cache?.match(id).catch(()=>undefined)
 async function check(response:Response){
  if(!response.ok)return
  const bytes=await response.arrayBuffer()
  if(length!==undefined&&bytes.byteLength!==length)return
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
  if(Array.from(digest,x=>x.toString(16).padStart(2,'0')).join('')!==hash)return
  return bytes
 }
 signal?.throwIfAborted()
 if(hit){
  const bytes=await check(hit).catch(()=>undefined)
  if(bytes)return bytes
  await cache?.delete(id).catch(()=>{})
 }
 const res=await fetch(url,{signal,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',cache:'no-store'})
 if(res.status===404)throw 'missing_blob'
 if(!res.ok)throw 'network'
 const bytes=await check(res)
 if(!bytes)throw 'hash'
 // Quotas or private browsing may deny persistence. The verified response is still usable.
 await cache?.put(id,new Response(bytes)).catch(()=>{})
 return bytes
}
type PackIndex={files:Map<string,Entry>;navigation:Index['navigation']}
function parse(raw:ArrayBuffer){
 const data:Index=JSON.parse(new TextDecoder().decode(raw))
 if(data.schema!==2||data.navigation?.schema!=='NNV1'||!data.maps||!Object.keys(data.maps).length)throw 'version'
 const files=new Map<string,Entry>()
 for(const map of Object.values(data.maps))for(const f of map.files){
  if(!/^[a-z0-9_-]+\.(?:json|loot\.json|(?:relief\.)?bin(?:\.gz)?)$/.test(f.name)||files.has(f.name)||
   !/^[0-9a-f]{64}$/.test(f.sha256)||!Number.isSafeInteger(f.bytes)||f.bytes<=0||f.bytes>128*1024*1024)throw 'version'
  files.set(f.name,f)
 }
 return {data,index:{files,navigation:data.navigation}}
}
export function packReader(config:Edition){
 let ready:Promise<PackIndex>|undefined
 function initial(root:URL){
  return ready??=verified(new URL('packs.json',root).href,config.digest).then(raw=>{
   const {data,index}=parse(raw)
   if(data.version!==config.version)throw 'version'
   return index
  }).catch(e=>{ready=undefined;throw e})
 }
 async function latest(root:URL,previous:PackIndex){
  // Only the configured distribution origin may supply the replacement index.
  const res=await fetch(new URL(config.base+'manifest.json',root),{cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'})
  if(!res.ok)throw 'refresh'
  const raw=await res.arrayBuffer()
  if(raw.byteLength>524288)throw 'refresh'
  const {data,index}=parse(raw)
  const bytes=new TextEncoder().encode(JSON.stringify({maps:data.maps,navigation:data.navigation}))
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
  const version=Array.from(digest.slice(0,10),x=>x.toString(16).padStart(2,'0')).join('')
  if(data.version!==version||[...previous.files.keys()].some(k=>!index.files.has(k)))throw 'refresh'
  return index
 }
 return async function read(path:string|URL,init?:RequestInit){
  const url=new URL(path,location.href)
  const root=new URL('../',url)
  const name=url.pathname.split('/').pop()!
  const original=initial(root)
  const index=await original
  if(name==='navmesh_manifest.json')return Response.json(index.navigation)
  if(!index.files.has(name))return fetch(path,init)
  const signal=init?.signal??undefined
  async function member(book:PackIndex){
   const file=book.files.get(name)!
   const endpoint=new URL(config.base+'blobs/'+file.sha256,root)
   const bytes=await verified(endpoint.href,file.sha256,file.bytes,signal)
   signal?.throwIfAborted()
   return new Response(bytes,{headers:{'Content-Length':String(file.bytes),'Content-Type':name.endsWith('.json')?'application/json':'application/octet-stream'}})
  }
  try{return await member(index)}catch(error){
   if(error!=='missing_blob')throw error
   signal?.throwIfAborted()
   // Parallel requests for the same generation share a single refresh.
   if(ready===original)ready=latest(root,index).catch(()=>{ready=original;throw 'refresh'})
   try{return await member(await ready!)}catch(e){
    signal?.throwIfAborted()
    throw e==='hash'?e:'refresh'
   }
  }
 }
}
const readPack=edition?packReader(edition):(path:string|URL,init?:RequestInit)=>fetch(path,init)
// A lightweight, local marks index can be used before downloading a scene.
export const packs={
 read:readPack,
 marks:(key:string,signal:AbortSignal)=>fetch('./maps/'+key+'.json',{signal})
}
