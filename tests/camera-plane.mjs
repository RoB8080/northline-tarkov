import test from 'node:test'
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
