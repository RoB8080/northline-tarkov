import type {Layers,XZ} from './support.ts'
import type {Underground} from './reserve-detail.ts'
import {box,contains} from './model.ts'

type XYZ=[number,number,number]
type Rim={vertices:XYZ[];rims:[number,number][];cell:number}
type Edge=[XYZ,XYZ]
type Triangle=[XYZ,XYZ,XYZ]

// Only unambiguous, closed boundaries. Never bridge an open or branched portal.
function loops(p:Rim){
 const adj=new Map<number,number[]>()
 for(const [i,j] of p.rims){
  for(const [a,b] of [[i,j],[j,i]]){const list=adj.get(a)??[];list.push(b);adj.set(a,list)}
 }
 const seen=new Set<number>(),rings:XYZ[][]=[]
 for(const start of adj.keys()){
  if(seen.has(start))continue
  const ring:XYZ[]=[]
  let i=start,prev=-1
  while(!seen.has(i)){
   seen.add(i)
   const pair=adj.get(i)!
   if(pair.length!==2)break
   ring.push(p.vertices[i])
   const next=pair[0]===prev?pair[1]:pair[0]
   prev=i;i=next
  }
  if(i===start&&ring.length>=3)rings.push(ring)
 }
 return rings
}
function edges(points:XYZ[]):Edge[]{
 return points.map((p,i)=>[p,points[(i+1)%points.length]])
}
function at([a,b]:Edge,x:number):XYZ{
 const t=(x-a[0])/(b[0]-a[0])
 return [x,a[1]+t*(b[1]-a[1]),a[2]+t*(b[2]-a[2])]
}

// Difference of a native void and the foundation, split at every crossing.
// The two contours can cross many times along a diagonal facade.
function strip(rim:XYZ[],base:XZ[],faces:Triangle[]){
 const outside=edges(rim)
 const nearest=(x:number,z:number)=>{
  let dist=Infinity,y=0
  for(const [a,b] of outside){
   const dx=b[0]-a[0],dz=b[2]-a[2]
   const t=Math.min(1,Math.max(0,((x-a[0])*dx+(z-a[2])*dz)/(dx*dx+dz*dz||1)))
   const d=(x-a[0]-t*dx)**2+(z-a[2]-t*dz)**2
   if(d<dist){dist=d;y=a[1]+t*(b[1]-a[1])}
  }
  return y
 }
 const inner=edges(base.map(([x,z])=>[x,nearest(x,z),z]))
 const xs=new Set([...outside,...inner].map(([a])=>a[0]))
 for(const [a,b] of outside)for(const [c,d] of inner){
  const dx=b[0]-a[0],dz=b[2]-a[2],u=d[0]-c[0],v=d[2]-c[2]
  const det=dx*v-dz*u
  if(!det)continue
  const t=((c[0]-a[0])*v-(c[2]-a[2])*u)/det
  const s=((c[0]-a[0])*dz-(c[2]-a[2])*dx)/det
  if(t>0&&t<1&&s>0&&s<1)xs.add(a[0]+dx*t)
 }
 const sorted=[...xs].sort((a,b)=>a-b)
 const edgesAt=(list:Edge[],x:number)=>list.filter(([a,b])=>(a[0]<x)!==(b[0]<x))
 for(let i=1;i<sorted.length;i++){
  const l=sorted[i-1],r=sorted[i],x=(l+r)/2
  if(r-l<1e-6)continue
  const cuts=[...edgesAt(outside,x),...edgesAt(inner,x)].sort((a,b)=>at(a,x)[2]-at(b,x)[2])
  let hole=false,floor=false
  for(let j=0;j+1<cuts.length;j++){
   const a=cuts[j],b=cuts[j+1]
   if(outside.includes(a))hole=!hole
   else floor=!floor
   if(!hole||floor)continue
   const p=at(a,l),q=at(a,r),u=at(b,l),v=at(b,r)
   if(u[2]-p[2]>1e-6)faces.push([p,q,u])
   if(v[2]-q[2]>1e-6)faces.push([u,q,v])
  }
 }
}

export function foundationSeams(m:Layers,patch:Rim){
 const result:Triangle[]=[]
 const shells=loops(patch)
 for(const b of m.building_sections?.buildings??[]){
  if(b.cut_terrain_on_select||b.levels.some(l=>l.ordinal<0))continue
  const floor=b.levels.find(l=>l.ordinal===1)
  const footprint=floor?.footprint as XZ[][][]|undefined
  if(!floor||!footprint?.length)continue
  const skirts=m.skirts.filter(([key])=>key===b.building_id)
  if(!skirts.length)continue
  for(const [base,...holes] of footprint){
   if(holes.length||!base.length)continue
   const bounds=box(base)
   for(const rim of shells){
    const ys=rim.map(p=>p[1])
    if(Math.max(...ys)-Math.min(...ys)>.25)continue
    // A shaft or stair opening does not trace the entire ground storey.
    if(box(rim.map(([x,,z])=>[x,z])).some((q,i)=>Math.abs(q-bounds[i])>patch.cell*2))continue
    if(!rim.every(([x,y,z])=>skirts.some(([,top,low,paths])=>low<=y+.05&&y<=top+.05&&
      paths.some(line=>line.some(([u,v])=>(x-u)**2+(z-v)**2<=(patch.cell*3)**2)))))continue
    strip(rim,base,result)
   }
  }
 }
 return result
}

// An underground slab is also an exterior threshold only where its edge
// meets the DEM at grade and a nearby open rim crosses that same slab.
export function thresholds(data:Underground,patch:Rim,sample:(x:number,z:number)=>number|undefined,measuredApproach=false){
 const faces:Triangle[]=[],paint:number[]=[]
 const vertices=[...new Set(patch.rims.flat())].map(i=>patch.vertices[i])
 for(const [,y,paths] of data.layers)for(const poly of paths){
  const ring=poly[0]
  if(!ring?.length||poly.length>1)continue
  const [l,t,r,b]=box(ring)
  const rim=vertices.filter(([x,h,z])=>x>=l&&x<=r&&z>=t&&z<=b&&Math.abs(h-y)<.6&&contains([x,z],ring))
  if(!rim.length)continue
  // Accept one entrance edge per slab. Require the entire approach strip
  // to be inside the surveyed deck (convex, no internal shafts).
  const corners=ring.filter(([x,z],i)=>!i||x!==ring[0][0]||z!==ring[0][1])
  const area=corners.reduce((a,[x,z],i)=>{
   const [u,v]=corners[(i+1)%corners.length]
   return a+x*v-z*u
  },0)
  const sides=corners.map(([x,z],i)=>{
   const [u,v]=corners[(i+1)%corners.length],len=Math.hypot(u-x,v-z)
   const dx=(u-x)/len,dz=(v-z)/len
   const nx=-dz*Math.sign(area),nz=dx*Math.sign(area)
   const depth=([a,c]:XZ)=>(a-x)*nx+(c-z)*nz
   return {x,z,dx,dz,nx,nz,len,depth}
  })
  if(!area||sides.some(s=>s.len<.01||corners.some(p=>s.depth(p)<-.001)))continue
  for(const {x,z,dx,dz,nx,nz,len,depth} of sides){
   const reach=4
   if(!rim.some(([a,,c])=>depth([a,c])<reach))continue
   const n=Math.ceil(len/.25),step=len/n
   const at=(i:number,d:number):XZ=>[x+dx*i*step+nx*d,z+dz*i*step+nz*d]
   if([at(0,reach),at(n,reach)].some(p=>sides.some(s=>s.depth(p)<-.001)))continue
   let run=0
   for(let i=0;i<n&&run<1;i++){
    const p=at(i+.5,0),ground=sample(...p)
    run=ground!=null&&Math.abs(y-ground)<.15&&rim.some(([a,,c])=>Math.hypot(a-p[0],c-p[1])<reach)?run+step:0
   }
   if(run<1)continue
   // Extend the approach material from just outside the entrance. The
   // actual higher ground wins the depth test. Taper centimetric drops
   // back into the measured terrain, never across an open void.
   const row=(i:number)=>{
    const [a,c]=at(i,0),[u,v]=at(i,reach),[p,q]=at(i,-.55)
    const ground=sample(p,q),lip=sample(a,c)
    const edge:XYZ=[a,y,c],inner:XYZ=[u,y,v]
    const toe:XYZ|undefined=ground!=null&&lip!=null&&Math.abs(lip-y)<.15&&Math.abs(ground-y)<.2?[p,ground-.015,q]:undefined
    return {edge,inner,toe,uv:at(i,-.3)}
   }
   let a=row(0)
   for(let i=1;i<=n;i++){
    const c=row(i)
    function quad(p:XYZ,q:XYZ,r:XYZ,s:XYZ){
     faces.push([p,q,r],[r,q,s])
     paint.push(...a.uv,...c.uv,...a.uv,...a.uv,...c.uv,...c.uv)
    }
    quad(a.edge,c.edge,a.inner,c.inner)
    if(!measuredApproach&&a.toe&&c.toe)quad(a.toe,c.toe,a.edge,c.edge)
    a=c
   }
   break
  }
 }
 return {faces,paint}
}
