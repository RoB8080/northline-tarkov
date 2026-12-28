import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,cpSync,mkdirSync,readdirSync,copyFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {spawnSync} from 'node:child_process'
import {pathToFileURL} from 'node:url'
import {verifyEmbedded} from './verify-embedded.mjs'
import {sceneKey} from '../ui/v3/play.mjs'

const hash=data=>createHash('sha256').update(data).digest('hex')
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
 return {schema:1,version:hash(JSON.stringify(maps)).slice(0,20),maps}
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
  const marks=name.endsWith('.json')&&!name.endsWith('.loot.json')?read(source+'/maps/'+name).marks:undefined
  writeFileSync(out+'/maps/'+name,marks?JSON.stringify({marks}):'')
 }
 writeFileSync(out+'/packs.json',JSON.stringify(manifest))
 return manifest
}
function run(cmd,args,env=process.env){
 const r=spawnSync(cmd,args,{stdio:'inherit',env})
 if(r.status!==0)throw Error(cmd+' failed')
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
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
 const root=dest+'/packs/'+manifest.version
 const releases=dest+'/releases'
 mkdirSync(root,{recursive:true})
 mkdirSync(releases,{recursive:true})
 const sums=[]
 for(const pack of Object.values(manifest.maps))for(const f of pack.files){
  const path=root+'/'+f.name
  copyFileSync('dist/maps/'+f.name,path)
  if(hash(readFileSync(path))!==f.sha256)throw Error(f.name)
  sums.push(f.sha256+'  packs/'+manifest.version+'/'+f.name)
 }
 copyFileSync(stage+'/packs.json',dest+'/packs/manifest.json')
 sums.push(hash(readFileSync(stage+'/packs.json'))+'  packs/manifest.json')
 writeFileSync(releases+'/Northline.exe',bytes)
 writeFileSync(releases+'/使用说明.txt','Northline\r\n地图按需下载。离线使用可将对应版本的地图文件放入程序同级 maps 目录。\r\n')
 run('powershell.exe',['-NoProfile','-Command',`$ErrorActionPreference='Stop';Set-Location -LiteralPath $env:NORTHLINE_EXPORT;Compress-Archive -LiteralPath 'Northline.exe',([string]::Concat([char[]](20351,29992,35828,26126))+'.txt') -DestinationPath Northline-win64.zip -Force`],{...process.env,NORTHLINE_EXPORT:releases})
 for(const f of ['Northline.exe','Northline-win64.zip'])sums.push(hash(readFileSync(releases+'/'+f))+'  releases/'+f)
 writeFileSync(dest+'/SHA256SUMS',sums.join('\n')+'\n')
 console.log(dest,manifest.version,bytes.length,hash(bytes))
}
