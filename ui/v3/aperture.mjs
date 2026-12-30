import {Vector3} from 'three'
import {verticalPart} from './local-support.mjs'
import {has} from './focus.mjs'

export function inOpening(row,x,z){
 return row.opening?.contains(x,z)??has(row.shape??row.l.shape??row.b,x,z)
}

// Rasterise the very same indexed, mirrored and trimmed meshes used by
// planModel. The selected survey component seeds the flood. A bounding box,
// a different storey or the continuation of a vertical facade cannot seed it.
export function projectOpening(mask,inner,grid,level,rows){
 const {x,z,w,h,step}=grid
 const {support,y,cut,vertical}=level
 const bottom=Math.min(y,support?.bottom??y)-.35,top=Math.max(cut,support?.top??cut)
 const cells=new Uint8Array(mask.length)
 const a=new Vector3(),b=a.clone(),c=a.clone()
 function project(a,b,c,measured=false,flight=false,other=false,start=-Infinity){
  const ux=b.x-a.x,uz=b.z-a.z,vx=c.x-a.x,vz=c.z-a.z
  const det=ux*vz-uz*vx
  if(Math.abs(det)<1e-8)return // vertical faces have no XZ area
  const left=Math.max(0,Math.floor((Math.min(a.x,b.x,c.x)-x)/step))
  const right=Math.min(w-1,Math.floor((Math.max(a.x,b.x,c.x)-x)/step))
  const first=Math.max(0,Math.floor((Math.min(a.z,b.z,c.z)-z)/step))
  const last=Math.min(h-1,Math.floor((Math.max(a.z,b.z,c.z)-z)/step))
  for(let j=first;j<=last;j++)for(let i=left;i<=right;i++){
   const k=j*w+i
   if(mask[k]||cells[k]||inner?.[k]>=128)continue
   const px=x+(i+.5)*step,pz=z+(j+.5)*step,dx=px-a.x,dz=pz-a.z
   const u=(dx*vz-dz*vx)/det,v=(dz*ux-dx*uz)/det
   if(u<0||v<0||u+v>1)continue
   if(!measured){
    const altitude=a.y+u*(b.y-a.y)+v*(c.y-a.y)
    const band=support?.at(px,pz,altitude)
    if(altitude<(band?.floor_y??y)-.35)continue
    if(other||altitude>(band?Math.min(band.floor_cut_y,band.ceiling_y):cut)){
     if(!flight||support&&(!band||altitude>band.ceiling_y))continue
     const span=vertical.at(px,pz,altitude,1)
     if(!span||start>=span.floor_cut_y-.32)continue
    }
   }
   cells[k]=1
  }
 }
 for(const t of support?.planes??[]){
  // Measured support faces are already clipped to the patch and its holes.
  project(a.set(t.a.x,0,t.a.y),b.set(t.b.x,0,t.b.y),c.set(t.c.x,0,t.c.y),true)
 }
 for(const {i,g,mt} of level.landings?rows.concat(level.landings):rows){
  const part=vertical&&verticalPart(i)
  const flight=part>0&&part<=3
  const high=flight?Math.max(top,vertical.top):top
  if(i.minY>high||i.maxY<bottom||!['structure','stairs','wall','floor'].includes(i.category))continue
  const other=i.cut_role==='overhead'||(i.cut_floor!=null&&i.cut_floor!==level.index&&i.category!=='stairs')
  if(other&&!flight)continue
  const p=g.attributes.position,ix=g.index.array
  for(let k=0;k<ix.length;k+=3){
   a.fromBufferAttribute(p,ix[k]).applyMatrix4(mt)
   b.fromBufferAttribute(p,ix[k+1]).applyMatrix4(mt)
   c.fromBufferAttribute(p,ix[k+2]).applyMatrix4(mt)
   if(Math.min(a.y,b.y,c.y)>high||Math.max(a.y,b.y,c.y)<bottom)continue
   project(a,b,c,false,flight,other,part===1?i.minY:-Infinity)
  }
 }
 const queue=new Int32Array(mask.length)
 let n=0
 function visit(k){
  if(!cells[k])return
  cells[k]=0;mask[k]=1;queue[n++]=k
 }
 function spread(k){
  if(k%w)visit(k-1)
  if(k%w!==w-1)visit(k+1)
  visit(k-w);visit(k+w)
 }
 for(let k=0;k<mask.length;k++)if(mask[k])spread(k)
 for(let j=0;j<n;j++)spread(queue[j])
 return {
  box:[x,z,x+w*step,z+h*step],
  contains(px,pz){
   const i=Math.floor((px-x)/step),j=Math.floor((pz-z)/step)
   return i>=0&&i<w&&j>=0&&j<h&&!!mask[j*w+i]
  },
  // Reuse identical rows for the navigation ID atlas without a GPU pass.
  paint(ctx){
   ctx.beginPath()
   for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    if(!mask[j*w+i])continue
    const start=i
    while(i+1<w&&mask[j*w+i+1])i++
    ctx.rect(x+start*step,z+j*step,(i-start+1)*step,step)
   }
   ctx.fill()
  }
 }
}
