import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
import {configure} from '../scripts/release-config.mjs'
const config=JSON.parse(readFileSync('src-tauri/tauri.conf.json','utf8'))
const stub=Buffer.from('untrusted comment: fixture\n'+Buffer.concat([Buffer.from('Ed'),Buffer.alloc(40)]).toString('base64')).toString('base64')
const env={GITHUB_REPOSITORY:'example/app',GITHUB_REF_NAME:'v1.2.3',PRODUCT_NAME:'Test App',TAURI_UPDATER_PUBKEY:stub}
test('release config is isolated and inherits Windows settings',()=>{
 const c=configure(config,env)
 assert.equal(c.version,'1.2.3')
 assert.equal(c.app.windows[0].title,'Test App')
 assert.equal(c.plugins.updater.endpoints[0],'https://dl.imsjj.xyz/updater/latest.json')
 assert.equal(c.plugins.updater.endpoints[1],'https://github.com/example/app/releases/latest/download/latest.json')
 assert.equal(c.bundle.windows.nsis.installMode,'currentUser')
 assert.deepEqual(c.bundle.windows.nsis.languages,['English','SimpChinese'])
 assert.deepEqual(c.bundle.targets,['nsis'])
 assert.equal(c.bundle.createUpdaterArtifacts,true)
 assert.notEqual(c.plugins.updater,config.plugins.updater)
})
test('missing signing configuration or invalid tag blocks release',()=>{
 for(const change of [{TAURI_UPDATER_PUBKEY:''},{GITHUB_REPOSITORY:'OWNER/REPO'},{GITHUB_REF_NAME:'vbad'},{PRODUCT_NAME:'<script>'}]){
  assert.throws(()=>configure(config,{...env,...change}))
 }
})
test('production build contains no private task snapshot',()=>{
 if(existsSync('dist/maps/progress.json'))assert.deepEqual(JSON.parse(readFileSync('dist/maps/progress.json','utf8')),{at:'',active:[],done:[],objectives:[]})
})

test('brand assets share one source and all seven ICO frames have native pixel sizes',()=>{
 const ico=readFileSync('src-tauri/icons/icon.ico')
 assert.deepEqual(readFileSync('public/logo.svg'),readFileSync('src-tauri/icons/icon.svg'))
 assert.deepEqual(ico,readFileSync('public/favicon.ico'))
 assert.deepEqual(ico,readFileSync('src-tauri/icon.ico'))
 assert.equal(config.bundle.windows.nsis.installerIcon,'icons/icon.ico')
 assert.ok(config.bundle.icon.includes('icons/icon.ico'))
 assert.equal(ico.readUInt16LE(2),1)
 assert.equal(ico.readUInt16LE(4),7)
 for(const [i,size] of [16,24,32,48,64,128,256].entries()){
  const pos=6+i*16,start=ico.readUInt32LE(pos+12)
  const frame=ico.subarray(start,start+ico.readUInt32LE(pos+8))
  assert.equal(ico[pos]||256,size)
  assert.equal(ico[pos+1]||256,size)
  assert.equal(frame.readUInt32BE(16),size)
  assert.equal(frame.readUInt32BE(20),size)
  assert.equal(frame[25],6)
  assert.deepEqual(frame,readFileSync('src-tauri/icons/'+(size===256?'128x128@2x':size+'x'+size)+'.png'))
 }
 assert.equal(readFileSync('src-tauri/icons/icon.png').readUInt32BE(16),1024)
})
