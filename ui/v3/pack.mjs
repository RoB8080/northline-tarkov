import {playLayers,sectionSites} from './play.mjs'
import {terrain} from './terrain.mjs'
import {buildingIndex,bindOverhead,entry} from './focus.mjs'
import {separatePlants} from './vegetation.mjs'

import {planModel,bakeChunks} from './model.mjs'
import {meshJobs} from './jobs.mjs'

const decoder=new TextDecoder()
const json=buf=>JSON.parse(decoder.decode(buf))
const digest=async buf=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buf)),n=>n.toString(16).padStart(2,'0')).join('')
export async function unpack(buffer,key){
 const bytes=new Uint8Array(buffer),end=bytes.indexOf(10)
 if(end<0||end>8192)throw Error('Invalid scene header')
 const {id,index,revision}=json(bytes.subarray(0,end))
 if(id!==key||!Array.isArray(index)||index.length!==13||!/^[a-f0-9]{64}$/.test(revision))throw Error('Wrong scene')
 const files=new Map()
 let start=end+1
 for(const [name,length,hash,rawLength] of index){
  if(!Number.isSafeInteger(rawLength)||rawLength<0||rawLength>128*1024**2||files.has(name)||!Number.isSafeInteger(length)||length<0||length>buffer.byteLength-start)throw Error('Invalid scene index')
  const stream=new Blob([bytes.subarray(start,start+length)]).stream().pipeThrough(new DecompressionStream('gzip'))
  const data=await new Response(stream).arrayBuffer()
  if(data.byteLength!==rawLength)throw Error('Scene entry length')
  if(await digest(data)!==hash)throw Error('Scene checksum failed '+name)
  files.set(name,data)
  start+=length
 }
 if(start!==bytes.length)throw Error('Unexpected scene bytes')
 return Object.assign(files,{revision})
}
const packs=new WeakMap()
export const prepared=buffer=>packs.get(buffer)
export async function loadScene(key){
 const r=await fetch('./maps/'+key+'-v3.bin',{cache:'no-store'})
 if(r.status===404||r.headers.get('Content-Type')?.includes('text/html'))return null
 if(!r.ok)throw Error('Scene read failed '+key)
 const files=await unpack(await r.arrayBuffer(),key)
 const asset=async(name,binary)=>{
  const data=files.get(name)
  if(!data)throw Error('Missing '+name)
  if(name.endsWith('.gz'))return new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  return binary?data:json(data)
 }
 const bin=files.get('v3.bin'),raw=files.get('v3_meta.json'),meta=json(raw)
 if(meta.map!==key||bin.byteLength!==meta.stats.bin_bytes||meta.stats.instances!==meta.instances.length)throw Error('Scene mismatch')
 const {primary:buildings,byId}=buildingIndex(meta.buildings)
 const title={icebreaker:['破冰船','Icebreaker'],terminal:['码头','Terminal'],labyrinth:['迷宫','Labyrinth']}[key]
 if(title&&buildings.length===1) [buildings[0].name,buildings[0].en]=title
 const mask=await asset('v3_vegetation_mask.json')
 // Parent indices refer to the original array, before vegetation filtering.
 for(const item of meta.instances)if(item.shell_parent!=null){
  const parent=meta.instances[item.shell_parent]
  if(!Number.isInteger(item.shell_parent)||!Number.isFinite(parent?.upper_shell_y))throw Error('Invalid shell link')
  item.shellRoot=parent
 }
 const base=await separatePlants(meta,raw,mask)
 const landReady=terrain(asset)
 const model=bindOverhead(base,buildings)
 const sites=sectionSites(buildings)
 const plan=planModel(model,bin,buildings)
 const jobs=typeof Worker==='function'?meshJobs():null
 // Geometry preparation overlaps DEM decode and texture creation. If the
 // worker cannot start (e.g. an older webview), assemble missing chunks locally.
 const batches=jobs?bakeChunks(plan,jobs).catch(()=>{}).finally(()=>jobs.close()):null
 const [land]=await Promise.all([landReady,batches])
 if(land.bounds.map!==key||land.water.surfaces.some(s=>meta.instances[s.instance_index]?.category!=='water'))throw Error('Scene references')
 for(const b of buildings)b.entry=entry(b,base.instances)
 const play=await asset('v3_play.json')
 if(play.map!==key||play.version!==1)throw Error('Invalid play data')
 packs.set(bin,{revision:files.revision,sites,land,buildings,byId,plants:await asset('v3_vegetation.json'),play:playLayers(play),base:model,plan})
 return bin
}
