// v1 is independent of the legacy schema-2 /packs feed.
import {gzipSync} from 'node:zlib'
import {createPrivateKey,createPublicKey,sign} from 'node:crypto'
import {mkdirSync,readFileSync,readdirSync,writeFileSync,realpathSync} from 'node:fs'
import {resolve,dirname,relative,isAbsolute} from 'node:path'
import {pathToFileURL} from 'node:url'
import {spawnSync} from 'node:child_process'
import {catalogue} from './map-distribution.mjs'
import {hash} from './distribution-assets.mjs'
import {zip} from './distribution-zip.mjs'
import {signedInstaller} from './signed-installer.mjs'

const json=x=>Buffer.from(JSON.stringify(x))
const write=(file,bytes)=>{mkdirSync(dirname(file),{recursive:true});writeFileSync(file,bytes)}
export function envelope(id,keys,files,key){
 const generation=hash(json(files))
 const payload=JSON.stringify({schema:1,id,keys,generation,files})
 return {payload,signature:sign(null,Buffer.from(payload),key).toString('base64')}
}
export function generate(dir,key,source='maps'){
 const book=catalogue(source), index={}, data=[]
 const read=name=>readFileSync(source+'/'+name)
 function add(files,name,bytes){
  if(name.endsWith('.json'))bytes=gzipSync(bytes,{level:9})
  const sha256=hash(bytes)
  write(dir+'/blobs/'+sha256,bytes)
  files.push({name,bytes:bytes.length,sha256})
 }
 for(const [id,pack] of Object.entries(book.maps)){
  const files=[]
  for(const {name} of pack.files){
   const b=read(name)
   if(name.endsWith('.loot.json'))add(data,name,b)
   else if(name.endsWith('.json')){
    const {marks,marksByMode,lootCounts,...geometry}=JSON.parse(b)
    add(data,'marks-'+name,json({marks,marksByMode,lootCounts}))
    add(files,name,json(geometry))
   }else add(files,name,b)
  }
  // Bind navigation metadata to the geometry generation.
  add(files,'nav-'+id+'.json',json({...book.navigation,maps:{[id]:book.navigation.maps[id]}}))
  index[id]=envelope(id,pack.keys,files,key)
 }
 for(const name of ['manifest','tasks','boss-spawns','transit','v3-manifest'])add(data,name+'.json',read(name+'.json'))
 for(const name of ['shared','pve','regular','pvp-season'])add(data,name+'.pack',readFileSync('public/catalog/'+name+'.pack'))
 for(const name of ['loot-tables','objective-text','content-en','seasonal-s1']){
  add(data,name+'.json',readFileSync((name==='seasonal-s1'?'overrides/':'ui/')+name+'.json'))
 }
 index.data=envelope('data',[],data,key)
 write(dir+'/manifest.json',json(index))
 return index
}
export function seed(dir,index,root,preset){
 const chosen=Object.keys(index).filter(id=>id!=='data')
 if(chosen.length!==14||!['starter','thin','full'].includes(preset))throw Error('Invalid preset or incomplete catalogue')
 const ids=preset==='thin'?[]:['data',...chosen.filter(id=>preset==='full'||!['end_of_line','labs','labyrinth'].includes(id))]
 const names=new Set()
 for(const id of ids)for(const f of JSON.parse(index[id].payload).files){
  const bytes=readFileSync(dir+'/blobs/'+f.sha256)
  if(hash(bytes)!==f.sha256||bytes.length!==f.bytes)throw Error(f.name)
  write(root+'/blobs/'+f.sha256,bytes)
  names.add('blobs/'+f.sha256)
 }
 // Seed never overwrites a user's active pointers on reinstall.
 write(root+'/seed.json',json({index,ids}))
 return [...names,'seed.json']
}
function main(preset='starter'){
 if(!['starter','full','thin','feed'].includes(preset))throw Error('Expected starter, full, thin or feed')
 if(!process.env.NORTHLINE_STORE_KEY)throw Error('Set NORTHLINE_STORE_KEY to an external Ed25519 key path')
 const path=realpathSync(process.env.NORTHLINE_STORE_KEY)
 const rel=relative(realpathSync('.'),path)
 if(!isAbsolute(rel)&&!rel.startsWith('..'+(process.platform==='win32'?'\\':'/')))throw Error('Store key must live outside repository')
 const key=createPrivateKey(readFileSync(path))
 if(key.asymmetricKeyType!=='ed25519')throw Error('Expected Ed25519')
 const pub=createPublicKey(key).export({format:'der',type:'spki'}).subarray(-32).toString('base64')
 const out=resolve('.local/store-'+preset)
 mkdirSync(out,{recursive:true})
 if(readdirSync(out).length)throw Error('Use empty output directory: '+out)
 const cdn=out+'/cdn/data/v1',pool=out+'/NorthlineData/store'
 const index=generate(cdn,key)
 if(preset==='feed')return
 const files=seed(cdn,index,pool,preset)
 const target=resolve('src-tauri/target')
 const env={...process.env,NORTHLINE_STORE_PUBLIC_KEY:pub,CARGO_TARGET_DIR:target}
 delete env.NORTHLINE_STORE_KEY
 for(const k of Object.keys(env))if(k.startsWith('TAURI_SIGNING_'))delete env[k]
 for(const [command,args] of [[process.execPath,['node_modules/vite/bin/vite.js','build','--mode','store']],['cargo',['build','--locked','--release','--manifest-path','src-tauri/Cargo.toml','--features','iso-store']]]){
  if(spawnSync(command,args,{env,stdio:'inherit'}).status!==0)throw Error('Build failed')
 }
 const shell=resolve('.local/iso-shell')
 for(const dir of ['maps','data','catalog']){
  for(const name of readdirSync(shell+'/'+dir))if(readFileSync(shell+'/'+dir+'/'+name).length)throw Error('Embedded data: '+name)
 }
 const exe=readFileSync(target+'/release/northline.exe')
 write(out+'/northline.exe',exe)
 zip(out+'/Northline-win64.zip',[['northline.exe',()=>exe],...files.map(n=>['NorthlineData/store/'+n,()=>readFileSync(pool+'/'+n)])])
 const setup=signedInstaller(target,'iso-store',{[pool+'/']:'NorthlineData/store/'})
 write(out+'/Northline-Setup.exe',setup.bytes)
 write(out+'/Northline-Setup.exe.sig',setup.signature)
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main(process.argv[2])
