import {patchSet} from '../ui/v3/scene-revisions.mjs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync as read} from 'node:fs'
import {createHash} from 'node:crypto'
import * as T from 'three'
import {decodeDetail,unpackNavMesh,navEntry} from '../ui/v3/nav-codec.mjs'
import {paintNavBounds} from '../ui/v3/play.mjs'
import {navigation,navBand} from '../ui/v3/navigation.mjs'
import {loadMapPrefs,saveLayers} from '../ui/map-preferences.ts'

const manifest=JSON.parse(read('maps/navmesh_manifest.json'))
const scenes=read('maps/v3-manifest.json')
const revision=createHash('sha256').update(scenes).digest('hex')

test('navigation delivery matches the current scenes and only ships detail meshes',async()=>{
 const ids=Object.keys(JSON.parse(scenes).maps)
 assert.deepEqual(Object.keys(manifest.maps),ids)
 for(const id of ids){
  const entry=navEntry(manifest,id,revision)
  assert.equal(entry.source,'player')
  assert.throws(()=>navEntry(manifest,id,patchSet.base))
  const bytes=read('maps/'+entry.file)
  const {xyz,index}=await unpackNavMesh(bytes,entry)
  assert.equal(xyz.length,3*entry.vertices)
  assert.equal(index.length,3*entry.triangles)
  let min=Infinity,max=-Infinity
  for(let i=1;i<xyz.length;i+=3){min=Math.min(min,xyz[i]);max=Math.max(max,xyz[i])}
  assert.equal(min,entry.min_y)
  assert.equal(max,entry.max_y)
 }
})

test('navigation rejects stale, corrupt, redirected and non-detail assets',async()=>{
 const e=manifest.maps.reserve
 const check=patch=>navEntry({...manifest,maps:{reserve:{...e,...patch}}},'reserve',revision)
 assert.throws(()=>navEntry(manifest,'reserve','old'))
 assert.throws(()=>check({file:'../reserve_v3_navmesh.bin.gz'}))
 assert.throws(()=>check({detail:false}))
 const bytes=read('maps/'+e.file)
 await assert.rejects(unpackNavMesh(bytes,{...e,sha256:'bad'}))
 bytes[88]^=1
 await assert.rejects(unpackNavMesh(bytes,e))
 assert.throws(()=>decodeDetail(new Uint8Array(32),e))
})

test('navigation opt-in survives reload independently of other layers',()=>{
 const store={setItem(k,v){this[k]=v},getItem(k){return this[k]}}
 const prefs=loadMapPrefs(store)
 assert.ok(!prefs.pois.includes('ai-nav'))
 saveLayers({...prefs,pois:['ai-nav','hide-mine']},store)
 assert.deepEqual(loadMapPrefs(store).pois,['hide-mine','ai-nav'])
 saveLayers({...prefs,pois:['hide-mine']},store)
 assert.deepEqual(loadMapPrefs(store).pois,['hide-mine'])
})

test('navigation ignores the lowered wall rim and tests the unmoved survey height',()=>{
 assert.deepEqual(navBand({y:-4.1,low:-3.42,cut:-.5}),[-4.1-.35,-.5])
 assert.deepEqual(navBand({y:-15.2658,low:-13.8495,cut:-11.6658,detail:-14.3671}),[-15.2658-.35,-14.3671])
 assert.deepEqual(navBand({y:3,low:3.68,cut:5.65}),[2.65,5.65])
})

test('one reflected indexed overlay, lazy worker, cancellation, recovery and disposal',t=>{
 const workers=[],overlay=new T.Scene()
 const u={region:{value:new T.Vector4(1,2,3,4)}}
 const create=()=>{
  const w={postMessage(data){this.data=data},terminate(){this.closed=true}}
  workers.push(w)
  return w
 }
 const original=globalThis.document
 globalThis.document={baseURI:'http://localhost/'}
 t.after(()=>{if(original)globalThis.document=original;else delete globalThis.document})
 const nav=navigation('reserve',revision,overlay,u,()=>{},create)
 const result={data:{xyz:new Float32Array(9),index:new Uint16Array(3)}}
 nav.sync(false,'',[])
 assert.equal(workers.length,0)
 nav.sync(true,'',[])
 nav.sync(true,'',[])
 assert.equal(workers.length,1)
 nav.sync(false,'',[])
 workers[0].onmessage(result)
 assert.equal(overlay.children.length,0)
 nav.sync(true,'',[])
 workers[1].onmessage({data:{error:true}})
 assert.equal(nav.status,'error')
 nav.sync(false,'',[])
 nav.sync(true,'',[])
 nav.sync(true,'B1',[{l:{y:-4,cut:-1}}])
 workers[2].onmessage(result)
 assert.ok(workers.every(w=>w.closed))
 assert.equal(overlay.children.length,1)
 const [mesh]=overlay.children
 assert.equal(mesh.scale.x,-1)
 assert.equal(mesh.geometry.index.count,3)
 assert.equal(mesh.material.forceSinglePass,true)
 assert.deepEqual(mesh.material.uniforms.band.value.toArray(),[-4.35,-1])
 nav.sync(false,'',[])
 assert.equal(mesh.visible,false)
 nav.sync(true,'',[])
 assert.equal(mesh.visible,true)
 assert.equal(mesh.material.uniforms.scope.value,0)
 assert.equal(workers.length,3)
 nav.dispose();nav.dispose()
 assert.equal(overlay.children.length,0)
})

test('navigation pads the concave gold rim by 1.5 world metres on both axes, preserving terrain red',()=>{
 const rim=[[-10,-10],[60,-10],[60,0],[0,0],[0,10],[-10,10]]
 const points=[]
 const ctx={
  canvas:{width:1200,height:1000},save(){},restore(){},beginPath(){},closePath(){},
  setTransform(...matrix){this.matrix=matrix},
  moveTo(x,z){points.push([x,z])},lineTo(x,z){points.push([x,z])},
  fill(rule){assert.equal(rule,'evenodd')},
  stroke(){assert.equal(this.lineJoin,'round')}
 }
 const extent={playable:rim,clip:[[[[0,0],[1,0],[0,1]]]]}
 paintNavBounds(ctx,{minX:-20,minZ:-25,maxX:100,maxZ:25},extent.playable)
 assert.deepEqual(points,rim)
 assert.deepEqual(ctx.matrix,[10,0,0,20,200,500])
 assert.equal(ctx.lineWidth/2,1.5)
 assert.equal(ctx.globalCompositeOperation,'lighter')
 assert.equal(ctx.fillStyle,'#00ff00')
 assert.equal(ctx.strokeStyle,'#00ff00')
})

import {partitionNav} from '../ui/v3/nav-chunks.mjs'
import {navLayer} from '../ui/v3/navigation.mjs'
test('64m navigation keeps crossing triangles and sorts vertical bands in one mesh',()=>{
 const raw={xyz:new Float32Array([0,0,0,100,0,1,105,0,4, 201,0,0,202,0,1,203,0,2, 201,10,0,202,10,1,203,10,2]),index:new Uint32Array([0,1,2,3,4,5,6,7,8])}
 const data=partitionNav(raw)
 assert.equal(data.chunks.length,3)
 assert.deepEqual([...data.index].sort(),[...raw.index])
 const layer=navLayer(data,{region:{value:new T.Vector4()}}),camera=new T.OrthographicCamera(-5,5,5,-5,.1,50)
 camera.position.y=20;camera.rotation.x=-Math.PI/2
 for(const [x,count] of [[0,3],[-200,6],[-400,0],[0,3]]){
  camera.position.x=x;camera.updateMatrixWorld();layer.update(camera)
  assert.equal(layer.mesh.geometry.drawRange.count,count)
 }
 camera.position.x=-200;camera.updateMatrixWorld()
 layer.select('2F',[{b:{box:[199,-1,204,4]},l:{y:10,cut:13}}])
 layer.update(camera)
 assert.equal(layer.mesh.geometry.drawRange.count,3)
 assert.deepEqual([...layer.mesh.geometry.index.array.slice(0,3)],[6,7,8])
 layer.dispose()
})

test('a metadata patch does not authorize unrelated navigation revisions',()=>{
 const manifest={schema:'NNV1',version:patchSet.base,maps:Object.fromEntries(
  [patchSet.id,'streets','customs','reserve'].map(id=>[id,{file:id+'_v3_navmesh.bin.gz',detail:true}]))}
 assert.deepEqual(navEntry(manifest,patchSet.id,patchSet.source),manifest.maps[patchSet.id])
 assert.deepEqual(navEntry(manifest,'streets',patchSet.streets),manifest.maps.streets)
 assert.deepEqual(navEntry(manifest,'customs',patchSet.customs),manifest.maps.customs)
 assert.throws(()=>navEntry(manifest,'streets',patchSet.customs))
 assert.throws(()=>navEntry(manifest,'customs',patchSet.streets))
 assert.throws(()=>navEntry(manifest,patchSet.id,patchSet.streets))
 assert.throws(()=>navEntry(manifest,'streets',patchSet.source))
 assert.throws(()=>navEntry(manifest,'reserve',patchSet.source))
 assert.throws(()=>navEntry(manifest,patchSet.id,'0'.repeat(64)))
})
