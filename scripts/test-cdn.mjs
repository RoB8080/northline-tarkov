// Use only the exported files, a disposable cache, and an ephemeral loopback listener.
import {zip} from './distribution-zip.mjs'
import {createServer} from 'node:http'
import {createReadStream,mkdtempSync,readFileSync,writeFileSync,rmSync,readdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {spawn} from 'node:child_process'
import assert from 'node:assert/strict'
const root=resolve(process.argv[2]||'.local/cdn')
const manifest=readFileSync(root+'/packs/manifest.json','utf8')
const {maps}=JSON.parse(manifest)
const files=new Set(Object.values(maps).flatMap(m=>m.files.map(f=>'/packs/blobs/'+f.sha256)))
const stage=process.env.NORTHLINE_SLIM_DIST||readdirSync('.local/map-release').reverse().map(d=>resolve('.local/map-release',d)).find(p=>p.includes('stage-')&&readFileSync(p+'/packs.json','utf8')===manifest)
assert.ok(stage)
let requests=0
const server=createServer((req,res)=>{
 const url=req.url
 requests++
 if(url==='/packs/manifest.json')return res.end(manifest)
 if(!files.has(url)){res.writeHead(404);return res.end()}
 if(requests===2){res.writeHead(200,{'Content-Length':readFileSync(root+url).length,ETag:'"v1"'});res.write(readFileSync(root+url).subarray(0,65536));setTimeout(()=>res.destroy(),150);return}
 if(requests===3){
 assert.equal(req.headers.range,'bytes=65536-')
 const bytes=readFileSync(root+url)
 res.writeHead(206,{'Content-Range':'bytes 65536-'+(bytes.length-1)+'/'+bytes.length,ETag:'"v1"'})
 return res.end(bytes.subarray(65536))
 }
 createReadStream(root+url).pipe(res)
})
await new Promise(done=>server.listen(0,'127.0.0.1',done))
const sandbox=mkdtempSync(resolve('.local/cdn-test-'))
writeFileSync(sandbox+'/test-only','')
zip(sandbox+'/bad.zip',[['../manifest.json',()=>Buffer.from('{}')]])
const env={...process.env,NORTHLINE_TEST_PACKS:root,NORTHLINE_SLIM_DIST:stage,LOCALAPPDATA:sandbox,NORTHLINE_TEST_CDN:sandbox,NORTHLINE_CDN_BASE:'http://127.0.0.1:'+server.address().port,CARGO_TARGET_DIR:resolve(process.env.NORTHLINE_SLIM_TARGET||'.local/map-release/target')}
delete env.NORTHLINE_OFFLINE
delete env.NORTHLINE_MAPS_DIR
try{
 const proc=spawn('cargo',['test','--locked','--offline','--manifest-path','src-tauri/Cargo.toml','--features','slim-maps','packs::','--','--nocapture'],{env,stdio:'inherit'})
 assert.equal(await new Promise(done=>proc.once('exit',done)),0)
 assert.equal(requests,files.size+4)
 console.log('Verified',requests,'local requests')
}finally{server.closeAllConnections();server.close();rmSync(sandbox,{recursive:true,force:true})}
