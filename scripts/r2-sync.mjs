import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {updaterManifest,assets,hash,mapVersion,releaseId} from './distribution-assets.mjs'
import {recovery,mirror} from './recovery.mjs'
import {store} from './r2-store.mjs'

const immutable='public, max-age=31536000, immutable'
const pointer='no-cache, max-age=0, must-revalidate'
const valid=id=>/^[0-9a-f]{20}$/.test(id)
const managed=/^(?:packs\/archives\/[a-f0-9]{64}\.zip|packs\/blobs\/[a-f0-9]{64}|releases\/[a-f0-9]{20}\/(?:release\.json|manifest\.json|使用说明\.txt|Northline(?:-(?:embedded|store)\.exe|-Setup\.exe(?:\.sig)?|\.exe|-(?:win64|maps|map-[a-z0-9_-]+)\.zip)))$/

async function snapshot(get,id){
 if(!valid(id))throw Error('Invalid release')
 const prefix='releases/'+id+'/'
 const descriptor=await get(prefix+'release.json'),data=await get(prefix+'manifest.json')
 const latest=JSON.parse(descriptor),{schema,maps,navigation,version}=JSON.parse(data)
 if(schema!==2||!navigation||version!==mapVersion(maps,navigation)||latest.schema!==2||latest.version!==version||latest.release!==id||releaseId(latest)!==id)throw Error('Invalid snapshot '+id)
 const objects=new Map()
 for(const a of assets(latest)){
  if(!(a.path.startsWith(prefix)||a.path==='packs/archives/'+a.sha256+'.zip')||!managed.test(a.path)||!(/^[a-f0-9]{64}$/).test(a.sha256))throw Error('Invalid asset')
  // The GitHub mirror serves the combined archive, avoiding a second copy of every map in R2.
  if(a!==latest.all||!mirror(latest))objects.set(a.path,a.sha256)
 }
 for(const [name,p] of Object.entries(maps)){
  if(latest.maps[name]?.path!=='packs/archives/'+latest.maps[name]?.sha256+'.zip')throw Error('Missing pack '+name)
  for(const f of p.files){
   if(!/^[a-f0-9]{64}$/.test(f.sha256))throw Error('Invalid blob')
   objects.set('packs/blobs/'+f.sha256,f.sha256)
  }
 }
 objects.set(prefix+'manifest.json',hash(data))
 objects.set(prefix+'release.json',hash(descriptor))
 return {latest,data,objects}
}

export async function sync(remote,{action='sync',dir='.local/cdn',dry=false,log=console.log}={}){
 if(!['sync','rollback','gc'].includes(action))throw Error('Expected sync, rollback or gc')
 const local=key=>readFileSync(resolve(dir,key))
 const before=await remote.get('latest.json')
 const current=before==null?null:JSON.parse(before)
 if(current&&!valid(current.release))throw Error('Invalid current release')
 const saved=id=>snapshot(key=>remote.get(key),id)
 const next=action==='sync'?await snapshot(k=>local(k).toString(),JSON.parse(local('latest.json')).release)
  :await saved(action==='rollback'?current?.previous:current?.release)
 const previousId=current?.release===next.latest.release?current.previous:current?.release
 const previous=previousId?await saved(previousId):null
 const latest={...next.latest,previous:previousId??null}
 const keep=new Set([...next.objects.keys(),...(previous?.objects.keys()??[])])
 async function put(key,bytes,cache){
  log('PUT '+key+' '+cache)
  if(!dry)await remote.put(key,bytes,cache)
 }
 for(const [key,digest] of next.objects){
  if(await remote.head(key)===digest)continue
  if(action!=='sync')throw Error('Unavailable '+key)
  const bytes=local(key)
  if(hash(bytes)!==digest)throw Error('Corrupt '+key)
  await put(key,bytes,immutable)
  if(!dry&&await remote.head(key)!==digest)throw Error('Upload verification failed '+key)
 }
 // Writers are serialized by the release workflow. Commit latest last and never collect on a failed publish.
 if(before!==await remote.get('latest.json'))throw Error('Concurrent publication')
 const after=JSON.stringify(latest)
 if(action!=='gc'){
  const page=recovery(latest,previous?.latest??null,true)
  const update=updaterManifest(latest)
  const sums=[...next.objects,...(update?[['updater/latest.json',hash(update)]]:[]),['packs/manifest.json',hash(next.data)],['index.html',hash(page)],['latest.json',hash(after)]]
  await put('packs/manifest.json',next.data,pointer)
  await put('SHA256SUMS',sums.map(([path,digest])=>digest+'  '+path+'\n').join(''),pointer)
  await put('index.html',page,pointer)
  if(update)await put('updater/latest.json',update,pointer)
  else if(current?.setup&&!dry)await remote.remove('updater/latest.json')
  await put('latest.json',after,pointer)
 }
 // Legacy archive GC may run after a separate Pages deployment.
 const live=await remote.get('packs/manifest.json')
 if(action==='gc'&&live){
  const {maps,navigation,version}=JSON.parse(live)
  if(version!==mapVersion(maps,navigation))throw Error('Invalid live manifest')
  for(const pack of Object.values(maps))for(const f of pack.files)keep.add('packs/blobs/'+f.sha256)
 }
 const stale=[]
 for(const prefix of ['packs/blobs/','packs/archives/','releases/']){
  for(const key of await remote.list(prefix))if(managed.test(key)&&!keep.has(key))stale.push(key)
 }
 if((dry||action==='gc'?before:after)!==await remote.get('latest.json'))throw Error('Publication changed, refusing GC')
 if(live!==await remote.get('packs/manifest.json'))throw Error('Live manifest changed')
 for(const key of stale){
  log('DELETE '+key)
  if(!dry)await remote.remove(key)
 }
 return latest
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const args=process.argv.slice(2)
 const dry=args.includes('--dry-run')
 const [action='sync',dir,...extra]=args.filter(a=>a!=='--dry-run')
 if(extra.length||dir?.startsWith('-'))throw Error('Usage: r2-sync.mjs [sync|rollback|gc|feeds|prune] [directory] [--dry-run]')
 if(action==='feeds'||action==='prune'){
  const {runFeeds}=await import('./r2-feeds.mjs')
  await runFeeds(action,dir,dry)
 }else{
  const offline=dry&&action==='sync'&&!process.env.R2_ENDPOINT
  if(dry)console.log(offline?'Dry run against empty bucket (offline)':'Read-only dry run')
  const remote=offline?{get:()=>null,head:()=>null,list:()=>[]}:store()
  await sync(remote,{action,dir,dry})
 }
}
