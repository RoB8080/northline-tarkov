import {signedField} from './terrain.mjs'
import {exteriorRing} from './play.mjs'

// The decorative outline never becomes the playable mask. Close narrow bays
// in metres, not screen pixels, and simplify the closed exterior only.
function simplify(path,error){
 const out=[]
 function split(a,b){
  const [x,z]=path[a],dx=path[b][0]-x,dz=path[b][1]-z
  let worst=error*error,mid=-1
  for(let i=a+1;i<b;i++){
   const u=path[i][0]-x,v=path[i][1]-z
   const f=Math.min(1,Math.max(0,(u*dx+v*dz)/(dx*dx+dz*dz||1)))
   const d=(u-f*dx)**2+(v-f*dz)**2
   if(d>worst){worst=d;mid=i}
  }
  if(mid<0)out.push(path[a])
  else{split(a,mid);split(mid,b)}
 }
 split(0,path.length-1)
 return out
}

function boundaries(mask,w,x0,z0,step){
 const links=new Map(),loops=[]
 for(let p=0;p<mask.length;p++)if(mask[p]){
  if(!mask[p-w])links.set(p,p+1)
  if(!mask[p+1])links.set(p+1,p+w+1)
  if(!mask[p+w])links.set(p+w+1,p+w)
  if(!mask[p-1])links.set(p+w,p)
 }
 while(links.size){
  const start=links.keys().next().value
  let p=start,area=0
  const path=[]
  do{
   const q=links.get(p)
   if(q===undefined)break
   links.delete(p)
   area+=(p%w)*(q/w|0)-(q%w)*(p/w|0)
   path.push([x0+(p%w)*step,z0+(p/w|0)*step])
   p=q
  }while(p!==start)
  if(area>0&&p===start){path.push(path[0]);loops.push(path)}
 }
 return loops
}

export function frameRings(rings,mode,indoor){
 if(mode==='exact')return rings
 const points=rings.flat(),xs=points.map(p=>p[0]),zs=points.map(p=>p[1])
 const x=Math.min(...xs),X=Math.max(...xs),z=Math.min(...zs),Z=Math.max(...zs)
 const rectangle=[[[x,z],[X,z],[X,Z],[x,Z]]]
 if(mode==='rect')return rectangle
 const compact=indoor&&Math.max(X-x,Z-z)<450
 const radius=compact?Math.max(18,Math.min(X-x,Z-z)*.33):Math.max(9,Math.min(38,Math.min(X-x,Z-z)*.037))
 const step=Math.max(.32,Math.max(X-x,Z-z)/850)
 const tolerance=compact?Math.max(3,radius*.15):Math.max(step*1.6,radius*.081)
 const pad=radius+4*step,x0=x-pad,z0=z-pad
 const w=Math.ceil((X-x+2*pad)/step),h=Math.ceil((Z-z+2*pad)/step)
 const mask=new Uint8Array(w*h)
 for(const ring of rings){
  const rows=Array.from({length:h},()=>[])
  let [a,b]=ring.at(-1)
  for(const [u,v] of ring){
   for(let j=Math.ceil((Math.min(v,b)-z0)/step-.5);z0+(j+.5)*step<Math.max(v,b);j++){
    rows[j].push(Math.ceil((a+(z0+(j+.5)*step-b)*(u-a)/(v-b)-x0)/step-.5))
   }
   a=u;b=v
  }
  rows.forEach((row,j)=>{
   row.sort((a,b)=>a-b)
   for(let i=1;i<row.length;i+=2)mask.fill(1,j*w+row[i-1],j*w+row[i])
  })
 }
 // The EDT encodes +/-12. Give the dilation radius exactly ten units.
 const units=10*step/radius
 const by=signedField(mask,w,h,units)
 for(let i=0;i<mask.length;i++)mask[i]=Number(by[i]<=234)
 const back=signedField(mask,w,h,units)
 // Reserve the simplifier's error budget on the outside to protect thin tips.
 const limit=127.5-106.25*(1-(tolerance+step)/radius)
 for(let i=0;i<mask.length;i++)mask[i]=Number(back[i]<=limit)
 const loops=boundaries(mask,w,x0,z0,step)
 if(!loops.length)return rectangle
 const simple=loops.map(loop=>simplify(loop,tolerance)).filter(p=>p.length>=3)
 if(!simple.length)return rectangle
 // A museum base is one piece even for detached annexes.
 if(simple.length>1)return [exteriorRing({clip:simple.map(p=>[p]),borders:[]})]
 return simple
}

// Use the same survey as the gold line, independent of render meshes, water
// and the decorative frame. Resample uniformly so densely surveyed corners
// carry no extra weight. A periodic Gaussian suppresses small recesses and
// rounds both kinds of turn without an open seam at the first vertex.
export function fogOutline(extent){
 const ring=exteriorRing(extent),segments=[]
 let length=0,a=ring.at(-1)
 for(const b of ring){
  const span=Math.hypot(b[0]-a[0],b[1]-a[1])
  if(span>0)segments.push({a,b,start:length,span})
  length+=span
  a=b
 }
 if(length<2)return ring
 const n=Math.max(16,Math.ceil(length/.4)),step=length/n
 const sigma=Math.min(1.85,length/16),radius=Math.ceil(3.5*sigma/step)
 const weights=Array.from({length:radius+1},(_,k)=>Math.exp(-.5*(k*step/sigma)**2))
 const total=2*weights.reduce((x,y)=>x+y)-1
 const samples=[]
 for(let i=0,j=0;i<n;i++){
  const s=i*step
  while(j+1<segments.length&&s>=segments[j+1].start)j++
  const {a,b,start,span}=segments[j],t=(s-start)/span
  samples.push([a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])])
 }
 const smooth=samples.map(([x,z],i)=>{
  for(let k=1;k<=radius;k++){
   const left=samples[(i-k+n)%n],right=samples[(i+k)%n]
   x+=weights[k]*(left[0]+right[0])
   z+=weights[k]*(left[1]+right[1])
  }
  return [x/total,z/total]
 })
 // Remove redundant collinear samples before computing metric distances.
 const result=simplify([...smooth,smooth[0]],.012)
 return result.length>=3?result:ring
}

// Bilinear interpolation can give a positive distance at a convex vertex
// even when the unsmoothed survey is part of the field. Split each real
// edge at texel centres. Within a cell the interpolant on the edge is a
// quadratic; cap its maximum, with a small guard for R16F and UV rounding.
// All interior texel centres are already nonpositive. A bilinear patch
// has no strict interior maximum, so this protects the entire polygon.
export function protectSurvey({field,w,step,box},ring){
 const corrections=new Map()
 const uv=([x,z])=>[(x-box.x)/step-.5,(z-box.y)/step-.5]
 function crossings(times,a,b){
  for(let i=Math.floor(Math.min(a,b))+1;i<Math.max(a,b);i++)times.push((i-a)/(b-a))
 }
 let [x,z]=uv(ring.at(-1))
 for(const point of ring){
  const [X,Z]=uv(point),dx=X-x,dz=Z-z,times=[0,1]
  crossings(times,x,X);crossings(times,z,Z)
  times.sort((a,b)=>a-b)
  for(let j=1;j<times.length;j++){
   const a=times[j-1],b=times[j],mid=(a+b)*.5
   const u=Math.floor(x+mid*dx),v=Math.floor(z+mid*dz),p=v*w+u
   const sample=t=>{
    const s=x+t*dx-u,r=z+t*dz-v
    return (1-r)*((1-s)*field[p]+s*field[p+1])+r*((1-s)*field[p+w]+s*field[p+w+1])
   }
   const first=sample(a),last=sample(b),curve=2*(first+last-2*sample(mid))
   const t=curve<0 ? .5+(first-last)/(2*curve) : 0
   const peak=t>0&&t<1?sample(a+t*(b-a)):Math.max(first,last)
   const excess=peak+.1 // field units are decimetres
   if(excess>0)for(const k of [p,p+1,p+w,p+w+1]){
    if(excess>(corrections.get(k)??0))corrections.set(k,excess)
   }
  }
  x=X;z=Z
 }
 for(const [i,amount] of corrections)field[i]-=amount
}
