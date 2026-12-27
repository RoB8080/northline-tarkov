import {sceneKey} from '../ui/v3/play.mjs'
import {primaryMap} from '../ui/map-modes.ts'
import {createHash} from 'node:crypto'
import {existsSync,readFileSync,watch,type FSWatcher} from 'node:fs'
import {join} from 'node:path'
import type {ViteDevServer} from 'vite'

// Public overrides mirror Vite's resolution. The compiler writes to root/maps.
export function mapHmr(server:ViteDevServer){
 const {root,publicDir}=server.config
 const dirs=[join(publicDir,'maps'),join(root,'maps')]
 const read=(file:string)=>readFileSync(dirs.map(d=>join(d,file)).find(existsSync)??join(root,'maps',file))
 const hashes=new Map<string,string>()
 const dirty=new Set<string>()
 function versions(){
  const manifest=JSON.parse(read('manifest.json').toString())
  const next=new Map<string,string>()
  for(const entry of manifest.maps){
   const key=entry.key
   if(!/^[a-z0-9-]+$/.test(key))throw Error('Invalid map key')
   const hash=createHash('sha256').update(JSON.stringify(entry))
   const base=primaryMap(key)
   for(const file of ['transit.json','boss-spawns.json',...(sceneKey(base)?[sceneKey(base)+'-v3.bin']:[]),key+'.json',...(entry.nativeOnly?[]:[base+'.bin']),key+'.loot.json',base+'.relief.bin']){
    if(!hashes.has(file)||dirty.has(file)){
     if((file.endsWith('.relief.bin')||file.endsWith('-v3.bin'))&&!dirs.some(d=>existsSync(join(d,file)))){hashes.delete(file);continue}
     const bytes=read(file)
     if(!bytes.length)throw Error('Pending write')
     if(file.endsWith('.json')&&dirty.has(file))JSON.parse(bytes.toString())
     hashes.set(file,createHash('sha256').update(bytes).digest('hex'))
    }
    hash.update(hashes.get(file)!)
   }
   next.set(key,hash.digest('hex'))
  }
  dirty.clear()
  return next
 }
 let last=versions(),timer:NodeJS.Timeout|undefined
 function flush(){
  try{
   const changed=new Set(dirty)
   const next=versions()
   const keys=[...next.keys()].filter(k=>next.get(k)!==last.get(k)||changed.has('navmesh_manifest.json')||changed.has(sceneKey(primaryMap(k))+'_v3_navmesh.bin.gz'))
   last=next
   if(keys.length)server.ws.send({type:'custom',event:'northline:maps-updated',data:{keys}})
  }catch{server.config.logger.warn('Map write incomplete, retaining current scene')}
 }
 function changed(file:string|null){
  if(file&&!/\.(json|bin|gz)$/.test(file))return
  if(file)dirty.add(file)
  else hashes.clear()
  clearTimeout(timer);timer=setTimeout(flush,300)
 }
 const watchers=new Map<string,FSWatcher>()
 function bind(){
  for(const d of dirs){
   if(existsSync(d)&&!watchers.has(d))watchers.set(d,watch(d,(_,f)=>changed(f)))
   else if(!existsSync(d)){watchers.get(d)?.close();watchers.delete(d)}
  }
 }
 bind()
 const parent=watch(publicDir,(_,file)=>{if(file==='maps'){bind();changed(null)}})
 server.httpServer?.once('close',()=>{clearTimeout(timer);parent.close();for(const w of watchers.values())w.close()})
}
