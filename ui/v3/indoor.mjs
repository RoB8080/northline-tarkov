import {Vector3} from 'three'
import {has} from './focus.mjs'

// A footprint is NOT a lid. Use actual opaque triangles in one mesh and one
// height band. Cancel only reversed, shared edges after normalising winding.
// Open seams, holes and disconnected pieces therefore all limit clearance.
function slabs({mt,g}){
 const layers=new Map(),v=new Vector3(),vertices=[]
 const p=g.attributes.position,index=g.index.array
 function vertex(i){
  if(vertices[i])return vertices[i]
  v.fromBufferAttribute(p,i).applyMatrix4(mt)
  return vertices[i]={x:v.x,y:v.y,z:v.z,i}
 }
 function edge(edges,a,b){
  const reverse=edges.get(b.i*p.count+a.i)
  if(reverse?.count){reverse.count--;return}
  const key=a.i*p.count+b.i
  const old=edges.get(key)
  if(old)old.count++
  else edges.set(key,{a,b,count:1})
 }
 for(let i=0;i<index.length;i+=3){
  const a=vertex(index[i]),b=vertex(index[i+1]),c=vertex(index[i+2])
  const area=(b.x-a.x)*(c.z-a.z)-(b.z-a.z)*(c.x-a.x)
  if(Math.abs(area)<.001)continue
  const band=Math.round(a.y*4)
  if(Math.round(b.y*4)!==band||Math.round(c.y*4)!==band)continue
  let layer=layers.get(band)
  if(!layer)layers.set(band,layer={bottom:Infinity,top:-Infinity,edges:new Map()})
  layer.bottom=Math.min(layer.bottom,a.y,b.y,c.y)
  layer.top=Math.max(layer.top,a.y,b.y,c.y)
  const u=area>0?b:c,w=area>0?c:b
  edge(layer.edges,a,u);edge(layer.edges,u,w);edge(layer.edges,w,a)
 }
 for(const layer of layers.values())layer.edges=[...layer.edges.values()].filter(e=>e.count)
 return layers.values()
}

// Grow a rectangle around the prop, stopping each side at the boundary.
// For each edge keep one separating axis. Winding distinguishes inside
// from outside, including for uncovered courtyards and holes.
function clearance(edges,x,z,rx,rz){
 let winding=0,left=Infinity,right=Infinity,back=Infinity,front=Infinity
 for(const {a,b,count} of edges){
  const dx=b.x-a.x,dz=b.z-a.z,u=x-a.x,v=z-a.z
  if((a.z>z)!==(b.z>z)&&u<dx*v/dz)winding+=dz>0?count:-count
  const l=x-rx-Math.max(a.x,b.x),r=Math.min(a.x,b.x)-x-rx
  const k=z-rz-Math.max(a.z,b.z),f=Math.min(a.z,b.z)-z-rz
  const gap=Math.max(l,r,k,f)
  if(gap<=0){
   // The boxes overlap. A diagonal can still separate the two shapes.
   // Bound motion towards its line by the L1 norm of its normal.
   const dot=dz*u-dx*v
   const pad=(Math.abs(dot)-Math.abs(dz)*rx-Math.abs(dx)*rz)/(Math.abs(dx)+Math.abs(dz))
   if(!(pad>0))return
   if(dz*dot>0)left=Math.min(left,pad)
   else right=Math.min(right,pad)
   if(dx*dot<0)back=Math.min(back,pad)
   else front=Math.min(front,pad)
  }else if(gap===l)left=Math.min(left,l)
  else if(gap===r)right=Math.min(right,r)
  else if(gap===k)back=Math.min(back,k)
  else front=Math.min(front,f)
 }
 if(winding&&Number.isFinite(left+right+back+front))return {left,right,back,front}
}

function* certifyInteriors(site,rows){
 if(!(site.id>0)||site.below||!site.footprint?.length)return
 let top=-Infinity
 const props=[],roofs=[]
 for(const row of rows){
  const {i,anchor}=row,[x,,z]=i.aabb_min,[X,Y,Z]=i.aabb_max
  top=Math.max(top,Y)
  if(anchor||i.building_id!==site.id)continue
  if(i.cut_role==='interior_prop'){
   if(i.category!=='prop'&&i.category!=='container')continue
   const level=site.levels[i.cut_floor],cx=(x+X)/2,cz=(z+Z)/2
   if(!level||level.ord<=0||level.openApron)continue
   props.push({row,cx,cz,rx:(X-x)/2+.12,rz:(Z-z)/2+.12,base:level.y,shape:level.shape??site})
  }else if((i.cut_role==='structure'||i.cut_role==='overhead')&&
    ['roof','structure','floor'].includes(i.category)&&X-x>=2&&Z-z>=2)roofs.push(row)
 }
 if(!props.length)return
 for(const roof of roofs){
  yield
  const [x,,z]=roof.i.aabb_min,[X,Y,Z]=roof.i.aabb_max
  const candidates=props.filter(p=>p.cx-p.rx>=x&&p.cx+p.rx<=X&&p.cz-p.rz>=z&&p.cz+p.rz<=Z&&p.base+2<=Y)
  if(!candidates.length)continue
  for(const layer of slabs(roof)){
   for(const p of candidates){
    const {row,cx,cz,rx,rz,base}=p
    const bottom=row.i.aabb_min[1]
    if(layer.bottom<Math.max(row.i.aabb_max[1]+.15,base+2)||p.inside===false)continue
    const room=clearance(layer.edges,cx,cz,rx,rz)
    if(!room||!(p.inside??=has(p.shape,cx,cz)))continue
    // Worst ray shift is bounded by the centre-to-eye displacement
    // times (slabTop-bottom)/(eyeY-bottom), plus the prop half-extents.
    const h=layer.top-bottom
    const slope=Math.min(room.left,room.right,room.back,room.front)/h
    if(slope>(row.cover?.slope??0))row.cover={x:cx,z:cz,bottom,top,slope,
     left:room.left/h,right:room.right/h,back:room.back/h,front:room.front/h}
   }
  }
 }
}

// Run alongside the existing mesh jobs, without sending another copy of
// the map to a worker. Discard temporary per-roof edges before upload.
export async function prepareInteriors(sites,plan,signal){
 signal?.throwIfAborted()
 const owners=new Map()
 for(const groups of [plan.chunks,plan.repeated,plan.facades])for(const rows of groups)for(const row of rows){
  const id=row.i.building_id
  if(!id)continue
  if(!owners.has(id))owners.set(id,[])
  owners.get(id).push(row)
 }
 let until=performance.now()+6
 for(const site of sites){
  for(const _ of certifyInteriors(site,owners.get(site.id)??[])){
   if(performance.now()<until)continue
   if(globalThis.scheduler?.yield)await globalThis.scheduler.yield()
   else await new Promise(resolve=>setTimeout(resolve,0))
   signal?.throwIfAborted()
   until=performance.now()+6
  }
 }
}

// Positive only when ALL rays are covered. A signed lower bound in metres
// on how far the eye must move to flip the decision, for the cell cache.
export function coverMargin(c,eye,near){
 // Eye is in reflected render space. All clearance measurements use map X.
 const x=-eye.x-c.x,z=eye.z-c.z,y=eye.y-c.bottom
 return Math.min(eye.y-c.top-near,(y*c.left+x)/(1+c.left),(y*c.right-x)/(1+c.right),
  (y*c.back+z)/(1+c.back),(y*c.front-z)/(1+c.front))
}
