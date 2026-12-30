import * as T from 'three'
import clipping from 'polygon-clipping'

// All coordinates here are survey XYZ, before the scene reflection. Use the
// same planes, containment test and support ranking on CPU and GPU.
const step=2
const width=1024
function faces(polygon){
 const rings=polygon.map(r=>r.map(([x,z])=>new T.Vector2(x,z)))
 const indices=T.ShapeUtils.triangulateShape(rings[0],rings.slice(1))
 const flat=rings.flat()
 return indices.map(t=>t.map(i=>flat[i]))
}

// A merged survey can end at the foot of a ramp. Follow an upward-facing
// walkable triangle only from a surveyed vertex of matching height. Stop
// at the first level landing, never chain across other floors or facades.
export function rampSupports(level,index,rows){
 const extra=[],a=new T.Vector3(),b=a.clone(),c=a.clone(),cross=a.clone(),edge=a.clone()
 const key=v=>v.toArray().map(x=>Math.round(x*100)).join('/')
 for(const {i,g,mt} of rows){
  if(i.cut_floor!==index||!['stairs','floor','structure','wall'].includes(i.category))continue
  const p=g.attributes.position,ix=g.index.array,ramps=[],flats=[]
  for(let k=0;k<ix.length;k+=3){
   a.fromBufferAttribute(p,ix[k]).applyMatrix4(mt)
   b.fromBufferAttribute(p,ix[k+1]).applyMatrix4(mt)
   c.fromBufferAttribute(p,ix[k+2]).applyMatrix4(mt)
   cross.subVectors(b,a).cross(edge.subVectors(c,a))
   const area=cross.length()
   if(area<.5||cross.y<.8*area)continue
   const span=Math.max(a.distanceTo(b),a.distanceTo(c),b.distanceTo(c))
   const rise=Math.max(a.y,b.y,c.y)-Math.min(a.y,b.y,c.y)
   const flat=rise<.08
   if(flat?span>9:rise<.35||rise>4||area/span<.65)continue
   const verts=[a.clone(),b.clone(),c.clone()]
   const keys=verts.map(key)
   if(flat){flats.push({verts,keys});continue}
   let anchor,missing=false
   for(const v of verts){
    const h=level.support.at(v.x,v.z,v.y)
    if(!h)missing=true
    else if(Math.abs(h.floor_y-v.y)<.18)anchor=h
   }
   if(anchor&&missing)ramps.push({verts,keys,anchor})
  }
  const ends=new Map()
  function add(verts,anchor){
   const triangle=verts.map(v=>v.toArray())
   extra.push({...anchor,triangles_xyz:[triangle],footprint:[[verts.map(v=>[v.x,v.z])]]})
  }
  for(const {verts,keys,anchor} of ramps){
   add(verts,anchor)
   for(const k of keys)ends.set(k,anchor)
  }
  // A triangulated landing may fan out from a single shared corner.
  for(const {verts,keys} of flats){
   const shared=keys.find(k=>ends.has(k))
   if(shared)add(verts,ends.get(shared))
  }
 }
 return extra
}

export function supportField(patches){
 if(!patches?.length)return
 const planes=[]
 let minX=Infinity,minZ=Infinity,maxX=-Infinity,maxZ=-Infinity
 let bottom=Infinity,low=Infinity,top=-Infinity,ceiling=-Infinity
 function add(p,polygon,dx=0,dz=0,x=0,z=0,y=p.floor_y){
  for(const [a,b,c] of faces(polygon)){
   const u=b.x-a.x,v=b.y-a.y,r=c.x-a.x,s=c.y-a.y,d=u*s-v*r
   if(Math.abs(d)<1e-9)continue
   const base=y+dx*(a.x-x)+dz*(a.y-z)
   const offsets=[p.ceiling_y,p.floor_cut_y,p.low_cut_y].map(h=>h-p.floor_y)
   for(const q of [a,b,c]){
    minX=Math.min(minX,q.x);minZ=Math.min(minZ,q.y)
    maxX=Math.max(maxX,q.x);maxZ=Math.max(maxZ,q.y)
    const h=base+dx*(q.x-a.x)+dz*(q.y-a.y)
    bottom=Math.min(bottom,h);low=Math.min(low,h+offsets[2])
    top=Math.max(top,h+Math.min(offsets[0],offsets[1]))
    ceiling=Math.max(ceiling,h+offsets[0])
   }
   planes.push({a,b,c,data:[a.x,a.y,dx,dz,s/d,-r/d,-v/d,u/d,base,...offsets]})
  }
 }
 for(const p of patches){
  if(!p.triangles_xyz?.length){
   for(const poly of p.footprint)add(p,poly)
   continue
  }
  for(const [[x,y,z],[X,Y,Z],[u,v,w]] of p.triangles_xyz){
   const d=(X-x)*(w-z)-(Z-z)*(u-x)
   if(Math.abs(d)<1e-9)continue
   const dx=((Y-y)*(w-z)-(v-y)*(Z-z))/d,dz=((X-x)*(v-y)-(u-x)*(Y-y))/d
   // Clip measured triangles to the surveyed outline, including inner rings.
   for(const poly of clipping.intersection(p.footprint,[[[x,z],[X,Z],[u,w],[x,z]]]))add(p,poly,dx,dz,x,z,y)
  }
 }
 if(!planes.length)return
 const cols=1+Math.floor((maxX-minX)/step),rows=1+Math.floor((maxZ-minZ)/step)
 if(cols*rows>1e6)throw RangeError('Oversized local support field')
 const grid=new Array(cols*rows)
 const col=x=>Math.floor((x-minX)/step),row=z=>Math.floor((z-minZ)/step)
 for(const t of planes){
  const {a,b,c}=t
  const i=col(Math.min(a.x,b.x,c.x)),I=col(Math.max(a.x,b.x,c.x))
  const j=row(Math.min(a.y,b.y,c.y)),J=row(Math.max(a.y,b.y,c.y))
  for(let k=j;k<=J;k++)for(let m=i;m<=I;m++)(grid[k*cols+m]??=[]).push(t)
 }
 function at(x,z,y){
  const i=col(x),j=row(z)
  if(i<0||j<0||i>=cols||j>=rows)return
  let result,best=Infinity
  for(const {data:t} of grid[j*cols+i]??[]){
   const dx=x-t[0],dz=z-t[1],u=t[4]*dx+t[5]*dz,v=t[6]*dx+t[7]*dz
   if(u<-.0001||v<-.0001||u+v>1.0001)continue
   const h=t[8]+dx*t[2]+dz*t[3],gap=y-h
   const score=Math.abs(gap)+(gap<-.35?10000:0)
   if(score>=best)continue
   best=score
   result={floor_y:h,ceiling_y:h+t[9],floor_cut_y:h+t[10],low_cut_y:h+t[11]}
  }
  return result
 }
 return {at,planes,grid,minX,minZ,cols,rows,bottom,low,top,ceiling}
}

// A cell contains references to exact triangles, not a rasterised maximum.
// One immutable float texture for the scene. Zero is the no-patches sentinel.
export function supportTexture(buildings){
 const data=[0,0,0,0]
 for(const b of buildings)for(const l of b.levels){
  const f=l.support
  if(!f)continue
  const pointers=new Map()
  for(const t of f.planes){
   pointers.set(t,data.length/4)
   data.push(...t.data)
  }
  l.supportRef=data.length/4
  data.push(f.minX,f.minZ,f.cols,f.rows)
  const start=data.length
  data.length+=4*f.grid.length
  data.fill(0,start)
  f.grid.forEach((cell,i)=>{
   data[start+4*i]=data.length/4
   data[start+4*i+1]=cell.length
   for(let k=0;k<cell.length;k+=4)for(let j=k;j<k+4;j++)data.push(pointers.get(cell[j])??0)
  })
 }
 if(data.length===4)return null
 const height=Math.ceil(data.length/(4*width))
 if(height>4096)throw RangeError('Local support table too large')
 const pixels=new Float32Array(width*height*4)
 pixels.set(data)
 const texture=new T.DataTexture(pixels,width,height,T.RGBAFormat,T.FloatType)
 texture.needsUpdate=true
 return texture
}

export const supportGLSL=`
uniform highp sampler2D localSupport;
vec4 supportRow(int i){
 return texelFetch(localSupport,ivec2(i%1024,i/1024),0);
}
bool supportAt(int ref,vec3 p,out vec4 limits){
 limits=vec4(0.);
 if(ref==0)return false;
 vec4 grid=supportRow(ref);
 ivec2 g=ivec2(floor((p.xz-grid.xy)/2.));
 if(any(lessThan(g,ivec2(0)))||any(greaterThanEqual(g,ivec2(grid.zw))))return false;
 ivec2 cell=ivec2(supportRow(ref+1+g.y*int(grid.z)+g.x).xy);
 float best=1e8;
 vec4 ids;
 for(int i=0;i<cell.y;i++){
  if(i%4==0)ids=supportRow(cell.x+i/4);
  int k=int(ids[i%4]);
  vec4 a=supportRow(k),b=supportRow(k+1);
  vec2 d=p.xz-a.xy;
  float u=dot(b.xy,d),v=dot(b.zw,d);
  if(u<-.0001||v<-.0001||u+v>1.0001)continue;
  vec4 t=supportRow(k+2);
  float y=t.x+dot(a.zw,d),gap=p.y-y;
  float score=abs(gap)+(gap<-.35?10000.:0.);
  if(score>=best)continue;
  best=score;
  limits=vec4(y,y+t.yzw);
 }
 return best<1e8;
}
`
