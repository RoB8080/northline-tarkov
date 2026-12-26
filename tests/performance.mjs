import test from 'node:test'
import assert from 'node:assert/strict'
import {Box3,Vector3,Frustum,Matrix4} from 'three'
import {clusterIndex,demandFrames,detailVisible,intersects,pixelRatio} from '../ui/performance.ts'

test('Demand rendering sleeps, coalesces updates, wakes and throttles passive follow',()=>{
 let next=0,frames=0,follow=false
 const queue=new Map(),timers=new Map()
 const clock={
  requestAnimationFrame(fn){queue.set(++next,fn);return next},
  cancelAnimationFrame(id){queue.delete(id)},
  setTimeout(fn){timers.set(++next,fn);return next},
  clearTimeout(id){timers.delete(id)}
 }
 function step(list,t){const tasks=[...list.values()];list.clear();tasks.forEach(f=>f(t))}
 const loop=demandFrames(()=>frames++,()=>follow,clock)
 loop.request();loop.request();step(queue,16)
 assert.equal(frames,1)
 assert.equal(queue.size+timers.size,0)
 step(queue,3016);assert.equal(frames,1)
 follow=true;loop.request();step(queue,3030)
 loop.request();step(queue,3046)
 assert.equal(frames,2);assert.equal(timers.size,1)
 step(timers);step(queue,3080);assert.equal(frames,3)
 loop.request();step(queue,3090);follow=false;loop.request();step(queue,3106)
 assert.equal(frames,4);assert.equal(timers.size,0)
 loop.request();loop.dispose();loop.request();assert.equal(queue.size,0)
})
test('Six planes reject all exterior directions, keeping a single intersecting corner',()=>{
 const frustum=new Frustum().setFromProjectionMatrix(new Matrix4())
 const corner=new Box3(new Vector3(.99,.99,.99),new Vector3(30,12,19))
 assert.ok(intersects(corner,frustum.planes))
 for(const axis of ['x','y','z'])for(const sign of [-1,1]){
  const delta=new Vector3();delta[axis]=sign*3
  assert.ok(!intersects(new Box3(new Vector3(-1,-1,-1),new Vector3(1,1,1)).translate(delta),frustum.planes))
 }
})
test('Culling retains long triangles, trimmed walls and original pick indices after compaction',()=>{
 const pos=new Float32Array([300,0,0,301,0,0,302,1,0, .9,4,0,400,4,0,400,5,0])
 const c=clusterIndex(Uint32Array.of(0,1,2,3,4,5),pos,{parts:[[0,'wall','0'],[1,'wall','1']],trim:Float32Array.of(0,0,0,4,4,4),faces:true})
 assert.equal(c.update(new Frustum().setFromProjectionMatrix(new Matrix4()).planes),3)
 assert.equal(c.faces[0],1)
 assert.deepEqual([...c.indices.slice(0,3)],[3,4,5])
 assert.equal(c.update([]),6);assert.deepEqual([...c.faces],[0,1])
})
test('Projection threshold has hysteresis; mini caps at 1 while the main view caps at 1.5',()=>{
 const view={eye:new Vector3(),pixels:1000}
 for(const [distance,shown,result] of [[400,true,false],[300,true,true],[300,false,false],[230,false,true]])
  assert.equal(detailVisible(new Vector3(0,0,distance),1,view,shown),result)
 assert.deepEqual([pixelRatio(2),pixelRatio(2,true),pixelRatio(.9,true)],[1.5,1,.9])
})
