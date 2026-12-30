import {createHash} from 'node:crypto'
import {copyFileSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {zip} from './distribution-zip.mjs'
import {recovery} from './recovery.mjs'

export const hash=data=>createHash('sha256').update(data).digest('hex')
export const mapVersion=(maps,navigation)=>hash(JSON.stringify({maps,navigation})).slice(0,20)
export const assets=l=>[l.exe,l.zip,l.all,l.guide,...(l.setup?[l.setup,l.sig]:[]),...Object.values(l.maps),...Object.values(l.portable??{}).filter(a=>a.path!==l.exe.path)]
export function releaseId(latest){
 const {version,notes,github,date}=latest
 return hash(JSON.stringify([version,notes,github,date,...(latest.setup?[latest.appVersion,latest.base]:[]),...Object.values(latest.portable??{}).map(a=>hash(a.signature)),...assets(latest).map(a=>[Object.values(latest.maps).includes(a)?a.sha256+'.zip':a.path.split('/').at(-1),a.sha256])])).slice(0,20)
}
export function updaterManifest(l){
 if(!l.setup)return null
 if(!/^https:\/\/[\w.-]+(:\d+)?(\/[\w.-]+)*$/.test(l.base)||l.setup.path!=='releases/'+l.release+'/Northline-Setup.exe'||
    l.sig.path!==l.setup.path+'.sig'||hash(l.signature)!==l.sig.sha256)throw Error('Invalid updater metadata')
 return JSON.stringify({version:l.appVersion,notes:l.notes,pub_date:l.date+'T00:00:00Z',
  platforms:{'windows-x86_64':{url:l.base+'/'+l.setup.path,signature:l.signature}}})
}
export function exportAssets(dest,root,manifest,exe,env=process.env,installer,portable){
 const base=env.NORTHLINE_CDN_BASE?.replace(/\/+$/,'')||''
 const search='https://github.com/search?q=northline-tarkov&type=repositories'
 const github=env.NORTHLINE_GITHUB_RELEASES||(env.GITHUB_REPOSITORY?'https://github.com/'+env.GITHUB_REPOSITORY+'/releases':search)
 if(github!==search&&!/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/releases\/?$/.test(github))throw Error('Expected GitHub releases URL')
 if(base&&(!/^https:\/\/[\w.-]+(:\d+)?(\/[\w.-]+)*$/.test(base)||new URL(base).pathname.includes('..')))throw Error('Expected public HTTPS CDN base')
 const data=Buffer.from(JSON.stringify(manifest))
 const files=Object.values(manifest.maps).flatMap(p=>p.files)
 const blobs=new Map(),sums=[]
 mkdirSync(dest+'/packs/blobs',{recursive:true})
 for(const f of files){
  const path='packs/blobs/'+f.sha256
  const bytes=readFileSync(root+'/'+f.name)
  if(hash(bytes)!==f.sha256)throw Error(f.name)
  if(!blobs.has(path)){
   writeFileSync(dest+'/'+path,bytes)
   blobs.set(path,f.sha256)
  }
 }
 const releases=dest+'/releases'
 mkdirSync(releases,{recursive:true})
 function asset(path){
  const bytes=readFileSync(releases+'/'+path)
  return {path,bytes:bytes.length,sha256:hash(bytes)}
 }
 function bundle(path,list,index=data){
  zip(releases+'/'+path,[['manifest.json',()=>index],...list.map(f=>[f.name,()=>readFileSync(dest+'/packs/blobs/'+f.sha256)])])
  return asset(path)
 }
 if(installer){
  mkdirSync(dest+'/updater',{recursive:true})
  writeFileSync(releases+'/Northline-Setup.exe',installer.bytes)
  writeFileSync(releases+'/Northline-Setup.exe.sig',installer.signature)
 }
 const guide=Buffer.from('\uFEFFNorthline\r\n安装版和便携版均可在设置中检查更新。便携版请放在可写目录。地图按需下载。离线时请在地图管理中导入同版本的单图或全量 ZIP，无需解压。\r\n恢复页：'+base+'/index.html'+(base?'':'（位于分发站点根目录）')+'\r\n备用下载：'+github+'\r\n')
 writeFileSync(releases+'/Northline.exe',exe)
 writeFileSync(releases+'/使用说明.txt',guide)
 zip(releases+'/Northline-win64.zip',[['Northline.exe',()=>exe],['使用说明.txt',()=>guide]])
 const maps={}
 for(const [id,pack] of Object.entries(manifest.maps)){
  // A single-map archive must not change when another map ships.
  const mapsOne={[id]:pack}, navigation={...manifest.navigation,maps:{[id]:manifest.navigation.maps[id]}}
  const single=Buffer.from(JSON.stringify({schema:2,version:mapVersion(mapsOne,navigation),maps:mapsOne,navigation}))
  maps[id]={keys:pack.keys,...bundle('Northline-map-'+id+'.zip',pack.files,single)}
 }
 const latest={schema:2,date:new Date().toISOString().slice(0,10),version:manifest.version,notes:env.NORTHLINE_RELEASE_NOTES||'',github,
  exe:asset('Northline.exe'),zip:asset('Northline-win64.zip'),guide:asset('使用说明.txt'),all:bundle('Northline-maps.zip',files),maps,previous:null}
 if(installer)Object.assign(latest,{base,appVersion:installer.version,signature:installer.signature,setup:asset("Northline-Setup.exe"),sig:asset("Northline-Setup.exe.sig")})
 if(portable){
  if(!installer||!portable.slim)throw Error('Missing portable release metadata')
  latest.portable={}
  for(const [kind,artifact] of Object.entries(portable)){
   if(!['embedded','store','slim'].includes(kind)||artifact.version!==installer.version||!artifact.signature)throw Error('Bad portable variant')
   const name=kind==='slim'?'Northline.exe':'Northline-'+kind+'.exe'
   if(kind==='slim'){
    if(!artifact.bytes.equals(exe))throw Error('Portable payload mismatch')
   }else writeFileSync(releases+'/'+name,artifact.bytes)
   latest.portable[kind]={...asset(name),signature:artifact.signature}
  }
 }
 latest.release=releaseId(latest)
 const prefix='releases/'+latest.release+'/'
 mkdirSync(dest+'/'+prefix,{recursive:true})
 for(const a of assets(latest)){
  const source=releases+'/'+a.path
  if(Object.values(maps).includes(a)){
   mkdirSync(dest+'/packs/archives',{recursive:true})
   a.path='packs/archives/'+a.sha256+'.zip'
   copyFileSync(source,dest+'/'+prefix+source.split('/').at(-1))
  }else a.path=prefix+a.path
  copyFileSync(source,dest+'/'+a.path)
  sums.push([a.path,a.sha256])
 }
 if(latest.portable)latest.portable.slim.path=latest.exe.path
 for(const [path,bytes] of [...(installer?[['updater/latest.json',updaterManifest(latest)]]:[]),['packs/manifest.json',data],[prefix+'manifest.json',data],[prefix+'release.json',JSON.stringify(latest)],['index.html',recovery(latest)],['latest.json',JSON.stringify(latest)]]){
  writeFileSync(dest+'/'+path,bytes)
  sums.push([path,hash(bytes)])
 }
 writeFileSync(dest+'/SHA256SUMS',[...blobs,...sums].map(([path,digest])=>digest+'  '+path+'\n').join(''))
 return latest
}
