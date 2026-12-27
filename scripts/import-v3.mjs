// Keep the producer's compressed payloads intact. One atomic file per scene
// fits the desktop override's flat, read-only filename policy.
import {readFileSync as read,writeFileSync as write,renameSync} from 'node:fs'
import {join} from 'node:path'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const sha=b=>createHash('sha256').update(b).digest('hex')
const [root,revision]=process.argv.slice(2)
const raw=read(join(root,'manifest.json'))
assert.equal(sha(raw),revision,'Manifest revision')
const manifest=JSON.parse(raw)
assert.equal(manifest.schema,1)
const expected='customs end_of_line factory ground_zero icebreaker interchange labs labyrinth lighthouse reserve shoreline streets terminal woods'
assert.equal(Object.keys(manifest.maps).sort().join(' '),expected)
const assets='boundary_clip.json ground.json terrain_dem.bin.gz terrain_dem.json terrain_holes.bin.gz v3.bin v3_meta.json v3_play.json v3_terrain.bin v3_terrain.json v3_vegetation.json v3_vegetation_mask.json water.json'
const outputs=[]
for(const [id,entries] of Object.entries(manifest.maps)){
 assert.equal(Object.keys(entries).sort().join(' '),assets)
 const index=[],buffers=[]
 for(const [name,{sha256,bytes,uri,compressed}] of Object.entries(entries)){
  assert.match(sha256,/^[a-f0-9]{64}$/)
  assert.equal(uri,'objects/'+sha256+'.gz')
  const blob=read(join(root,uri)),data=gunzipSync(blob,{maxOutputLength:128*1024**2})
  assert.equal(blob.length,compressed)
  assert.equal(data.length,bytes)
  assert.equal(sha(data),sha256)
  index.push([name,compressed,sha256,bytes])
  buffers.push(blob)
 }
 const result=Buffer.concat([Buffer.from(JSON.stringify({id,revision,index})+'\n'),...buffers])
 assert.ok(result.length<=128*1024**2)
 const file='maps/'+id+'-v3.bin'
 write(file+'.tmp',result)
 assert.equal(sha(read(file+'.tmp')),sha(result))
 outputs.push(file)
 console.log(file,result.length,sha(result))
}
for(const file of outputs)renameSync(file+'.tmp',file)
write('maps/v3-manifest.json',raw)
