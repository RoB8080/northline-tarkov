import {terrainPasses} from '../ui/terrain-passes.ts'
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
  const drawable=features.flatMap((f,i)=>['the-lab','the-labyrinth','reserve'].includes(key)&&['extent','void'].includes(f.kind)?[]:[i])
  assert.deepEqual(emitted.map(e=>e.index).sort((a,b)=>a-b),drawable)
  const pos=g.getAttribute('position')
  assert.equal(pos.count,vertexCount)
  const packed=readFileSync('maps/'+key+'.bin')
  let offset=0
  for(const k of ['position','tint','info']){
   const bytes=Buffer.from(g.getAttribute(k).array.buffer)
   assert.ok(packed.subarray(offset,offset+bytes.length).equals(bytes),key+' '+k)
   offset+=bytes.length
  }
  assert.equal(offset,packed.length)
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
