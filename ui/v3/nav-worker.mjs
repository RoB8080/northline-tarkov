import {packs} from '../platform/packs.ts'
import {partitionNav} from './nav-chunks.mjs'
import {navEntry,unpackNavMesh} from './nav-codec.mjs'

self.onmessage=async ({data:{id,revision,root}})=>{
 try{
  const read=async name=>{
   const response=await packs.read(new URL(name,root),{cache:'no-store'})
   if(!response.ok)throw Error('Navigation resource unavailable')
   return response
  }
  // A 404 can advance the pack index. Validate against the descriptor
  // paired with the downloaded bytes, including the scene revision.
  if(!/^[a-z0-9_]+$/.test(id))throw Error('Invalid navigation key')
  const buffer=await (await read(id+'_v3_navmesh.bin.gz')).arrayBuffer()
  const manifest=await (await read('navmesh_manifest.json?pack='+encodeURIComponent(id))).json()
  const entry=navEntry(manifest,id,revision)
  const data=partitionNav(await unpackNavMesh(buffer,entry))
  self.postMessage(data,[data.xyz.buffer,data.index.buffer])
 }catch{self.postMessage({error:true})}
}
