import * as T from 'three'
// Cache native terrain and the highest road independently. Sampling a
// single maximum would move a ground trigger up onto a bridge. Only sample
// tiles under active volumes, and never fabricate a DEM surface over a hole.
export function zoneSupport(land,support,datum){
 const {minX,minZ,maxX,maxZ}=land.bounds
 const w=Math.ceil(maxX-minX),h=Math.ceil(maxZ-minZ)
 const data=new Uint16Array(w*h*2),known=new Uint8Array(w*h)
 const tex=new T.DataTexture(data,w,h,T.RGFormat,T.HalfFloatType)
 const encode=y=>T.DataUtils.toHalfFloat(Number.isFinite(y)?y:-4096)
 data.fill(encode(null))
 const sx=(maxX-minX)/w,sz=(maxZ-minZ)/h
 let prior
 function sync(pieces){
  if(pieces===prior)return
  prior=pieces
  let dirty=false
  for(const {polygon:[ring]} of pieces){
   const xs=ring.map(p=>(p[0]-minX)/sx),zs=ring.map(p=>(p[1]-minZ)/sz)
   const x0=Math.max(0,Math.floor(Math.min(...xs))-2),x1=Math.min(w,Math.ceil(Math.max(...xs))+2)
   const z0=Math.max(0,Math.floor(Math.min(...zs))-2),z1=Math.min(h,Math.ceil(Math.max(...zs))+2)
   for(let j=z0;j<z1;j++)for(let i=x0;i<x1;i++){
    const k=j*w+i
    if(known[k])continue
    known[k]=1;dirty=true
    const x=minX+(i+.5)*sx,z=minZ+(j+.5)*sz
    // Mesh-only scenes have sparse query triangles between real streets.
    // Use the lowest non-bridge paving hit there, never a DEM hole or the
    // topmost deck. Without a hit the support remains explicitly unknown.
    const ground=land.surface(x,z,datum)
    data[k*2]=encode(ground??(land.queryOnly?support.paving(x,z):null))
    data[k*2+1]=encode(support.deck(x,z))
   }
  }
  if(dirty)tex.needsUpdate=true
 }
 return {tex,sync,dispose:()=>tex.dispose()}
}
// The route path contains X,Z,cumulative metres. Resample Y on native faces,
// taking the higher deck where the route crosses a bridge.
export function drape(meta,bin,land){
 const base=land.height
 const grid=new Map(),key=(x,z)=>Math.floor(x/8)*65536+Math.floor(z/8)
 for(const row of meta.instances){
  if(!['road','bridge','street','pavement'].includes(row.category))continue
  const p=meta.prototypes[row.prototype_id],m=new T.Matrix4().fromArray(row.matrix)
  const xyz=new Float32Array(bin,p.position_offset,p.vertex_count*3),ix=new (p.index_type==='uint32'?Uint32Array:Uint16Array)(bin,p.index_offset,p.index_count)
  const v=Array.from({length:p.vertex_count},(_,i)=>new T.Vector3().fromArray(xyz,3*i).applyMatrix4(m))
  for(let i=0;i<ix.length;i+=3){
   const a=v[ix[i]],b=v[ix[i+1]],c=v[ix[i+2]],u=b.x-a.x,w=b.z-a.z,r=c.x-a.x,s=c.z-a.z,d=u*s-w*r
   const v1=b.y-a.y,v2=c.y-a.y
   if(Math.abs(d)<.00001||Math.abs(d)<.56*Math.hypot(d,v1*s-v2*w,u*v2-r*v1))continue
   const triangle={a,b,c,u,w,r,s,d,bridge:row.category==='bridge'}
   for(let x=Math.floor(Math.min(a.x,b.x,c.x)/8);x<=Math.floor(Math.max(a.x,b.x,c.x)/8);x++)
    for(let z=Math.floor(Math.min(a.z,b.z,c.z)/8);z<=Math.floor(Math.max(a.z,b.z,c.z)/8);z++){
     const k=x*65536+z
     if(!grid.has(k))grid.set(k,[])
     grid.get(k).push(triangle)
    }
  }
 }
 function hit(x,z,low){
  let y=low?Infinity:-Infinity
  for(const {a,b,c,u,w,r,s,d,bridge} of grid.get(key(x,z))??[]){
   if(low&&bridge)continue
   const i=((x-a.x)*s-(z-a.z)*r)/d,j=(u*(z-a.z)-w*(x-a.x))/d
   if(i>=0&&j>=0&&i+j<=1){
    const h=a.y*(1-i-j)+b.y*i+c.y*j
    y=low?Math.min(y,h):Math.max(y,h)
   }
  }
  return y
 }
 const deck=(x,z)=>hit(x,z,false),paving=(x,z)=>hit(x,z,true)
 return Object.assign((x,z)=>Math.max(base(x,z),deck(x,z)),{deck,paving,base:land.surface??base})
}
