import test from 'node:test'
import {cameraGesture,cameraDelta,cameraBlend} from '../ui/camera-motion.ts'
import {nearCamera} from '../ui/sections.ts'
import assert from 'node:assert/strict'
import {planeTarget,panHeight,settleY} from '../ui/camera-plane.ts'
import {Vector3,PerspectiveCamera} from 'three'
test('ground to B1 and back: reproject target along the optical axis without moving the camera',()=>{
 const c=new PerspectiveCamera(42,1.6,1,3000)
 c.position.set(-12,60,13)
 c.lookAt(9,5,-23)
 const ray=c.getWorldDirection(new Vector3()),eye=c.position.clone()
 for(const y of [-17,-8,5,15,5]){
  const aim=planeTarget(c.position,ray,y)
  assert.equal(aim.y,y)
  const t=new Vector3().copy(aim)
  c.lookAt(t)
  assert.ok(c.position.equals(eye))
  assert.ok(c.getWorldDirection(new Vector3()).distanceTo(ray)<1e-12)
  const screen=t.project(c)
  assert.ok(Math.hypot(screen.x,screen.y)<1e-12)
 }
})
test('horizontal and rear intersections do not flip the camera, return from underground eases and settles',()=>{
 assert.equal(planeTarget({x:0,y:-4,z:0},{x:1,y:-1,z:0},10),undefined)
 assert.equal(planeTarget({x:0,y:8,z:0},{x:1,y:0,z:0},2),undefined)
 let y=-4
 for(let i=0;i<100;i++){
  const next=settleY(y,10,.016)
  assert.ok(next>=y&&next<=10&&next-y<3)
  y=next
 }
 assert.equal(y,10)
})
test('pan elevation bridges missing samples without zero fill or discontinuity',()=>{
 const h=i=>i===12?NaN:18+Math.floor(i/5)
 assert.equal(panHeight(2,2,5,5,h),20)
 assert.ok(Math.abs(panHeight(2,2-.00001,5,5,h)-panHeight(2,2+.00001,5,5,h))<.0001)
 assert.equal(panHeight(2,2,5,5,()=>NaN),undefined)
})

test('wheel wake uses input time, then real high-refresh frame intervals',()=>{
 assert.equal(cameraDelta(5004,12,5000),4)
 assert.equal(cameraDelta(4999,12,5000),0)
 assert.equal(cameraDelta(5050,12,5000),1000/60)
 assert.equal(cameraDelta(5100,5050),34)
 for(const hz of [60,120,144,240]){
  const dt=1000/hz
  assert.equal(cameraDelta(dt,0),dt)
  assert.ok(Math.abs((1-cameraBlend(dt,0,false))**hz-Math.exp(-1000/67))<1e-10)
 }
})
test('115 ms wheel submission stays monotone across delayed layout and overlapping revisions',()=>{
 for(const sign of [-1,1]){
  const g=cameraGesture(),sent=[]
  const view={range:100}
  let v=view.range
  const tick=(props,t)=>{
   const dest=g.current.range??props.range
   const before=v
   v+=(dest-v)*cameraBlend(t,0,false)
   assert.ok((v-before)*sign>0)
  }
  g.edit({range:100*Math.exp(sign*.1)})
  for(let t=5;t<=115;t+=5)tick(view,5)
  g.submit(p=>sent.push(p))
  g.confirm({...view})
  tick(view,5)
  const first={...view,...sent[0]}
  g.edit({range:first.range*Math.exp(sign*.1)})
  g.submit(p=>sent.push(p))
  g.confirm(first)
  assert.equal(g.current.range,sent[1].range)
  const next={...first,...sent[1]}
  for(let i=0;i<20;i++)tick(first,5)
  g.confirm(next)
  assert.deepEqual(g.current,{})
  tick(next,5)
  assert.equal(JSON.stringify(next),JSON.stringify({range:next.range}))
 }
})
test('near scene enters below 210 and remains through the 210–240 band',()=>{
 let near=false
 assert.deepEqual([250,221,210,209,211,239,240,239].map(r=>near=nearCamera(r,near)),
  [false,false,false,true,true,true,false,false])
})
