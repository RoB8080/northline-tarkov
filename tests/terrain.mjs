import {gunzipSync} from 'node:zlib'
import {terrainPasses,storeyBatches,clusterIndex} from '../ui/terrain-passes.ts'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import test from 'node:test'
import {geometry} from '../ui/geometry.ts'

const read=p=>JSON.parse(readFileSync(p))
for(const {key,vertexCount} of read('maps/manifest.json').maps){
 test(key+' emits triangles for every drawable SVG feature and keeps painter order',()=>{
  const {data}=read('maps/'+key+'.json')
  const {features,terrain}=data
  const source=read('.local/'+key.replace(/-21$/,'').replace(/^night-factory$/,'factory')+'.geo.json')
  assert.equal(features.length,source.features.length)
  const emitted=[]
  const g=geometry(features,row=>emitted.push(row))
  assert.deepEqual(terrain,g.userData.terrain)
  const drawable=features.flatMap((f,i)=>f.navOnly||['extent','void'].includes(f.kind)?[]:[i])
  assert.deepEqual(emitted.map(e=>e.index).sort((a,b)=>a-b),drawable)
  const pos=g.getAttribute('position')
  assert.equal(pos.count,vertexCount)
  const file=readFileSync('maps/'+key+'.bin')
  const packed=['shoreline','interchange','ground-zero','ground-zero-21','streets-of-tarkov'].includes(key)?gunzipSync(file):file
  let offset=0
  for(const k of ['position','tint','info']){
   const bytes=Buffer.from(g.getAttribute(k).array.buffer)
   assert.ok(packed.subarray(offset,offset+bytes.length).equals(bytes),key+' '+k)
   offset+=bytes.length
  }
  assert.equal(offset,packed.length)
  if(terrain.wallRanges){
   const bins=storeyBatches(g.getAttribute('info').array,terrain.groundVertices,terrain.wallRanges)
   const seen=new Uint8Array(vertexCount),walls=new Uint8Array(vertexCount)
   for(const [a,b] of terrain.wallRanges)walls.fill(1,a,b)
   for(const bin of bins){
    for(const i of bin.indices){
     assert.equal(walls[i],Number(bin.wall))
     assert.equal(seen[i]++,0)
    }
    const c=clusterIndex(bin.indices,g.getAttribute('position').array)
    assert.equal(c.update([{normal:{x:1,y:0,z:0},constant:-1e6}]),0)
    assert.equal(c.update([]),bin.indices.length)
    assert.deepEqual(c.indices,bin.indices)
   }
   assert.ok(seen.subarray(terrain.groundVertices).every(n=>n===1))
  }
  if(['shoreline','interchange'].includes(key)){
   const parts=features.filter(f=>f.tower)
   assert.deepEqual(['half_wall','landmark','shaft'].map(kind=>parts.filter(f=>f.kind===kind).length),
    key==='shoreline'?[563,432,14]:[358,3166,14])
  }
  const passes=terrainPasses(g.getAttribute('info').array,terrain.groundVertices)
  const paint=passes.filter(p=>!p.depth)
  assert.deepEqual(paint,terrain.groundVertices?[{start:0,count:terrain.groundVertices,order:-2,depth:false}]:[])
  assert.equal(passes.reduce((n,p)=>n+p.count,0),vertexCount)
  for(const {start,count,order,depth} of passes){
   if(!depth)continue
   for(let i=start;i<start+count;i+=3)
    assert.equal(order,g.getAttribute('info').getX(i)<0?-3:-1)
  }
  const ground=emitted.filter(e=>e.start<terrain.groundVertices)
  assert.deepEqual(ground.map(e=>e.index),features.flatMap((f,i)=>!f.level&&f.kind!=='building'&&f.kind!=='extent'?[i]:[]))
  const rows=emitted.map(e=>({...e,...features[e.index]}))
  for(const row of rows){
   const {start,count,kind,group,style,rings}=row
   assert.ok(count>=3&&count%3===0,kind+' '+group)
   assert.equal(source.features[row.index].kind,kind)
   if(kind==='tarmac'&&!row.level){
    assert.equal(style,'tarmac')
    assert.ok(count>rings.flat().length,'road must be a filled surface')
   }
   if(/^(Tunnels|Passages)-/.test(group))assert.equal(style,'passage')
   if(kind==='danger_small'||kind==='danger'){
    assert.equal(style,kind==='danger_small'||/^mine/i.test(group)?'mine':'sniper')
    assert.ok(terrain.hazards.some(([a,b])=>a===start&&a<b&&b<start+count),'translucent fill and separate outline')
   }
  }
  if(key==='lighthouse'){
   const first=name=>rows.find(e=>e.group===name).start
   assert.ok(first('water')<first('land')&&first('land')<first('lakes'))
   assert.ok(first('lakes')<first('islands')&&first('islands')<first('roads'))
  }
  g.dispose()
 })
}
test('unsupported and empty features fail the build explicitly',()=>{
 const feature={level:0,group:'test',rings:[]}
 assert.throws(()=>geometry([{...feature,kind:'unmapped'}]),/Unmapped SVG material/)
 assert.throws(()=>geometry([{...feature,kind:'land'}]),/No triangles/)
})
