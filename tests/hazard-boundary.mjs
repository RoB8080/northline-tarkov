import assert from 'node:assert/strict'
import test from 'node:test'
import {hazardBoundary} from '../ui/hazard-boundary.ts'
const rect=(x,y,w,h)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]]
const perimeter=r=>hazardBoundary(r).reduce((sum,[[x,z],[u,v]])=>sum+Math.hypot(u-x,v-z),0)
test('hazard outline drops shared borders, duplicates and nested triggers',()=>{
 const a=rect(0,0,4,4)
 assert.equal(perimeter([a,a,rect(1,1,1,1),rect(4,0,2,4)]),20)
 assert.equal(perimeter([a,rect(2,2,4,4)]),24)
 assert.equal(perimeter([a,rect(8,0,1,1)]),20)
})
test('hazard boundary preserves safe islands and concave edges',()=>{
 assert.equal(perimeter([rect(0,0,3,1),rect(0,2,3,1),rect(0,1,1,1),rect(2,1,1,1)]),16)
})
