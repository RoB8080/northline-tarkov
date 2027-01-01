import {packs} from '../platform/packs.ts'
import {boundary} from '../boundary.ts'
import {readField,timed} from './field-cache.mjs'

// One compressed archive, never a second assembled world. Supersession
// aborts the old reader and waits for it to settle before starting the next.
export function singleSlot(start,ttl=12000){
 let held,tail=Promise.resolve()
 function clear(){
  if(!held)return
  held.ctrl.abort()
  clearTimeout(held.timer)
  held=undefined
 }
 function warm(key){
  if(held?.key===key)return
  clear()
  const ctrl=new AbortController()
  const job=tail.then(()=>ctrl.signal.aborted?undefined:start(key,ctrl.signal)).catch(()=>undefined)
  tail=job.then(()=>{})
  held={key,ctrl,job,timer:setTimeout(clear,ttl)}
 }
 async function take(key,signal){
  if(held?.key!==key){clear();return}
  const entry=held
  held=undefined
  clearTimeout(entry.timer)
  const cancel=()=>entry.ctrl.abort()
  if(signal?.aborted)cancel()
  signal?.addEventListener('abort',cancel,{once:true})
  try{return await entry.job}
  finally{signal?.removeEventListener('abort',cancel)}
 }
 return {clear,warm,take}
}
const maxArchive=48*1024**2
async function fetchMap(key,signal,preview){
 const start=performance.now()
 const record=boundary().style==='fog'?readField(key):undefined
 const r=await packs.read('./maps/'+key+'-v3.bin',{cache:'no-store',signal,
  ...(preview?{redirect:'error',mode:'same-origin',priority:'low'}:{})})
 if(r.status===404||r.headers.get('Content-Type')?.includes('text/html'))return
 if(!r.ok)throw Error('Scene read failed '+key)
 if(preview&&Number(r.headers.get('Content-Length'))>maxArchive){
  await r.body?.cancel()
  return
 }
 const archive=await r.arrayBuffer()
 if(preview&&(!archive.byteLength||archive.byteLength>maxArchive))return
 timed((preview?'prefetch-':'read-')+key,start)
 return {record,archive}
}
const slot=singleSlot((key,signal)=>fetchMap(key,signal,true))
export function warmMap(key){
 // Do not call pack_get: only explicit navigation may provision missing packs.
 if(/^[a-z0-9_]+$/.test(key))slot.warm(key)
}
export const clearMaps=slot.clear
export async function readMap(key,signal){
 const start=performance.now()
 const ready=await slot.take(key,signal)
 signal?.throwIfAborted()
 if(ready){timed('reuse-'+key,start);return ready}
 return fetchMap(key,signal,false)
}
