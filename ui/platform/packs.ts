// Shared by the main thread, the navigation worker and the route worker.
type Entry={name:string;sha256:string;bytes:number}
type Index={schema:number;version:string;maps:Record<string,{files:Entry[]}>;navigation:unknown}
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
 if(!res.ok)throw 'network'
 const bytes=await check(res)
 if(!bytes)throw 'hash'
 // Quotas or private browsing may deny persistence. The verified response is still usable.
 await cache?.put(id,new Response(bytes)).catch(()=>{})
 return bytes
}
let ready:Promise<{files:Map<string,Entry>;navigation:unknown}>|undefined
function manifest(root:URL,config:Edition){
 return ready??=verified(new URL('packs.json',root).href,config.digest).then(raw=>{
  const data:Index=JSON.parse(new TextDecoder().decode(raw))
  if(data.schema!==2||data.version!==config.version)throw 'version'
  const files=new Map<string,Entry>()
  for(const map of Object.values(data.maps))for(const f of map.files){
   if(files.has(f.name)||!/^([0-9a-f]{64})$/.test(f.sha256)||!Number.isSafeInteger(f.bytes)||f.bytes<=0)throw 'version'
   files.set(f.name,f)
  }
  return {files,navigation:data.navigation}
 }).catch(e=>{ready=undefined;throw e})
}
async function readPack(path:string|URL,init?:RequestInit){
 if(!edition)return fetch(path,init)
 const url=new URL(path,location.href)
 const root=new URL('../',url)
 const name=url.pathname.split('/').pop()!
 const index=await manifest(root,edition)
 if(name==='navmesh_manifest.json')return Response.json(index.navigation)
 const file=index.files.get(name)
 if(!file)return fetch(path,init)
 const endpoint=new URL(edition.base+'blobs/'+file.sha256,root)
 const bytes=await verified(endpoint.href,file.sha256,file.bytes,init?.signal??undefined)
 init?.signal?.throwIfAborted()
 return new Response(bytes,{headers:{'Content-Length':String(file.bytes),'Content-Type':name.endsWith('.json')?'application/json':'application/octet-stream'}})
}
// A lightweight, local marks index can be used before downloading a scene.
export const packs={
 read:readPack,
 marks:(key:string,signal:AbortSignal)=>fetch('./maps/'+key+'.json',{signal})
}
