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
  const manifest=await (await read('navmesh_manifest.json?pack='+encodeURIComponent(id))).json()
  const entry=navEntry(manifest,id,revision)
  const buffer=await (await read(entry.file)).arrayBuffer()
  const data=partitionNav(await unpackNavMesh(buffer,entry))
  self.postMessage(data,[data.xyz.buffer,data.index.buffer])
 }catch{self.postMessage({error:true})}
}
