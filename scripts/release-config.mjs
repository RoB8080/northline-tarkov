import {primaryMap} from '../ui/map-modes.ts'
import {readFileSync, writeFileSync, existsSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

export function configure(config, env) {
 const repo=env.GITHUB_REPOSITORY||''
 const tag=env.GITHUB_REF_NAME||''
 const name=(env.PRODUCT_NAME||config.productName).trim()
 const pubkey=(env.TAURI_UPDATER_PUBKEY||'').trim()
 if(!/^[\w.-]+\/[\w.-]+$/.test(repo)||/^(OWNER\/|.*\/REPO$)/i.test(repo))throw Error('Invalid release repository')
 if(!/^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(tag))throw Error('Expected a vX.Y.Z tag')
 if(!/^[\p{L}\p{N}][\p{L}\p{N} _-]{0,39}$/u.test(name))throw Error('Invalid product name')
 const [comment,line]=Buffer.from(pubkey,'base64').toString().split(/\r?\n/)
 const key=Buffer.from(line||'','base64')
 if(!comment.startsWith('untrusted comment:')||key.length!==42||key.toString('ascii',0,2)!=='Ed')throw Error('Missing or invalid updater public key')
 const next=structuredClone(config)
 next.version=tag.slice(1)
 next.productName=next.app.windows[0].title=name
 next.plugins.updater.endpoints=['https://dl.imsjj.xyz/updater/latest.json','https://github.com/'+repo+'/releases/latest/download/latest.json']
 next.plugins.updater.pubkey=pubkey
 return next
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const path='src-tauri/tauri.conf.json'
 const config=configure(JSON.parse(readFileSync(path,'utf8')),process.env)
 for(const {key} of JSON.parse(readFileSync('maps/manifest.json','utf8')).maps){
  const data=JSON.parse(readFileSync('maps/'+key+'.json','utf8')).data
  for(const suffix of ['.bin','.loot.json',...(data.raster?.floors||[]).map(f=>'.'+f+'.webp')]){
   if(!existsSync('maps/'+(suffix==='.bin'?primaryMap(key):key)+suffix))throw Error('Missing atlas asset '+key+suffix)
  }
 }

 writeFileSync(path,JSON.stringify(config,null,2)+'\n')
}
