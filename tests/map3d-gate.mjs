import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'

// Run against a recording with two passes of the same camera path:
// node tests/map3d-gate.mjs <recording.json>
export function checkMapFrames({report,errors},maxLinkMs=50){
 assert.deepEqual(errors,[])
 const maps=new Map()
 let disposed=0,shadows=0
 for(const {id,width,idle,zoom,frames,stats,old} of report){
  const key=width+'/'+id
  assert.equal(stats.gl,0,key+' WebGL error')
  assert.equal(idle,0,key+' drew while idle')
  assert.ok(frames.length>=12&&zoom.length,key+' missing interaction')
  for(const frame of zoom.concat(frames)){
   assert.ok(frame.link>=0&&frame.link<maxLinkMs,key+' synchronous link wait')
   if(frame.shadow>0)shadows++
  }
  // A collected WeakRef is inconclusive. Require a positive observation too.
  if(old.geometries!=null){
   assert.equal(old.geometries,0,key+' old geometries')
   assert.equal(old.textures,0,key+' old textures')
   disposed++
  }
  const bytes=stats.buffer+stats.texture+stats.rbo
  assert.ok(Number.isFinite(bytes)&&bytes>0,key+' invalid GPU allocation sample')
  const first=maps.get(key)
  if(!first)maps.set(key,{bytes,count:1})
  else{
   first.count++
   assert.ok(bytes<=first.bytes*1.1+16*1024*1024,key+' growing GL allocations')
  }
 }
 assert.ok(disposed>0&&shadows>0,'missing disposal or shadow evidence')
 for(const [key,{count}] of maps)assert.ok(count>=2,key+' missing repeat')
 return {maps:maps.size,disposed,shadows}
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 console.log(checkMapFrames(JSON.parse(readFileSync(process.argv[2],'utf8'))))
}
