import {signedInstaller,signedPortable} from './signed-installer.mjs'
import {exportAssets,hash,mapVersion} from './distribution-assets.mjs'
import {readFileSync,writeFileSync,cpSync,mkdirSync,readdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {spawnSync} from 'node:child_process'
import {pathToFileURL} from 'node:url'
import {verifyEmbedded} from './verify-embedded.mjs'
import {sceneKey} from '../ui/v3/play.mjs'


const read=path=>JSON.parse(readFileSync(path,'utf8'))
export function catalogue(root){
 const maps={}
 const names=new Set(readdirSync(root))
 for(const {key} of read(root+'/manifest.json').maps){
  const id=sceneKey(({'night-factory':'factory','ground-zero-21':'ground-zero'})[key]??key)
  const pack=maps[id]??={keys:[],files:[]}
  if(!pack.keys.length)pack.files.push(id+'-v3.bin',id+'_v3_navmesh.bin.gz')
  pack.keys.push(key)
  for(const file of [key+'.json',key+'.loot.json',key+'.bin',key+'.relief.bin']){
   if(names.has(file)||file.endsWith('.json'))pack.files.push(file)
  }
 }
 const index=new Set()
 for(const pack of Object.values(maps)){
  pack.files=pack.files.map(name=>{
   if(!/^[a-z0-9_-]+\.(?:json|loot\.json|(?:relief\.)?bin(?:\.gz)?)$/.test(name)||index.has(name))throw Error(name)
   index.add(name)
   const bytes=readFileSync(root+'/'+name)
   if(!bytes.length)throw Error(name)
   return {name,bytes:bytes.length,sha256:hash(bytes)}
  })
 }
 for(const name of names)if(/\.bin(?:\.gz)?$/.test(name)&&!index.has(name))throw Error('Orphan '+name)
 const navigation=read(root+'/navmesh_manifest.json')
 return {schema:2,version:mapVersion(maps,navigation),maps,navigation}
}
export function offlineMarks({marks,marksByMode}){
 return marks?JSON.stringify({marks,marksByMode}):''
}
export function prepare(source,out){
 const manifest=catalogue(source+'/maps')
 const files=new Set(Object.values(manifest.maps).flatMap(p=>p.files.map(f=>f.name)))
 if(JSON.stringify(read(source+'/maps/progress.json'))!==JSON.stringify({at:'',active:[],done:[],objectives:[]}))throw Error('Private progress')
 // Fresh staging directory. Keep short task indexes at the same URLs for offline quest details.
 mkdirSync(out,{recursive:true})
 if(readdirSync(out).length)throw Error('Staging directory must be empty')
 cpSync(source,out,{recursive:true,filter:p=>!files.has(p.split(/[\\/]/).pop())})
 for(const name of files){
  const {marks,marksByMode}=name.endsWith('.json')&&!name.endsWith('.loot.json')?read(source+'/maps/'+name):{}
  writeFileSync(out+'/maps/'+name,offlineMarks({marks,marksByMode}))
 }
 writeFileSync(out+'/packs.json',JSON.stringify(manifest))
 return manifest
}
function run(cmd,args,env=process.env){
 env=Object.fromEntries(Object.entries(env).filter(([key])=>!key.startsWith("TAURI_SIGNING_")))
 const r=spawnSync(cmd,args,{stdio:'inherit',env})
 if(r.status!==0)throw Error(cmd+' failed')
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 process.env.NORTHLINE_CDN_BASE||='https://dl.imsjj.xyz'
 const base=resolve('.local/map-release')
 mkdirSync(base,{recursive:true})
 const stage=base+'/stage-'+Date.now()
 run(process.execPath,['node_modules/vite/bin/vite.js','build'])
 const manifest=prepare('dist',stage)
 const target=resolve(process.env.NORTHLINE_SLIM_TARGET||base+'/target')
 if(target.toLowerCase()===resolve('src-tauri/target').toLowerCase())throw Error('Use an isolated slim target')
 run('cargo',['build','--locked','--offline','--release','--features','custom-protocol,slim-maps','--manifest-path','src-tauri/Cargo.toml','--target-dir',target],{...process.env,NORTHLINE_SLIM_DIST:stage})
 const exe=target+'/release/northline.exe'
 const bytes=readFileSync(exe)
 verifyEmbedded(exe,stage)
 if(bytes.length>50*1024*1024||bytes[0]!==77||bytes[1]!==90)throw Error('Unexpected slim executable')
 const dest=resolve(process.argv[2]||'.local/cdn')
 const setup=signedInstaller(target)
 const portable={slim:signedPortable('slim',bytes,target)}
 // Keep embedded installations offline-capable across a self-update.
 run('cargo',['build','--locked','--offline','--release','--features','custom-protocol','--manifest-path','src-tauri/Cargo.toml','--target-dir',target])
 verifyEmbedded(exe,'dist')
 portable.embedded=signedPortable('embedded',readFileSync(exe),target)
 if(process.env.NORTHLINE_STORE_EXE)portable.store=signedPortable('store',readFileSync(process.env.NORTHLINE_STORE_EXE),target)
 exportAssets(dest,'dist/maps',manifest,bytes,process.env,setup,portable)
 console.log(dest,manifest.version,bytes.length,hash(bytes))
}
