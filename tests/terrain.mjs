import {primaryMap} from '../ui/map-modes.ts'
import {gunzipSync} from 'node:zlib'
import {capBasementWalls,terrainPasses,storeyBatches,clusterIndex} from '../ui/terrain-passes.ts'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import test from 'node:test'
import {geometry} from '../ui/geometry.ts'

import {BufferAttribute} from 'three'
import {drapeShells} from '../ui/relief.ts'
import {rockGeometry,rockMesh} from '../ui/rocks_lowpoly.ts'
import {distanceField,clearance,feather,bands,intersectsOpening,approachDepth,retainingDepth} from '../ui/cutaway.ts'

test('A cut removes the retaining face with its sunken lip but never projects backwards from below the slab',()=>{
 const near=(x,z)=>Math.hypot(x,z)<1
 const eye={x:12,y:0,z:0}
 assert.ok(!intersectsOpening(0,0,-10,near,-11,eye))
 assert.ok(intersectsOpening(0,0,-10,near,-11,eye,approachDepth))
 assert.ok(intersectsOpening(0,0,-10,near,-16,eye,approachDepth+retainingDepth))
 assert.ok(!intersectsOpening(0,0,-10,near,-18,eye,approachDepth+retainingDepth))
 assert.ok(!intersectsOpening(1.2,0,-10,near,-11,eye,approachDepth))
})

test('cutaway distance is Euclidean in metres, including diagonals, separated corridors and empty rows',()=>{
 const n=42,step=.5,pixels=new Uint8ClampedArray(n*n*4)
 const seeds=[[2,4],[21,8],[24,33],[39,8]]
 for(const [x,z] of seeds)pixels[4*(z*n+x)+3]=255
 const field=distanceField(pixels,n,step)
 assert.deepEqual([clearance,feather],[5,5])
 for(let i=0;i<n*n;i++){
  const expected=Math.min(12,...seeds.map(([x,z])=>step*Math.hypot(x-i%n,z-Math.floor(i/n))))
  assert.ok(Math.abs(field[i]*12/255-expected)<.024)
 }
})
test('projected openings follow mirrored camera X, pan and yaw without changing the fixed ground footprint',()=>{
 const tunnel=(x,z)=>Math.hypot(x-10,z-6)<5
 const view={x:-70,y:20,z:6}
 assert.ok(intersectsOpening(30,6,-10,tunnel,0,view))
 assert.equal(intersectsOpening(30,6,-10,tunnel),false)
 assert.equal(intersectsOpening(30,6,-10,tunnel,0,{...view,x:10}),false)
 assert.ok(intersectsOpening(10,-14,-10,tunnel,0,{x:-10,y:20,z:-54}))
 assert.ok(intersectsOpening(10,6,-10,tunnel,0,view))
 assert.equal(intersectsOpening(10,6,-10,tunnel,-11,view),false)
 assert.equal(intersectsOpening(30,6,-10,tunnel,0,{...view,y:0}),false)
 // A grazing sightline passes through the tunnel between its endpoints.
 assert.ok(intersectsOpening(42,6,-10,tunnel,0,{x:-54,y:1,z:6}))
})
test('separate excavation heights and rock-only masks retain all footprints within the sampler budget',()=>{
 const regions=Array.from({length:35},(_,i)=>({terrain:-i,rocks:-i,polygons:[[[[i,1],[i,3],[i+1,1]]]]}))
 const result=bands([...regions,{...regions[0],terrain:1e6}])
 assert.ok(result.length<=16)
 assert.equal(result.filter(r=>r.terrain===1e6).length,1)
 assert.equal(result.flatMap(r=>r.polygons).length,36)
 assert.equal(regions[0].polygons.length,1)
 assert.equal(bands(regions.slice(0,2)).length,2)
})
for(const [map,instances,vertices,faces,maxEdge] of [
 ['lighthouse',2047,97278,166251,67],['streets-of-tarkov',27,489,775,7],
 ['woods',441,27803,51019,46],['customs',349,8054,14221,20],
 ['reserve',182,8900,16249,40],['shoreline',701,35518,57106,55],
 ['interchange',418,26914,43069,65],['ground-zero',102,2509,4146,4]
]){
test(map+' QEM replaces every prism with one flat indexed mesh',()=>{
 const r=decodeRelief(Uint8Array.from(gunzipSync(readFileSync('maps/'+map+'.relief.bin'))).buffer)
 const spec=r.m.rocks_lowpoly
 assert.equal(r.m.solids.some(s=>s[0]==='rock'),false)
 assert.equal(new Set(spec.ranges.map(a=>a[0])).size,instances)
 const g=rockGeometry(spec,r.rockData)
 assert.deepEqual([g.attributes.position.count,g.index.count/3,g.groups.length],[vertices,faces,0])
 const mesh=rockMesh(g,r.m,r.mask,{},r.heights)
 assert.equal(mesh.userData.visibleAt({x:1e4,y:0,z:0}),false)
 assert.ok(mesh.material.flatShading&&!mesh.material.transparent)
 const offset=spec.vertices*6,wide=map==='lighthouse'
 assert.equal(g.index.array.BYTES_PER_ELEMENT,wide?4:2)
 assert.deepEqual([...g.index.array.slice(0,3)],[0,4,2].map(i=>wide?r.rockData.getUint32(offset+i*2,true):r.rockData.getUint16(offset+i,true)))
 if(wide)r.rockData.setUint32(offset,0xffffffff,true)
 else r.rockData.setUint16(offset,65535,true)
 assert.throws(()=>rockGeometry(spec,r.rockData),/index/)
 mesh.material.dispose()
 g.dispose()
})



test(map+' rock edges stay inside their instance diagonal and audited size limit',()=>{
 const r=decodeRelief(Uint8Array.from(gunzipSync(readFileSync('maps/'+map+'.relief.bin'))).buffer)
 const spec=r.m.rocks_lowpoly,g=rockGeometry(spec,r.rockData)
 const p=g.attributes.position,idx=g.index.array
 for(let j=0;j<p.count;j++)assert.ok(Math.hypot(p.getX(j),p.getY(j),p.getZ(j))>0)
 let first=0
 for(const [id,,faces,,scale] of spec.ranges){
  const bound=Math.min(maxEdge,65535*Math.hypot(...scale))+.0001
  for(let j=first;j<first+faces*3;j+=3)for(let k=0;k<3;k++){
   const a=idx[j+k],b=idx[j+(k+1)%3]
   assert.ok(Math.hypot(p.getX(a)-p.getX(b),p.getY(a)-p.getY(b),p.getZ(a)-p.getZ(b))<=bound,id)
  }
  first+=faces*3
 }
})

}
test('No-data at any corner suppresses only the affected shell triangle',()=>{
 for(const missing of [1,2,3]){
  const pos=new BufferAttribute(new Float32Array([1,1,1,2,1,1,3,1,2,4,1,1,5,1,1,6,1,2]),3)
  const tags=new BufferAttribute(new Float32Array(12).fill(1),2)
  drapeShells(pos,tags,0,6,{city:false,surface:x=>x===-missing?undefined:5},new Set(),new Map())
  assert.deepEqual([...pos.array],[...Array(9).fill(0),4,6,1,5,6,1,6,6,2])
 }
})

test('fade pass isolates upper tower skins without any unrelated floor or stair indices',()=>{
 const info=new Float32Array([1.5,2,1.5,2,1.5,2, 1.5,1,1.5,1,1.5,1, 1,2,1,2,1,2, 1.5,2,1.5,2,1.5,2])
 const bins=storeyBatches(info,0,[],[[9,12]],new Map([[2,20]]))
 assert.deepEqual([...bins.find(b=>b.tower).indices],[0,1,2])
 assert.deepEqual(bins.flatMap(b=>[...b.indices]).sort((a,b)=>a-b),Array.from({length:12},(_,i)=>i))
})

const read=p=>JSON.parse(readFileSync(p))
for(const {key,vertexCount,nativeOnly} of read('maps/manifest.json').maps){
 if(nativeOnly){
  test(key+' uses its native scene without an empty legacy mesh',()=>{
   assert.equal(read('maps/'+key+'.json').data.features.length,0)
   assert.ok(readFileSync('maps/'+key+'-v3.bin').length>1000)
  })
  continue
 }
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
  const file=readFileSync('maps/'+primaryMap(key)+'.bin')
  const packed=['lighthouse','customs','woods','shoreline','interchange','ground-zero','ground-zero-21','streets-of-tarkov'].includes(key)?gunzipSync(file):file
  let offset=0
  for(const k of ['position','tint','info']){
   const bytes=Buffer.from(g.getAttribute(k).array.buffer)
   assert.ok(packed.subarray(offset,offset+bytes.length).equals(bytes),key+' '+k)
   offset+=bytes.length
  }
  assert.equal(offset,packed.length)
  if(terrain.wallRanges){
   const bins=storeyBatches(g.getAttribute('info').array,terrain.groundVertices,terrain.wallRanges,terrain.solidStairs)
   const seen=new Uint8Array(vertexCount),walls=new Uint8Array(vertexCount)
   for(const [a,b] of terrain.wallRanges)walls.fill(1,a,b)
   const solids=new Uint8Array(vertexCount)
   for(const e of emitted)if(['stair-parts','stairs','shaft'].includes(e.style))solids.fill(1,e.start,e.start+e.count)
   for(const bin of bins){
    for(const i of bin.indices){
     assert.equal(walls[i],Number(bin.wall))
     assert.equal(solids[i],Number(bin.solid))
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
   assert.deepEqual(['half_wall','landmark','shaft'].map(kind=>parts.filter(f=>f.kind===kind||kind==="half_wall"&&f.kind==="low_wall").length),
    key==='shoreline'?[895,432,14]:[2159,3166,14])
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
  assert.deepEqual(ground.map(e=>e.index),features.flatMap((f,i)=>!f.navOnly&&!f.level&&f.kind!=='building'&&f.kind!=='extent'?[i]:[]))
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
   assert.equal(rows.filter(f=>f.kind==='danger_small').length,281)
   assert.equal(rows.filter(f=>f.kind==='danger').length,9)
   assert.equal(new Set(features.filter(a=>a.kind==='floor').map(a=>a.tower+'/'+a.level)).size,127)
  }
  g.dispose()
 })
}
test('unsupported and empty features fail the build explicitly',()=>{
 const feature={level:0,group:'test',rings:[]}
 assert.throws(()=>geometry([{...feature,kind:'unmapped'}]),/Unmapped SVG material/)
 assert.throws(()=>geometry([{...feature,kind:'land'}]),/No triangles/)
})

import {decodeRelief} from '../ui/relief.ts'
import {foundationSeams,thresholds} from '../ui/foundation.ts'
test('Closed near-grade foundation seams need matching plinths and cannot bridge portals',()=>{
 const ring=[[0,0],[2,0],[2,2],[0,2],[0,0]]
 const base=ring.map(([x,z])=>[.2+.8*x,.2+.8*z])
 const floor={ordinal:1,footprint:[[base]]}
 const building={building_id:'a',levels:[floor]}
 const m={building_sections:{buildings:[building]},skirts:[['a',.5,-1,[base]]]}
 const patch={cell:.68,vertices:ring.slice(0,-1).map(([x,z])=>[x,0,z]),rims:[[0,1],[1,2],[2,3],[3,0]]}
 const faces=foundationSeams(m,patch)
 const area=faces.reduce((s,[[x,,z],[a,,b],[c,,d]])=>s+((a-x)*(d-z)-(c-x)*(b-z))/2,0)
 assert.ok(Math.abs(area-(4-1.6**2))<1e-6)
 assert.deepEqual(foundationSeams(m,{...patch,rims:patch.rims.slice(1)}),[])
 assert.deepEqual(foundationSeams(m,{...patch,rims:[...patch.rims,[1,3]]}),[])
 assert.deepEqual(foundationSeams({...m,skirts:[]},patch),[])
 building.levels.push({ordinal:-1})
 assert.deepEqual(foundationSeams(m,patch),[])
 const deck=[[-1,-1],[8,-1],[8,8],[-1,8],[-1,-1]]
 const data={layers:[['entry',0,[[deck]]]]}
 assert.deepEqual(thresholds(data,patch,()=>undefined).faces,[])
 assert.deepEqual(thresholds(data,patch,()=>3).faces,[])
 assert.ok(thresholds(data,patch,()=>0).faces.length)
 data.layers[0][2][0].push(ring)
 assert.deepEqual(thresholds(data,patch,()=>0).faces,[])
})
test('Reserve pawn foundation transitions leave native voids intact and AA meets the measured floor',()=>{
 const r=decodeRelief(Uint8Array.from(gunzipSync(readFileSync('maps/reserve.relief.bin'))).buffer)
 for(const [x,z,y] of [[-111.59322,103.18748,-7.00746],[-154.46454,60.87685,-7.00747]]){
  assert.equal(r.sample(x,z),undefined)
  assert.ok(Math.abs(r.surface(x,z)-y)<.0001)
  assert.ok(r.apron.support(x,z)<y)
 }
 assert.ok(Number.isFinite(r.surface(-111.59,102.4)))
 assert.equal(r.surface(-25.3,181.5),undefined)
 const y=r.m.subsurface.layers.find(a=>a[0]==='aa-085')[1]
 assert.equal(r.porch.array.length/3,r.porch.paint.length/2)
 assert.equal(r.porch.support(231.86,-5.94),undefined)
 assert.ok(Math.abs(r.sample(217.364,-10.801)-y)<.013)
 assert.equal(r.sample(220.5,-10.8),undefined)
 assert.ok(Math.abs(r.surface(217.363785,-10.80098)+10.68558)<.0001)
 let last=r.surface(217,-10.8)
 for(let i=1;i<=375;i++){
  const h=r.surface(217+.01*i,-10.8)
  assert.ok(Math.abs(last-h)<.018)
  last=h
 }
 assert.ok(Math.abs(last-y)<.0001)
})
test('King second-floor wall retains each surveyed side and the perforated cap area',()=>{
 const {features}=read('maps/reserve.json').data
 // Sample the twelve-metre band in facade coordinates at the survey cadence.
 const samples=[]
 for(const f of features.filter(f=>f.group==='Survey/king-2F-full_wall')){
  for(const [x,z,u,v,lo,hi] of f.profile){
   const n=Math.ceil(Math.hypot(x-u,z-v)-1e-8)
   for(let j=0;j<n;j++){
    const a=x+(u-x)*(j+.5)/n+50.39273,b=z+(v-z)*(j+.5)/n-37.23130
    if(Math.abs(.9659258*a-.258819*b)<6&&Math.abs(.258819*a+.9659258*b)<.65)samples.push([lo,hi])
   }
  }
 }
 assert.equal(samples.length,38)
 assert.equal(samples.filter(([lo])=>lo===-3.613).length,31)
 assert.ok(samples.every(([lo,hi])=>lo>=-3.613&&hi===-.942))
 const wall=features.find(f=>f.group==='Survey/king-2F-full_wall'&&
  f.profile?.some(([x,z])=>Math.hypot(x+50.932,z-37.376)<.001))
 const mesh=geometry([wall])
 const p=mesh.getAttribute('position').array
 const key=(...values)=>values.map(Math.fround).join(',')
 const triangles=new Set()
 let projected=0
 for(let i=0;i<p.length;i+=9){
  const face=p.subarray(i,i+9)
  const [x,,z,u,,v,a,,b]=face
  triangles.add(key(...face))
  projected+=Math.abs((u-x)*(b-z)-(v-z)*(a-x))/2
 }
 for(const [x,z,u,v,lo,hi] of wall.profile){
  assert.ok(triangles.has(key(-x,lo,z,-u,lo,v,-x,hi,z)))
  assert.ok(triangles.has(key(-u,lo,v,-u,hi,v,-x,hi,z)))
 }
 const area=wall.rings.reduce((total,ring,j)=>total+(j?-1:1)*Math.abs(ring.reduce((sum,[x,z],i)=>{
  const [u,v]=ring[(i+1)%ring.length]
  return sum+x*v-z*u
 },0))/2,0)
 assert.ok(Math.abs(projected-area)<.001)
 mesh.dispose()
})
test('Reserve DEM preserves the mask, section datums and D2 depth',()=>{
 const r=decodeRelief(Uint8Array.from(gunzipSync(readFileSync('maps/reserve.relief.bin'))).buffer)
 assert.deepEqual([r.outside,r.holes,r.positions.length/3,r.cells.length/3],[38559,1112,46913,92421])
 assert.equal(r.rimIndices.length/3,2*r.m.openings.rims.length)
 assert.equal(r.m.openings.rims.length,1556)
 for(let i=0;i<r.rim.length;i+=6){
  assert.equal(r.rim[i],r.rim[i+3])
  assert.equal(r.rim[i+2],r.rim[i+5])
 }
 assert.ok(r.cells.every(i=>i>=0&&i<r.positions.length/3))
 assert.equal(r.anchor(-121.48,172.25,-17),-17)
 assert.ok(r.sample(-121.48,172.25)>11)
 assert.equal(r.anchor(-77.12,-20.02,-6.28),-6.98)
 const {features,terrain}=read('maps/reserve.json').data
 assert.equal(terrain.legacyEnd,terrain.groundVertices)
 const foundations=features.filter(f=>f.kind==="floor")
 assert.equal(new Set(foundations.map(f=>f.tower)).size,40)
 for(const f of foundations){
  assert.ok(Number.isFinite(f.baseY))
  const site=r.m.building_sections.buildings.find(b=>b.building_id===f.tower)
  const level=site.levels.find(l=>l.ordinal===f.level)
  assert.equal(f.altitude,level.floor_y)
  assert.ok(f.baseY===level.floor_y||level.floor_patches.some(p=>p.y===f.baseY))
 }
 assert.equal(foundations.find(f=>f.tower==='dome').baseY,18.95216)
})
test('Updated stair surveys and both Interchange wells are open through the compiled painter pass',()=>{
 for(const key of ['ground-zero','ground-zero-21','interchange']){
  const {features,terrain}=read('maps/'+key+'.json').data
  const stairs=features.filter(f=>f.stairId)
  if(key.startsWith('ground')){
   assert.equal(stairs.filter(f=>f.stairSource==='collider').length,13)
   assert.ok(!stairs.some(f=>f.stairId==='gz-14'))
   assert.equal(stairs.find(f=>f.stairId==='gz-19').parts.filter(p=>p.low).length,15)
   continue
  }
  assert.equal(stairs.filter(f=>f.stairSource==='collider').length,17)
  const raw=gunzipSync(readFileSync('maps/interchange.bin'))
  const v=new Float32Array(raw.buffer,raw.byteOffset,terrain.groundVertices*3)
  for(const [x,z] of [[89.75,-50.05],[89.75,-59.14],[89.34,-55.56],[-60.8643,-54.48]]){
   for(let i=0;i<v.length;i+=9){
    const side=(a,b)=>(v[b]-v[a])*(z-v[a+2])-(v[b+2]-v[a+2])*(-x-v[a])
    const a=side(i,i+3),b=side(i+3,i+6),c=side(i+6,i)
    assert.ok(Math.min(a,b,c)<=0&&Math.max(a,b,c)>=0,'occluded at '+x+' triangle '+i/9)
   }
  }
 }
})
import {reliefKey} from '../ui/relief.ts'
import {model} from '../ui/model.ts'
for(const [key,valid,holes,missing,rocks,hard,sites] of [
 ['reserve',46913,1112,0,182,0,5303],
 ['shoreline',317816,52,1518,701,119,5576],
 ['interchange',205426,15,0,418,103,916],
 ['ground-zero',25875,0,0,102,110,1252],
 ['ground-zero-21',25875,0,0,102,110,1252]
]){
 test(key+' clean terrain, exposed openings, supports and public loot anchors',()=>{
  const raw=Uint8Array.from(gunzipSync(readFileSync('maps/'+reliefKey(key)+'.relief.bin'))).buffer
  const r=decodeRelief(raw)
  const {m}=r
  assert.deepEqual([r.positions.length/3,r.holes,m.missing_tile_nodes],[valid,holes,missing])
  assert.deepEqual(['rock','hard'].map(k=>m.solids.filter(a=>a[0]===k).length+(k==="rock"?m.rocks_lowpoly?.ranges.length??0:0)),[rocks,hard])
  assert.equal(m.skirts.length,sites)
  assert.ok(m.skirts.every(([,top,bottom,edges])=>top>bottom&&edges.length>0))
  const v=new DataView(raw),start=4+v.getUint32(0,true),n=m.cols*m.rows
  for(let i=0;i<r.positions.length;i+=3){
   const j=(-r.positions[i]-m.minX)/2+(r.positions[i+2]-m.minZ)/2*m.cols
   assert.ok(v.getUint16(start+j*2,true)<65534)
   assert.equal(v.getUint8(start+n*2+(j>>3))&(1<<(j&7)),0)
  }
  const {data,pois}=read('maps/'+key+'.json')
  const file=readFileSync('maps/'+primaryMap(key)+'.bin')
  const packed=Uint8Array.from(file[0]===31?gunzipSync(file):file).buffer
  const count=packed.byteLength/32
  const pos=new BufferAttribute(new Float32Array(packed,0,count*3),3)
  const tags=new BufferAttribute(new Float32Array(packed,count*24,count*2),2)
  const {groundVertices,legacyEnd}=data.terrain
  drapeShells(pos,tags,groundVertices,legacyEnd,r,new Set(),new Map())
  for(let j=groundVertices;j<legacyEnd;j+=3){
   const zeros=[j,j+1,j+2].filter(i=>!pos.getX(i)&&!pos.getY(i)&&!pos.getZ(i)).length
   assert.ok(zeros===0||zeros===3,key+' mixed origin triangle '+j)
  }
  data.relief=raw
  const {height}=model(data)
  const items=read('maps/'+key+'.loot.json').points
  // Retain coverage of the original survey, including retired pools.
  const original=Object.values(read('sources/atlas-pve.json').data.maps).find(w=>w.normalizedName===key)
  for(const {position:p} of original.lootLoose)assert.ok(Number.isFinite(r.anchor(p.x,p.z,p.y)))
  const exits=pois.flatMap(p=>p.exits?.map(e=>({...e.position,floor:p.floor,exit:e}))??[])
  for(const a of [...items,...exits]){
   const h=r.anchor(a.x,a.z,a.y)
   const fresh=a.exit&&!original.extracts.some(e=>e.name.trim()===a.exit.name)
   if(h==null&&(a.group==='loose'||a.templateId||fresh)){
    // New survey coordinates may lack a baked anchor. Verify the runtime fallback.
    if(fresh)assert.ok(Number.isFinite(a.floor)&&a.exit.bottom<=a.y&&a.y<=a.exit.top)
    assert.ok(Number.isFinite(height(a.floor,a.x,a.z,a.y)))
    continue
   }
   assert.ok(Number.isFinite(h),JSON.stringify([a.x,a.y,a.z]))
   assert.equal(height(a.floor,a.x,a.z,a.y),h)
  }
  if(r.city){
   assert.ok(r.surface(33.24,86.4)>24&&r.surface(36.49,72.05)>23)
   assert.ok(data.features.filter(a=>a.group==='Ground-U'||a.group==='Tarmac-U').every(a=>a.navOnly))
   assert.equal(height(-1,124.81,64.11),14.075)
   assert.equal(height(1,112.11,191.13),23.16083)
   const rails=data.features.filter(a=>a.kind==='mid_wall'&&a.level===1&&a.tower==='terra')
   assert.ok(rails.length>0)
   assert.ok(rails.every(a=>a.extrudeM===1.4))
  }
  if(key==='interchange'){
   assert.equal(m.portals.filter(a=>a[1]==='verified_opening').length,10)
   assert.equal(height(-1,-47.73,44.06,22.97),21.3255)
   assert.equal(height(1,89.72,-54.56),27.0865)
  }
  if(key==='shoreline'){
   assert.equal(m.skirts.find(a=>a[0]==='radar')[1],18.5809)
   assert.equal(height(-1,-256.87,-149.78,-7.71),-8.3)
  }
 })
}

test('basement walls fit measured upper decks without shrinking the active cut',()=>{
 const key='ground-zero'
 const {data}=read('maps/'+key+'.json')
 const r=decodeRelief(Uint8Array.from(gunzipSync(readFileSync('maps/'+key+'.relief.bin'))).buffer)
 const g=geometry(data.features),pos=g.attributes.position,info=g.attributes.info
 const t=data.terrain,trim=new Float32Array(pos.count)
 const at=(y,floor)=>r.support(83.97,-47.19,y,floor)
 assert.ok(Math.abs(at(14,-1)-14.004)<.002&&Math.abs(at(22,1)-22.597)<.002)
 for(const [a,b,base,amount] of t.cuts)
  for(let j=a;j<b;j++)if(pos.getY(j)>base+.05)trim[j]=amount
 capBasementWalls(pos,info,t.wallRanges,t.cuts,r.support,trim)
 let checked=0
 for(const [a,b,base] of t.cuts){
  if(info.getX(a)>=0||!t.wallRanges.some(([s,e])=>a>=s&&b<=e))continue
  for(let j=a;j<b;j++){
   const x=-pos.getX(j),z=pos.getZ(j),h=pos.getY(j)
   if(h<base+.05||Math.hypot(x-83.97,z+47.19)>30)continue
   const slab=r.support(x,z,base,1)
   if(slab==null||slab<=base+.05)continue
   assert.ok(h<slab)
   assert.ok(h-trim[j]<=base+1.121 && (h<base+1.12||Math.abs(h-trim[j]-base-1.12)<.009),[x,z,h,trim[j],base].join())
   checked++
  }
 }
 assert.ok(checked>100)
 g.dispose()
})

for(const [map,nativeCount,margin] of [['reserve',5920,0],['lighthouse',14561,0],['interchange',24,0],['shoreline',199,14]]){
 test(map+' opening patches preserve native area, voids and the local DEM plane',()=>{
  const raw=Uint8Array.from(gunzipSync(readFileSync('maps/'+map+'.relief.bin')))
  const r=decodeRelief(raw.buffer),m=r.m,p=m.openings
  const bytes=new DataView(raw.buffer),offset=4+bytes.getUint32(0,true)
  const Y=i=>m.minY+bytes.getUint16(offset+2*i,true)*m.quantum_m
  assert.equal(p.native,nativeCount)
  const base=r.fringeIndices.length-p.indices.length
  const shift=(r.positions.length+r.rim.length)/3
  const holes=[]
  let total=0
  for(const [i,[cell,start]] of p.offsets.entries()){
   const X=m.minX+(cell%m.cols)*2,Z=m.minZ+Math.floor(cell/m.cols)*2
   let area=0
   for(let j=start;j<(p.offsets[i+1]?.[1]??p.indices.length);j+=3){
    const tri=[0,1,2].map(t=>{
     const idx=(r.fringeIndices[base+j+t]-shift)*3
     const x=-Math.fround(r.fringe[idx]),y=Math.fround(r.fringe[idx+1]),z=Math.fround(r.fringe[idx+2])
     const u=(x-X)/2,v=(z-Z)/2
     assert.ok(u>=0&&u<=1&&v>=0&&v<=1)
     const h=u+v<=1?Y(cell)*(1-u-v)+Y(cell+1)*u+Y(cell+m.cols)*v:
      Y(cell+1)*(1-v)+Y(cell+m.cols)*(1-u)+Y(cell+m.cols+1)*(u+v-1)
     if(Math.abs(y-h)>=.001){
      // Only the surveyed edge inside a measured door frame can meet a
      // slab instead of the original DEM. No holes may change area.
      const frames=m.building_sections?.entrance_boundaries??[]
      assert.ok(frames.some(({axis_xz:[[a,b],[c,d]],floor_y,leaves})=>{
       const doors=m.building_sections.portals.filter(p=>leaves.includes(p.source))
       if(doors.length!==2||h<floor_y-.6||h>=Math.min(...doors.map(p=>.5*(p.top_y+floor_y))))return false
       const len=Math.hypot(c-a,d-b),along=((x-a)*(c-a)+(z-b)*(d-b))/len
       const across=Math.abs((x-a)*(d-b)-(z-b)*(c-a))/len
       return along>=-.001&&along<=len+.001&&across<=.551&&Math.abs(y-floor_y+.01)<.001
      }),'off-plane vertex outside measured entrance')
     }
     return [x,y,z]
    })
    const [[x,,z],[u,,v],[a,,b]]=tri
    const signed=((u-x)*(b-z)-(a-x)*(v-z))/2
    assert.ok(signed>0&&signed<=2)
    area+=signed
   }
   assert.ok(area<=4.00001)
   holes.push({X,Z,area:4-area})
   total+=4-area
  }
  // Shoreline crosses an extra 14 square metres of missing samples.
  assert.ok(Math.abs(total-nativeCount*p.cell**2-margin)<.003)
  if(map==='reserve'){
   for(const [x,z,u,v,count,old] of [[-132,74,-72,110,1580,1146],[-182,22,-144,86,1699,1218],[-36,172,-16,190,195,216]]){
    const gap=holes.filter(q=>q.X>=x&&q.X<u&&q.Z>=z&&q.Z<v).reduce((a,q)=>a+q.area,0)
    assert.ok(Math.abs(gap-count*p.cell**2)<.001)
    assert.ok(old-gap>100)
   }
   assert.equal(r.sample(-25.3,181.5),undefined)
   assert.ok(Number.isFinite(r.sample(-32,182)))
  }
 })
}
