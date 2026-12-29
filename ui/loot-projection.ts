import {Matrix4} from 'three'
import type {Cluster} from './loot.ts'
import type {board} from './scene'

type Engine=Pick<ReturnType<typeof board>,'size'|'surfaceY'|'measured'|'qa'>
const view=new Matrix4()
const projected=new WeakMap<Cluster[],Projection>()
class Projection {
 readonly heights:Float64Array
 readonly indices:Uint32Array
 readonly xs:Float64Array
 readonly ys:Float64Array
 readonly matrix=new Matrix4()
 width=0
 height=0
 count=0
 constructor(engine:Engine,groups:Cluster[]){
  this.indices=new Uint32Array(groups.length)
  this.xs=new Float64Array(groups.length)
  this.ys=new Float64Array(groups.length)
  this.heights=Float64Array.from(groups,c=>(engine.measured?
   c.points.reduce((sum,p)=>sum+engine.surfaceY(p.floor,p.x,p.z,p.y),0)/c.points.length:
   engine.surfaceY(c.floor,c.x,c.z))+.35)
 }
}

// World centres and membership are immutable for the lifetime of a ranked
// tier. Reject offscreen centres in clip space, keeping the original gutter.
export function projectLoot(engine:Engine,groups:Cluster[]){
 let data=projected.get(groups)
 if(!data){data=new Projection(engine,groups);projected.set(groups,data)}
 const {size:{x:w,y:h},qa:{camera}}=engine
 view.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
 if(data.width===w&&data.height===h&&view.equals(data.matrix))return data
 data.width=w;data.height=h;data.matrix.copy(view)
 const m=view.elements,bx=1+120/w,by=1+60/h
 let count=0
 for(let i=0;i<groups.length;i++){
  const x=-groups[i].x,y=data.heights[i],z=groups[i].z
  const d=m[3]*x+m[7]*y+m[11]*z+m[15]
  if(!(d>0)||Math.abs(m[2]*x+m[6]*y+m[10]*z+m[14])>d)continue
  const px=m[0]*x+m[4]*y+m[8]*z+m[12]
  if(Math.abs(px)>bx*d)continue
  const py=m[1]*x+m[5]*y+m[9]*z+m[13]
  if(Math.abs(py)>by*d)continue
  data.indices[count]=i
  data.xs[count]=(px/d+1)*w*.5
  data.ys[count]=(1-py/d)*h*.5
  count++
 }
 data.count=count
 return data
}
