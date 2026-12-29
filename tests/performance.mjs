import test from 'node:test'
import assert from 'node:assert/strict'
import {Box3,Vector3,PerspectiveCamera,Frustum,Matrix4} from 'three'
import {clusterIndex,demandFrames,detailVisible,intersects,pixelRatio} from '../ui/performance.ts'
import {hitGrid,measure,winterIcon} from '../ui/overlay-cache.ts'

test('overlay grid matches brute-force anchor and loot avoidance, including wide badges and seams',()=>{
 const grid=hitGrid()
 let seed=29,queries=0,checks=0
 const rnd=()=>((seed=seed*16807%2147483647)/2147483647)
 for(let i=0;i<600;i++){
  const sx=i%10===0?64:Math.floor(rnd()*2560)-35,sy=i%9===0?128:rnd()*1384-15
  const w=i%17===0?146:12,h=12
  const crowded=p=>(p.alpha>.5&&Math.abs(p.sx-sx)<w+p.w+2&&Math.abs(p.sy-sy)<h+p.h+(p.task?12:2))
  const near=grid.nearby(sx,sy,w+2,h+12)
  assert.equal(near.some(crowded),grid.hits.some(crowded))
  assert.equal(new Set(near).size,near.length)
  const fade=p=>Math.max(Math.abs(sx-p.sx)-w-p.w,Math.abs(sy-p.sy)-h-p.h)<9&&p.alpha>0
  const group=grid.nearby(sx,sy,w+9,h+9)
  assert.deepEqual(new Set(group.filter(fade)),new Set(grid.hits.filter(fade)))
  queries+=grid.hits.length;checks+=group.length
  grid.add({sx,sy,w,h,task:i%3===0,alpha:i%5/4})
 }
 assert.ok(checks<queries/10)
})

test('text measurements are scoped to font and context, winter icon cache preserves transforms',()=>{
 let reads=0
 const ctx={font:'12px monospace',measureText:()=>({width:++reads})}
 assert.equal(measure(ctx,'a').width,1)
 assert.equal(measure(ctx,'a').width,1)
 ctx.font='10px monospace'
 assert.equal(measure(ctx,'a').width,2)
 assert.equal(measure({...ctx},'a').width,3)
 let baked=0,live=0
 const tile={},saved=globalThis.document
 globalThis.document={createElement:()=>({getContext:()=>({drawImage(){baked++}})})}
 const t={a:1,d:1,e:0},canvas={filter:'none',globalAlpha:1,getTransform:()=>t,save(){},restore(){},resetTransform(){},drawImage(src){if(src===tile)live++}}
 try{
  for(const x of [0,64,23,81])winterIcon(canvas,tile,x,17,22,1)
  assert.equal(baked,1)
  winterIcon(canvas,tile,1.5,17,22,1)
  assert.equal(baked,2)
  t.e=1;winterIcon(canvas,tile,1,17,22,1)
  assert.equal(live,1)
 }finally{if(saved===undefined)delete globalThis.document;else globalThis.document=saved}
})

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

import {LootLevels,pyramid} from '../ui/loot-levels.ts'
import {LootMotion} from '../ui/loot-motion.ts'
import {projectLoot} from '../ui/loot-projection.ts'
import {markerAtlas,stamp} from '../ui/marker-atlas.ts'

test('lazy zoom tiers preserve full hierarchy order, stable objects and membership invalidation',()=>{
 const points=Array.from({length:160},(_,i)=>({x:i%10,z:i%9,count:i%4+1,group:i%2?'tools':'loose',floor:i%3,bid:i%5}))
 const eager=pyramid(points),levels=new LootLevels()
 const pick=(level,input=points)=>levels.select(input,16*2**(level/2),1024,'D',1,null,0)
 const initial=pick(2)
 assert.equal(initial.level,2)
 assert.equal(levels.strata.tiers.length,3)
 for(const i of [0,5,3,18,2])assert.deepEqual(pick(i).clusters,eager[i])
 assert.equal(pick(2).clusters,initial.clusters)
 assert.equal(pick(2,points.slice(1)).revision,initial.revision+1)
})

test('transparent loot keeps split origins without allocating draw poses',()=>{
 const motion=new LootMotion()
 const a={},b={}
 const chip=(sx,alpha,...points)=>({sx,sy:20,w:10,h:10,alpha,group:{points}})
 motion.layout([chip(40,0,a,b)],0,true)
 assert.equal(motion.sample(0).poses.length,0)
 motion.layout([chip(20,1,a),chip(60,0,b)],1,false,true)
 const poses=motion.sample(1).poses
 assert.equal(poses.length,1)
 assert.equal(poses[0].x,40)
 motion.layout([chip(20,1,a),chip(60,1,b)],201,false,false)
 assert.deepEqual(motion.sample(201).poses.map(p=>p.x),[20,60])
})

test('cached cluster projection matches Three, including mirrored X, camera changes and resize',()=>{
 const camera=new PerspectiveCamera(42,2,1,1500)
 let reads=0
 const e={qa:{camera},size:{x:2000,y:1000},measured:true,surfaceY(f,x,z,y){reads++;return y}}
 const groups=Array.from({length:500},(_,i)=>({x:i%23*18-200,z:i%37*11-187,points:[{y:1},{y:3}]}))
 for(const x of [10,-70,-70]){
  camera.position.set(x,60,-20);camera.lookAt(0,0,0);camera.updateMatrixWorld()
  const result=projectLoot(e,groups)
  const {x:w,y:h}=e.size
  let n=0
  groups.forEach((p,i)=>{
   const v=new Vector3(-p.x,2.35,p.z).project(camera)
   const sx=(1+v.x)*w/2,sy=(1-v.y)*h/2
   if(Math.abs(v.z)>1||sx< -60||sy< -30||sx>w+60||sy>h+30)return
   assert.equal(result.indices[n],i)
   assert.ok(Math.abs(sx-result.xs[n])+Math.abs(sy-result.ys[n])<1e-8)
   n++
  })
  assert.equal(n,result.count)
  assert.equal(projectLoot(e,groups),result)
  assert.equal(reads,1000)
  e.size.x-=200
 }
})

test('sprite atlas reuses moving markers, bounds pages and invalidates at DPR changes',()=>{
 const old=globalThis.document
 let pages=0,bakes=0
 globalThis.document={createElement(){
  pages++
  return {getContext(){return {save(){},beginPath(){},rect(){},clip(){},setTransform(){},restore(){},clearRect(){}}}}
 }}
 try{
  const ctx={drawImage(){}},a=markerAtlas(ctx,1.5)
  const render=(id,x)=>stamp(ctx,a,id,x,15,60,30,()=>bakes++)
  for(let i=0;i<100;i++)render('floor',i/7)
  assert.equal(bakes,1)
  for(let i=0;i<500;i++)render('glyph/'+i,0)
  assert.equal(pages,3)
  render('floor',0)
  assert.equal(bakes,502)
  assert.notEqual(markerAtlas(ctx,1),a)
 }finally{if(old===undefined)delete globalThis.document;else globalThis.document=old}
})

test('dense moving 2D overlay uses cached art and keeps transparent clusters out of the grid',async t=>{
 const {benchmark}=await import('./overlay-bench.mjs')
 // Per-frame means from the matching de905fb8 path, same fixture and DPR.
 for(const [map,winter,baseline] of [
  ['customs',false,{filter:90,blur:119,save:482,zero:316}],
  ['streets-of-tarkov',false,{filter:224,blur:217,save:920,zero:588}],
  ['streets-of-tarkov',true,{filter:224,blur:240,save:1264,zero:588}]
 ]){
  const r=benchmark(map,1.5,400,winter)
  t.diagnostic(JSON.stringify({baseline,r}))
  assert.ok(r.points>1000&&r.hits>250&&r.images>200)
  assert.deepEqual([r.filter,r.blur,r.zero],[0,0,0])
  assert.ok(r.save<baseline.save*.3)
  assert.ok(r.bakedFilter<baseline.filter*.1)
  assert.ok(Number.isFinite(r.ms+r.p95))
 }
})
