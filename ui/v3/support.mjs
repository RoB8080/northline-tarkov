import * as T from 'three'
const canvas=(w,h)=>Object.assign(document.createElement('canvas'),{width:w,height:h})
// Depth guard only. The Boolean zone plan owns all semantics and colour.
// +4096 excludes pixels outside the survey, -4096 denotes no raised deck.
export function hazardSupport(features,b,boundary,sample){
 const w=2048,h=2048,c=canvas(w,h),ctx=c.getContext('2d')
 function trace(rings){
  for(const ring of rings){
   ring.forEach(([x,z],i)=>ctx[i?'lineTo':'moveTo']((x-b.minX)/(b.maxX-b.minX)*w,(z-b.minZ)/(b.maxZ-b.minZ)*h))
   ctx.closePath()
  }
 }
 ctx.beginPath()
 for(const polygon of boundary)trace(polygon)
 ctx.clip('evenodd')
 ctx.fillStyle='white'
 for(const f of features){
  ctx.beginPath()
  trace([f.outline.map(({x,z})=>[x,z])])
  ctx.fill('evenodd')
 }
 const rgba=ctx.getImageData(0,0,w,h).data,top=new Uint16Array(w*h)
 top.fill(T.DataUtils.toHalfFloat(4096))
 const clear=T.DataUtils.toHalfFloat(-4096)
 for(let j=0;j<h;j++)for(let i=0,k=j*w;i<w;i++,k++){
  if(!rgba[k*4+3])continue
  const x=b.minX+(i+.5)*(b.maxX-b.minX)/w,z=b.minZ+(j+.5)*(b.maxZ-b.minZ)/h
  const y=sample.deck(x,z)
  if(!Number.isFinite(y)){top[k]=clear;continue}
  const base=sample.base(x,z)
  top[k]=T.DataUtils.toHalfFloat(Math.max(base??-Infinity,y))
 }
 const height=new T.DataTexture(top,w,h,T.RedFormat,T.HalfFloatType)
 height.needsUpdate=true
 return height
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
   const triangle={a,b,c,u,w,r,s,d}
   for(let x=Math.floor(Math.min(a.x,b.x,c.x)/8);x<=Math.floor(Math.max(a.x,b.x,c.x)/8);x++)
    for(let z=Math.floor(Math.min(a.z,b.z,c.z)/8);z<=Math.floor(Math.max(a.z,b.z,c.z)/8);z++){
     const k=x*65536+z
     if(!grid.has(k))grid.set(k,[])
     grid.get(k).push(triangle)
    }
  }
 }
 function deck(x,z){
  let y=-Infinity
  for(const {a,b,c,u,w,r,s,d} of grid.get(key(x,z))??[]){
   const i=((x-a.x)*s-(z-a.z)*r)/d,j=(u*(z-a.z)-w*(x-a.x))/d
   if(i>=0&&j>=0&&i+j<=1)y=Math.max(y,a.y*(1-i-j)+b.y*i+c.y*j)
  }
  return y
 }
 return Object.assign((x,z)=>Math.max(base(x,z),deck(x,z)),{deck,base:land.surface??base})
}
