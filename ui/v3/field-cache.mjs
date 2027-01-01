import {prepareFog} from './fog-field.mjs'

// Increment when perimeter, fogOutline, survey protection or encoding changes.
export const fieldVersion=3
const store='fields',limit=14,side=1582
const bytes=new TextEncoder()
async function hash(data){
 const digest=await crypto.subtle.digest('SHA-256',data)
 return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')
}
export async function fieldKey(map,extent,version=fieldVersion){
 return version+':'+map+':'+await hash(bytes.encode(JSON.stringify([extent.playable,extent.roomIslands])))
}
function valid({box,step,w,h,data}){
 return Array.isArray(box)&&box.length===4&&box.every(Number.isFinite)&&Number.isFinite(step)&&step>0&&
  [w,h].every(n=>Number.isInteger(n)&&n>0&&n<=side)&&data instanceof Uint16Array&&
  data.length===w*h&&data.buffer.byteLength===data.byteLength
}
async function checksum({box,step,w,h,data}){
 return JSON.stringify([box,step,w,h,await hash(data)])
}
export async function matchField(record,key){
 if(record?.key!==key||!record.field||!valid(record.field))return
 if(record.check===await checksum(record.field))return record.field
}

let opening
function database(){
 if(!opening)opening=new Promise((resolve,reject)=>{
  const request=indexedDB.open('northline-map-fields',1)
  request.onupgradeneeded=()=>{
   const fields=request.result.createObjectStore(store,{keyPath:'map'})
   fields.createIndex('saved','saved')
  }
  request.onerror=()=>reject(request.error)
  let blocked=false
  request.onblocked=()=>{blocked=true;reject(Error('Blocked cache'))}
  request.onsuccess=()=>{
   const db=request.result
   if(blocked){db.close();return}
   db.onversionchange=()=>{db.close();opening=undefined}
   db.onclose=()=>{opening=undefined}
   resolve(db)
  }
 }).catch(()=>{opening=undefined})
 return opening
}

export function timed(label,start){
 const name='nl:'+label
 if(performance.getEntriesByName(name).length>=12)performance.clearMeasures(name)
 performance.measure(name,{start})
}

// Begin speculative I/O alongside the archive. Trust nothing until the
// verified play member has supplied the actual contour fingerprint.
export async function readField(map){
 const start=performance.now()
 let timeout
 try{
  const result=await Promise.race([
   database().then(db=>db&&new Promise((resolve,reject)=>{
    const req=db.transaction(store).objectStore(store).get(map)
    req.onsuccess=()=>resolve(req.result)
    req.onerror=()=>reject(req.error)
   })),
   new Promise(resolve=>{timeout=setTimeout(resolve,150)})
  ])
  timed('idb-'+(result?'read-':'miss-')+map,start)
  return result
 }catch{return undefined}
 finally{clearTimeout(timeout)}
}

// A single slot per map replaces obsolete hashes and algorithms atomically.
// At most 14 x 1582² half floats (<67 MiB). Eviction reads keys only.
async function save(map,key,field){
 try{
  if(!valid(field))return
  const check=await checksum(field),db=await database()
  if(!db)return
  const tx=db.transaction(store,'readwrite'),rows=tx.objectStore(store)
  rows.put({map,key,field,check,saved:Date.now()})
  const keys=rows.index('saved').getAllKeys()
  keys.onsuccess=()=>{
   const old=keys.result.filter(k=>k!==map)
   for(const k of old.slice(0,Math.max(0,old.length-limit+1)))rows.delete(k)
  }
  // Leave the transaction's default abort behavior intact on write failure.
 }catch{/* Quota or private browsing. The in-memory field remains usable. */}
}

export async function cachedFog(map,extent,signal,reading,compute=prepareFog){
 const start=performance.now()
 let key
 try{
  key=await fieldKey(map,extent)
  const field=await matchField(await reading,key)
  if(signal?.aborted)return
  if(field){timed('field-hit-'+map,start);return field}
 }catch{/* storage and Web Crypto are optional */}
 if(signal?.aborted)return
 const field=await compute(extent,signal)
 if(!field||signal?.aborted)return
 timed('field-build-'+map,start)
 if(key)void save(map,key,field)
 return field
}
