import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {resolve,join} from 'node:path'
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,existsSync,rmSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {propMesh,bunkerMesh} from '../ui/reserve-detail.ts'
import {obstacles} from '../ui/support.ts'
import {decodeRelief} from '../ui/relief.ts'

test('bridge warnings partition only intersected faces and preserve deck elevations',()=>{
 const {m}=decodeRelief(Uint8Array.from(gunzipSync(readFileSync('maps/lighthouse.relief.bin'))).buffer)
 const area=([[x,,z],[u,,w],[a,,c]])=>Math.abs((x-a)*(w-c)-(u-a)*(z-c))/2
 const splits=Object.entries(m.bridge_paint)
 assert.equal(splits.length,91)
 for(const [index,[safe,danger]] of splits){
  assert.ok(m.surface_spans.some(([first,n,k])=>k==='bridge'&&+index>=first&&+index<first+n))
  const original=m.slopes[index],[[x,y,z],[u,v,w],[a,b,c]]=original
  const det=(u-x)*(c-z)-(a-x)*(w-z)
  const dx=((v-y)*(c-z)-(b-y)*(w-z))/det,dz=((b-y)*(u-x)-(v-y)*(a-x))/det
  const faces=safe.concat(danger)
  assert.ok(Math.abs(faces.reduce((s,t)=>s+area(t),0)-area(original))<.0003)
  for(const [i,j,k] of faces.flat())assert.ok(Math.abs(y+dx*(i-x)+dz*(k-z)-j)<.00002)
 }
 const g=obstacles(m,()=>undefined),risk=g.attributes.deckMine
 let marked=0
 for(let i=0;i<g.index.count;i+=3){
  const flags=[0,1,2].map(k=>risk.getX(g.index.getX(i+k)))
  assert.ok(flags.every(v=>v===flags[0]))
  marked+=flags[0]
 }
 assert.equal(marked,splits.reduce((n,[,[,warning]])=>n+warning.length,0))
})
test('ZIP and directory imports are validated before activation',t=>{
 const cwd=mkdtempSync(resolve('.local','pack-check-'))
 t.after(()=>rmSync(cwd,{recursive:true,force:true}))
 const src=join(cwd,'data')
 mkdirSync(src)
 const run=(name='data')=>execFileSync(process.execPath,[resolve('scripts/import-map-pack.mjs'),'--from',name],{cwd,stdio:'pipe'})
 const active=join(cwd,'.local/map-packs/unit/active')
 function fixture(path,body='{}',role='labels'){
  const sha256=createHash('sha256').update(body).digest('hex')
  writeFileSync(join(src,'manifest.json'),JSON.stringify({map_id:'unit',schema_version:1,files:[{path,role,sha256,bytes:body.length}]}))
 }
 fixture('ok.json')
 writeFileSync(join(src,'ok.json'),'{}')
 writeFileSync(join(src,'ignored.ps1'),'not packaged')
 run()
 const v=readFileSync(active,'utf8')
 assert.ok(!existsSync(join(cwd,'.local/map-packs/unit',v,'ignored.ps1')))
 execFileSync(process.env.PYTHON||'python',['-B','-I','-m','zipfile','-c','../demo.zip','manifest.json','ok.json'],{cwd:src})
 run('demo.zip')
 execFileSync(process.env.PYTHON||'python',['-B','-I','-m','zipfile','-c','../extra.zip','manifest.json','ok.json','ignored.ps1'],{cwd:src})
 assert.throws(()=>run('extra.zip'))
 for(const path of ['../ok.json','/ok.json','X:/ok.json','A:\\demo.json','..\\ok.json','NUL.json','a.exe','b.ps1','c.py','d.dll','e.exe.json']){
  fixture(path);assert.throws(()=>run())
 }
 for(const [path,body] of [['ok.json','{"dir":"X:/private"}'],['ok.svg','<svg><script/></svg>'],['ok.bin','MZpayload']]){
  fixture(path,body,path.endsWith('.svg')?'underground_svg':path.endsWith('.bin')?'binary':'labels');writeFileSync(join(src,path),body);assert.throws(()=>run())
 }
 for(const [name,role] of [['ok.json','prop_metadata'],['ok.json','boundary_clip'],['ok.json','underground'],['ok.svg','underground_svg']]){
  const data=name.endsWith('.svg')?'<svg/>':'{}'
  fixture(name,data,role);writeFileSync(join(src,name),data);run()
 }
 fixture('ok.json');writeFileSync(join(src,'ok.json'),'{}');run()
 writeFileSync(join(src,'ok.svg'),'<svg><script/></svg>')
 for(const [name,role] of [['ok.json','prop_mesh'],['ok.json','unknown'],['ok.svg','underground_svg'],['ok.bin','prop_mesh']]){
  fixture(name,'{}',role)
  if(name==='ok.json')writeFileSync(join(src,name),'{}')
  assert.throws(()=>run())
 }
 fixture('ok.json');writeFileSync(join(src,'ok.json'),'[]')
 assert.throws(()=>run())
 assert.equal(readFileSync(active,'utf8'),v)
})

test('Reserve perimeter, prop and bunker geometry guards',()=>{
 const r=decodeRelief(Uint8Array.from(gunzipSync(readFileSync('maps/reserve.relief.bin'))).buffer)
 const {m,propData}=r
 const spec=m.props
 assert.equal(spec.ranges.length,120)
 assert.equal(new Set(spec.colors.map(a=>a[1])).size,5)
 assert.equal(spec.ranges[spec.colors.findIndex(a=>a[0]==='helicopter')][2],395)
 assert.ok(spec.ranges.every(([id])=>!m.structures.some(s=>s[4]===id)))
 const props=propMesh(spec,propData,{})
 const p=props.geometry.attributes.position,idx=props.geometry.index.array
 assert.equal(idx.length,11453*3)
 assert.ok(props.material.flatShading)
 let first=0
 for(const [id,,count,,scale] of spec.ranges){
  for(let j=first;j<first+count*3;j+=3)for(let k=0;k<3;k++){
   const a=idx[j+k],b=idx[j+(k+1)%3]
   assert.ok(Math.hypot(p.getX(a),p.getY(a),p.getZ(a))>0)
   assert.ok(Math.hypot(p.getX(a)-p.getX(b),p.getY(a)-p.getY(b),p.getZ(a)-p.getZ(b))<=Math.min(22,65535*Math.hypot(...scale))+.001,id)
  }
  first+=count*3
 }
 propData.setUint16(spec.vertices*6,65535,true)
 assert.throws(()=>propMesh(spec,propData,{}),/index/)
 const bunker=bunkerMesh(m.subsurface)
 const q=bunker.geometry.attributes.position
 for(let i=0;i<q.count;i+=3)for(let j=0;j<3;j++){
  const a=i+j,b=i+(j+1)%3
  assert.ok(Math.hypot(q.getX(a),q.getY(a),q.getZ(a))>0)
  assert.ok(Math.hypot(q.getX(a)-q.getX(b),q.getY(a)-q.getY(b),q.getZ(a)-q.getZ(b))<150)
 }
 assert.ok(r.drawCells.length<r.cells.length&&r.fringeIndices.length>0)
 assert.equal(r.holes,1112)
 const tris=m.border.triangles
 for(let j=0;j<tris.length;j+=3)for(let k=0;k<3;k++){
  const a=tris[j+k],b=tris[j+(k+1)%3]
  assert.ok(Math.hypot(a[0]-b[0],a[2]-b[2])<=Math.SQRT2*2+.001)
 }
 for(const obj of [props,bunker]){obj.geometry.dispose();obj.material.dispose()}
})

test('Measured approaches paint once and solid frames and ramps retain XYZ in their own batch',()=>{
 const r=decodeRelief(Uint8Array.from(gunzipSync(readFileSync('maps/reserve.relief.bin'))).buffer)
 const {m}=r
 const parts=obstacles(m,r.sample)
 const solid=parts.userData.parts
 const deck=[]
 for(const [first,count,kind] of m.surface_spans){
  const painted=kind==='opening_apron'||kind==='entrance_apron'
  assert.equal(solid.some(([,name,id])=>name===kind&&id===String(first)),!painted)
  if(painted)deck.push(...m.slopes.slice(first,first+count))
 }
 assert.deepEqual(r.array,deck.flat(2))
 parts.dispose()
 for(const [x,z,y] of [[91.8182,-123.70263,-6.68335],[85.53061,-145.44838,-6.63064],
   [94.83532,-101.58264,-6.29166],[33.34073,26.34518,-2.27521],[31.60321,-71.00274,-5.55319]]){
  assert.ok(Math.abs(r.support(x,z)-y)<.0001)
 }
 const dome=m.props.colors.findIndex(([kind])=>kind==='radome')
 assert.equal(m.props.ranges[dome][2],444)
})

test('Standalone Reserve layers and underground references',()=>{
 const {data,pois}=JSON.parse(readFileSync('maps/reserve.json'))
 const {m}=decodeRelief(Uint8Array.from(gunzipSync(readFileSync('maps/reserve.relief.bin'))).buffer)
 assert.equal(data.author,'Northline')
 assert.equal(data.labels.filter(a=>a.zh&&a.text).length,26)
 assert.equal(new Set(data.features.filter(f=>f.group.startsWith('Surface/')).map(f=>f.group)).size,8)
 assert.equal(m.structures.length,263)
 assert.equal(m.subsurface.layers.length,85)
 assert.equal(m.subsurface.flights.length,139)
 assert.equal(m.subsurface.slopes.length,61)
 assert.equal(m.subsurface.doors.length,139)
 assert.equal(m.subsurface.markers.length,18)
 assert.equal(m.subsurface.layers.find(l=>l[0]==='d2-059')[1],-18.3752)
 assert.ok(m.subsurface.flights.every(([,ends])=>ends.length===2&&ends.every(Boolean)))
 assert.equal(data.features.filter(f=>f.kind==='exit_pad'&&!f.navOnly).length,0)
 assert.equal(m.structures.filter(s=>s[0]==='portal').length,0)
 assert.deepEqual(['full_wall','low_wall','mid_wall'].map(k=>m.fences.filter(f=>f[0]===k).length),[877,76,27])
 assert.deepEqual(['danger_small','danger'].map(k=>data.features.filter(f=>f.kind===k).length),[1,3])
 assert.equal(pois.find(p=>p.exits?.some(e=>e.name==='EXFIL_Bunker_D2')).floor,-1)
 assert.ok(data.features.every(f=>f.kind!=='floor shadow'))
})
for(const [key,tiers,props,labels,red] of [
 ['customs',[821,224,1431],533,23,5],['woods',[191,181,433],176,23,64],
 ['lighthouse',[231,390,500],460,22,290],['reserve',[76,27,877],120,26,4],['shoreline',[430,396,843],125,17,27],['streets-of-tarkov',[705,908,465],469,18,137],
 ['interchange',[893,225,547],567,9,25],['ground-zero',[381,223,161],208,14,14]
])test(key+' standalone tiers, boundary, bilingual sites and isolated QEM props',()=>{
 const {data}=JSON.parse(readFileSync('maps/'+key+'.json'))
 assert.equal(data.author,'Northline')
 assert.equal(data.labels.length,labels)
 assert.ok(data.labels.every(s=>s.zh&&s.text))
 assert.equal(data.features.filter(f=>f.kind.startsWith('danger')).length,red)
 assert.ok(data.features.every(f=>/^(Survey|Buildings|Cover|Surface|Underground|minefield|sniper)\//.test(f.group)))
 const r=decodeRelief(Uint8Array.from(gunzipSync(readFileSync('maps/'+key+'.relief.bin'))).buffer)
 const {m}=r
 if(m.draw_terrain===false){assert.equal(r.drawCells.length,0);assert.equal(r.fringeIndices.length,0);assert.ok(r.array.length)}
 else assert.ok(m.border.skip.length&&r.fringeIndices.length)
 for(const [i,tier] of ['low_wall','mid_wall','full_wall'].entries()){
  const list=m.fences.filter(w=>w[0]===tier)
  assert.equal(list.length,tiers[i])
  assert.ok(list.every(w=>w[1].every(p=>p[3]===[.68,1.4,2.8][i])))
 }
 assert.equal(m.props.ranges.length,props)
 const mesh=propMesh(m.props,r.propData,{})
 const v=mesh.geometry.attributes.position,idx=mesh.geometry.index.array
 let first=0,start=0
 for(const [index,[id,count,faces,,scale]] of m.props.ranges.entries()){
  const gantry=m.props.colors[index][0]==='gantry'
  const end=first+count,bound=Math.min(gantry&&key==="shoreline"?27:gantry&&["customs","streets-of-tarkov"].includes(key)?46:key==="customs"?27:key==="lighthouse"?44:22,65535*Math.hypot(...scale))+.001
  for(let i=first;i<end;i++)assert.ok(Math.hypot(v.getX(i),v.getY(i),v.getZ(i))>0,id)
  for(let j=start;j<start+faces*3;j+=3)for(let k=0;k<3;k++){
   const a=idx[j+k],b=idx[j+(k+1)%3]
   assert.ok(a>=first&&a<end,id)
   assert.ok(Math.hypot(v.getX(a)-v.getX(b),v.getY(a)-v.getY(b),v.getZ(a)-v.getZ(b))<=bound,id)
  }
  first=end;start+=3*faces
 }
 assert.equal(first,v.count);assert.equal(start,idx.length)
 mesh.geometry.dispose();mesh.material.dispose()
 if(key==="ground-zero"){
  assert.ok(r.city)
  assert.deepEqual(['1F','ramp','B1'].map(s=>m.street[s].length),[107,7,29])
  assert.ok(r.basement.length&&r.array.length)
  assert.deepEqual(JSON.parse(readFileSync('maps/ground-zero-21.json')).data.features,data.features)
 }
})

import {waterMesh} from '../ui/relief.ts'
// Digests computed independently on packed Unity triangles mirrored to scene X, float32 LE.
for(const [key,n,faces,hash] of [
 ['customs',1,1655,'729fbc36dd1c868db2d72bf7fc391c160dd3352f8b9f61b7fae0bd131c48704a'],
 ['woods',5,9181,'566d8eceffbb1ade9e7cd35e0d3b98f007d658a6caa353ed33e049cc6adbd1a0'],
 ['shoreline',16,10798,'eb43231293ed5cdaae656ea415c0e78569b0a7f6c4a8797843b684b30014d72a']
])test(key+' one water pass preserves every measured XYZ without terrain snapping',()=>{
 const r=decodeRelief(Uint8Array.from(gunzipSync(readFileSync('maps/'+key+'.relief.bin'))).buffer)
 assert.equal(r.m.water.length,n)
 const mesh=waterMesh(r.m.water),m=mesh.material,p=mesh.geometry.attributes.position
 assert.ok(!m.transparent&&m.opacity===1&&m.depthTest&&m.depthWrite&&m.forceSinglePass)
 assert.ok(mesh.renderOrder>-1.97&&mesh.geometry.groups.length===0)
 assert.equal(p.count,3*faces)
 assert.equal(createHash('sha256').update(p.array).digest('hex'),hash)
 for(let i=0;i<p.count;i+=3){
  const area=(p.getX(i+1)-p.getX(i))*(p.getZ(i+2)-p.getZ(i))-(p.getZ(i+1)-p.getZ(i))*(p.getX(i+2)-p.getX(i))
  if(area<=0){
   // One sub-millimetre sea sliver reverses after float32 rounding. DoubleSide keeps it visible.
   assert.equal(key,'shoreline')
   assert.equal(i,19899)
   const [[x,,z],[a,,b],[c,,d]]=r.m.water.flatMap(([,faces])=>faces)[i/3]
   assert.ok((x-a)*(d-z)-(b-z)*(x-c)>0 && Math.hypot(c-x,d-z)<.0004 && area>-.0002)
  }
 }
 mesh.geometry.dispose();m.dispose()
})

test('14 entry points use independent base maps without SVG fetch or fallback',()=>{
 const entries=JSON.parse(readFileSync('maps/manifest.json')).maps
 assert.equal(new Set(entries.map(e=>e.key)).size,14)
 for(const {key} of entries){
  const raw=readFileSync('maps/'+key+'.json','utf8')
  assert.equal(JSON.parse(raw).data.author,'Northline',key)
  assert.doesNotMatch(raw,/svgPath|maps\/svg\/|\.svg["?]/i)
 }
 for(const file of ['scripts/download.py','scripts/sync.ts','scripts/standalone.py']){
  assert.doesNotMatch(readFileSync(file,'utf8'),/svgPath|maps\/svg\/|from svg_map|svg-maps/i)
 }
})
for(const [key,n,faces,hash] of [
 ['lighthouse',18,13458,'4b98070cfd2ce80882f81a8628e27a9d7bfa8320a18c73ced2d8b38d431cc06f'],
 ['streets-of-tarkov',2,60,'0e0c84e88c4785cf2469b6185dd2ee8f507563ca515f43c40ce21b3fa6f303c5']
])test(key+' independent elevations, decks and water',()=>{
 const r=decodeRelief(Uint8Array.from(gunzipSync(readFileSync('maps/'+key+'.relief.bin'))).buffer)
 const m=r.m
 assert.equal(m.key,key)
 assert.equal(m.water.length,n)
 const water=waterMesh(m.water),p=water.geometry.attributes.position
 assert.equal(p.count,3*faces)
 assert.equal(createHash('sha256').update(p.array).digest('hex'),hash)
 water.geometry.dispose();water.material.dispose()
 if(key==='lighthouse'){
  assert.equal(m.skirts.length,5227)
  assert.equal(m.props.ranges.length,460)
  assert.equal(m.hole_nodes,2100)
  assert.equal(m.bridges,4)
  assert.equal(m.tiles,6)
  assert.ok(r.drawCells.length>0)
 }else{
  assert.equal(m.draw_terrain,false)
  assert.equal(m.unsupported_in_bounds,24500)
  assert.deepEqual([m.cols,m.rows,r.drawCells.length,r.fringe.length,r.rim.length],[339,407,0,0,0])
  assert.equal(r.heights.filter(Number.isNaN).length,74938)
  assert.deepEqual(['1F','ramp','B1'].map(b=>m.street[b].length),[229,14,7])
  assert.ok(![...r.array,...r.basement].some((v,i)=>i%3===1&&v===-15.5))
  for(const [,triangles] of m.water){
   const [x,y,z]=triangles[0][0]
   assert.ok(Math.abs(r.support(x,z,y,-1)-y)<.35)
  }
 }
})

test('bridge rails use both surveyed endpoints and all bends, with independent static cover',()=>{
 const mesh=obstacles({skirts:[],solids:[],slopes:[],plates:[],portals:[],
  fences:[['mid_wall',[[1,0,10,1.4],[5,0,11,1.4]],'rail'],
   ['low_wall',[[8,1,12,.68],[8,3,13,.68],[10,3,14,.68]],'bend']],
  structures:[['dumpster',5,6,[[[[20,0],[21,0],[21,1],[20,1],[20,0]]]],'box']]
 },()=>-30)
 const p=mesh.attributes.position
 const has=(x,y,z)=>Array.from({length:p.count},(_,i)=>i).some(i=>
  Math.hypot(p.getX(i)+x,p.getY(i)-y,p.getZ(i)-z)<1e-5)
 assert.ok(has(1,11.4,-.12)&&has(5,12.4,.12))
 assert.ok(has(8.12,12.68,1)&&has(8.12,13.68,3)&&has(10,14.68,3.12))
 assert.ok(has(20,5,0)&&has(21,6,1))
 assert.deepEqual(mesh.userData.parts.map(a=>a[2]),['box','rail','bend'])
 mesh.dispose()
})
