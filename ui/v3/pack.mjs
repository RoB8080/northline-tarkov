import {indexDecks} from './co-cut.mjs'
import {playLayers,sectionSites} from './play.mjs'
import {terrain} from './terrain.mjs'
import {buildingIndex,bindOverhead,entry} from './focus.mjs'
import {separatePlants} from './vegetation.mjs'

import {planModel,bakeChunks} from './model.mjs'
import {meshJobs} from './jobs.mjs'
import {prepareInteriors} from './indoor.mjs'

import {prepareFog} from './fog-field.mjs'
import {boundary} from '../boundary.ts'
import {layout,expand} from './delta.mjs'

const decoder=new TextDecoder()
const json=buf=>JSON.parse(decoder.decode(buf))
const layouts=new Map([['v3.bin','v3_meta.json'],['v3_terrain.bin','v3_terrain.json']])

async function binary(entry,metadata,signal){
 signal?.throwIfAborted()
 let worker
 try{
  if(typeof Worker==='function')worker=new Worker(new URL('./delta-worker.mjs',import.meta.url),{type:'module'})
 }catch{/* Embedded browsers without module workers use the same decoder locally. */}
 const offsets=async()=>{
  if(!entry.codec)return
  const meta=await metadata
  return layout(entry.name==='v3.bin'?meta.prototypes:[meta],entry.size)
 }
 if(!worker)return expand(entry,await offsets())
 let cancel
 try{
  // Transfer only this gzip member. Never clone the full archive into a
  // worker. Keep its immutable slice for fallback until startup succeeds.
  const input=new Uint8Array(await entry.blob.arrayBuffer())
  signal?.throwIfAborted()
  const result=new Promise((resolve,reject)=>{
   worker.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data.buffer)
   worker.onerror=worker.onmessageerror=e=>{e.preventDefault();resolve(null)}
   cancel=()=>reject(signal.reason)
   signal?.addEventListener('abort',cancel,{once:true})
   worker.postMessage({...entry,blob:undefined,input},[input.buffer])
  })
  const send=offsets().then(table=>{if(table)worker.postMessage({table},[table.buffer])})
  const [data]=await Promise.all([result,send])
  return data??expand(entry,await offsets())
 }finally{
  if(cancel)signal?.removeEventListener('abort',cancel)
  worker.terminate()
 }
}

export async function unpack(buffer,key,signal,owned=false,report,onPlay){
 signal?.throwIfAborted()
 const bytes=new Uint8Array(buffer),end=bytes.indexOf(10)
 if(end<0||end>8192)throw Error('Invalid scene header')
 const {id,index,revision}=json(bytes.subarray(0,end))
 if(id!==key||!Array.isArray(index)||index.length!==13||!/^[a-f0-9]{64}$/.test(revision))throw Error('Wrong scene')
 const entries=new Map(),files=new Map()
 let start=end+1
 for(const row of index){
  const [name,length,hash,size,codec]=row
  if(!Array.isArray(row)||typeof name!=='string'||!(/^[a-f0-9]{64}$/.test(hash))||
   row.length!==4&&!(row.length===5&&codec==='dp1'&&layouts.has(name))||
   !Number.isSafeInteger(size)||size<0||size>128*1024**2||entries.has(name)||
   !Number.isSafeInteger(length)||length<=0||length>bytes.length-start)throw Error('Invalid scene index')
  entries.set(name,{blob:new Blob([bytes.subarray(start,start+length)]),name,hash,size,codec})
  start+=length
 }
 if(start!==bytes.length)throw Error('Unexpected scene bytes')
 if(owned)buffer.transfer?.(0)
 let verified=0
 const total=index.reduce((n,row)=>n+row[3],0)
 function accept(name,data){
  signal?.throwIfAborted()
  files.set(name,data)
  if(onPlay&&name==='v3_play.json')onPlay(json(data))
  verified+=data.byteLength
  report?.('decode',verified,total)
 }
 const other=Array.from(entries.keys()).filter(n=>!layouts.has(n)&&![...layouts.values()].includes(n))
 async function read(name){
  if(!entries.has(name))throw Error('Missing '+name)
  const data=await expand(entries.get(name))
  accept(name,data)
  return data
 }
 async function model([name,info]){
  if(!entries.has(name))throw Error('Missing '+name)
  const metadata=read(info).then(json)
  const [data,meta]=await Promise.all([binary(entries.get(name),metadata,signal),metadata])
  if(name==='v3.bin')files.meta=meta
  accept(name,data)
 }
 await Promise.all([...Array.from(layouts,model),...other.map(read)])
 return Object.assign(files,{revision})
}
const packs=new WeakMap()
export const prepared=buffer=>packs.get(buffer)
export function retire(buffer){
 if(packs.delete(buffer))buffer.transfer?.(0)
}
export async function loadScene(key,signal,report){
 const r=await fetch('./maps/'+key+'-v3.bin',{cache:'no-store',signal})
 if(r.status===404||r.headers.get('Content-Type')?.includes('text/html'))return null
 if(!r.ok)throw Error('Scene read failed '+key)
 const archive=await r.arrayBuffer()
 signal?.throwIfAborted()
 report?.('decode')
 let play,fog
 // Overlap the distance field with the large members' decode and mesh jobs.
 const files=await unpack(archive,key,signal,true,report,data=>{
  play=data
  if(boundary().style==='fog'&&typeof Worker==='function'&&play?.map===key&&play.version===1&&play.extent?.clip?.length)
   fog=prepareFog(play.extent,signal)
 })
 signal?.throwIfAborted()
 const asset=async(name,binary)=>{
  const data=files.get(name)
  if(!data)throw Error('Missing '+name)
  if(name.endsWith('.gz'))return new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  return binary?data:json(data)
 }
 const bin=files.get('v3.bin'),raw=files.get('v3_meta.json'),meta=files.meta
 if(meta.map!==key||bin.byteLength!==meta.stats.bin_bytes||meta.stats.instances!==meta.instances.length)throw Error('Scene mismatch')
 report?.('assemble')
 const {primary:buildings,byId}=buildingIndex(meta.buildings,meta.map)
 const mask=await asset('v3_vegetation_mask.json')
 // Parent indices refer to the original array, before vegetation filtering.
 for(const item of meta.instances)if(item.shell_parent!=null){
  const parent=meta.instances[item.shell_parent]
  if(!Number.isInteger(item.shell_parent)||!Number.isFinite(parent?.upper_shell_y))throw Error('Invalid shell link')
  item.shellRoot=parent
 }
 const decks=indexDecks(meta,buildings)
 const base=await separatePlants(meta,raw,mask)
 signal?.throwIfAborted()
 files.delete('v3_meta.json')
 raw.transfer?.(0)
 let finished=0,total=1
 const complete=()=>{if(!signal?.aborted)report?.('assemble',++finished,total)}
 const landReady=terrain(asset).then(land=>{complete();return land})
 const model=bindOverhead(base,buildings)
 const plan=planModel(model,bin,buildings)
 const sites=sectionSites(buildings)
 total+=plan.chunks.length+plan.facades.length
 const jobs=typeof Worker==='function'?meshJobs():null
 // Geometry preparation overlaps DEM decode and texture creation. If the
 // worker cannot start (e.g. an older webview), assemble missing chunks locally.
 const stop=()=>jobs?.close()
 signal?.addEventListener('abort',stop,{once:true})
 const batches=jobs?bakeChunks(plan,jobs,complete).catch(()=>{}).finally(()=>jobs.close()):null
 const [land,field]=await Promise.all([landReady,fog,batches,prepareInteriors(buildings,plan,signal)]).finally(()=>{
  signal?.removeEventListener('abort',stop)
  stop()
 })
 if(signal?.aborted){land.dispose();signal.throwIfAborted()}
 if(land.bounds.map!==key||land.water.surfaces.some(s=>meta.instances[s.instance_index]?.category!=='water'))throw Error('Scene references')
 for(const b of buildings)b.entry=entry(b,base.instances)
 if(play?.map!==key||play.version!==1)throw Error('Invalid play data')
 const plants=await asset('v3_vegetation.json')
 files.clear()
 packs.set(bin,{field,decks,revision:files.revision,sites,land,buildings,byId,plants,play:playLayers(play),base:model,plan})
 return bin
}
