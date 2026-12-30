import {projectOpening} from './aperture.mjs'
import * as T from 'three'
import {isUnderground} from './focus.mjs'
function painter(x,z,w,h,size){
 const canvas=document.createElement('canvas');canvas.width=canvas.height=size
 const ctx=canvas.getContext('2d')
 function fill(paths,color){
  ctx.fillStyle=color
  for(const rings of paths){
   ctx.beginPath()
   for(const path of rings){
    path.forEach(([a,b],i)=>ctx[i?'lineTo':'moveTo']((a-x)*size/w,(b-z)*size/h))
    ctx.closePath()
   }
   ctx.fill('evenodd')
  }
 }
 function texture(){
  const tex=new T.CanvasTexture(canvas);tex.flipY=false;tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=4
  return tex
 }
 return {ctx,fill,texture}
}
// Exact squared Euclidean transform on the local floor raster. Each pass
// takes the lower envelope of parabolas, independent of the search radius.
export function signedField(mask,w,h,step,metric=false){
 const n=Math.max(w,h),sites=new Int32Array(n),start=new Float64Array(n)
 const field=new Float32Array(w*h),f=new Float64Array(n),out=metric?new Float32Array(w*h):new Uint8Array(w*h)
 function line(offset,stride,length){
  let k=-1
  for(let q=0;q<length;q++){
   f[q]=field[offset+stride*q]
   if(!Number.isFinite(f[q]))continue
   let s=-Infinity
   while(k>=0){
    const v=sites[k]
    s=(f[q]-f[v])/(2*(q-v))+(q+v)/2
    if(s>start[k])break
    k--
   }
   k++;sites[k]=q;start[k]=k?s:-Infinity
  }
  if(k<0)return
  for(let q=0,j=0;q<length;q++){
   while(j<k&&start[j+1]<=q)j++
   const v=sites[j]
   field[offset+stride*q]=f[v]+(q-v)**2
  }
 }
 for(const seed of [1,0]){
  for(let i=0;i<mask.length;i++)field[i]=mask[i]===seed?0:Infinity
  for(let j=0;j<h;j++)line(j*w,1,w)
  for(let i=0;i<w;i++)line(i,w,h)
  for(let i=0;i<mask.length;i++)if(mask[i]!==seed){
   const d=Math.min(12,(Math.sqrt(field[i])-.5)*step)
   out[i]=metric?(seed?d:-d):Math.round(127.5+(seed?1:-1)*d*127.5/12)
  }
 }
 return out
}

// Only the zero crossing is rendered. Reconstruct it from a 2x2 survey
// raster, averaging signed distances (not colours) before quantisation.
// Keep the atlas footprint unchanged, including its one-texel tile gutter.
export function openingField(mask,inner,w,h,step){
 const distance=signedField(mask,w,h,step,true)
 const width=w/2,height=h/2
 const filter=(src,d,k)=>(
  src[d-3*k]+src[d+4*k]+7*(src[d-2*k]+src[d+3*k])+
  21*(src[d-k]+src[d+2*k])+35*(src[d]+src[d+k]))/128
 const rows=new Float32Array(width*h)
 for(let y=0;y<h;y++)for(let x=2;x<width-2;x++){
  rows[y*width+x]=filter(distance,y*w+2*x,1)
 }
 const field=new Uint8Array(width*height).fill(255)
 const islands=inner&&new Uint8Array(width*height)
 for(let y=2;y<height-2;y++)for(let x=2;x<width-2;x++){
  const j=y*width+x,k=2*y*w+2*x
  // Leave 30 cm between the projected walls and the terrain. Encode
  // only the narrow band at 1 cm per unit. The entry mask stays exact.
  const d=filter(rows,2*y*width+x,width)-.30
  field[j]=Math.round(Math.max(0,Math.min(255,127.5+100*d)))
  if(inner)islands[j]=Math.round((inner[k]+inner[k+1]+inner[k+w]+inner[k+w+1])/4)
 }
 return {field,islands}
}

// Use only structural walkable triangles near the selected survey elevation.
// No street, furniture, roof or higher platform enters the distance transform.
export function floorFaces(rows,y){
 const points=[],a=new T.Vector3(),b=a.clone(),c=a.clone()
 let area=0,x=0,z=0
 for(const {g,mt,i} of rows){
  if((i.cut_role&&i.cut_role!=='structure')||i.minY>y+.42||i.maxY<y-.9||!['floor','structure','stairs','prop'].includes(i.category))continue
  const p=g.attributes.position,ix=g.index.array
  for(let j=0;j<ix.length;j+=3){
   a.fromBufferAttribute(p,ix[j]).applyMatrix4(mt)
   if(a.y<y-.9||a.y>y+.42)continue
   b.fromBufferAttribute(p,ix[j+1]).applyMatrix4(mt)
   c.fromBufferAttribute(p,ix[j+2]).applyMatrix4(mt)
   if(Math.abs(b.y-a.y)>.12||Math.abs(c.y-a.y)>.12)continue
   const size=.5*Math.abs((b.x-a.x)*(c.z-a.z)-(c.x-a.x)*(b.z-a.z))
   if(size<.025)continue
   points.push([a.x,a.z,b.x,b.z,c.x,c.z])
   area+=size;x+=size*(a.x+b.x+c.x)/3;z+=size*(a.z+b.z+c.z)/3
  }
 }
 return {points,area,x:area?x/area:null,z:area?z/area:null}
}
export function maskFor(b,level,rows,limit){
 // Use only the selected component as a seed. Include the bounding extent
 // of linked landings when computing the raster resolution, never as fill.
 const shape=level.shape??b
 const floor=!level.shape&&b.below?floorFaces(rows,level.y):{points:[]}
 let [x,z,X,Z]=level.extent??shape.box
 for(const tri of floor.points)for(let j=0;j<6;j+=2){
  x=Math.min(x,tri[j]);z=Math.min(z,tri[j+1])
  X=Math.max(X,tri[j]);Z=Math.max(Z,tri[j+1])
 }
 // Above ground this mask only tests the sight line through adjacent
 // facades. Bound its cost even when opening a district-sized storey.
 const underground=isUnderground(b,level)
 const scale=underground?2:1
 const pitch=Math.max(underground?.0625:.125,(Math.max(X-x,Z-z)+26)/(limit??768))
 const step=pitch/scale
 x-=13;z-=13
 const w=Math.ceil((X+13-x)/pitch)*scale,h=Math.ceil((Z+13-z)/pitch)*scale
 const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h
 const ctx=canvas.getContext('2d',{willReadFrequently:true})
 ctx.setTransform(1/step,0,0,1/step,-x/step,-z/step)
 for(const poly of shape.footprint){
  ctx.beginPath()
  for(const ring of poly){
   ring.forEach(([a,c],j)=>ctx[j?'lineTo':'moveTo'](a,c))
   ctx.closePath()
  }
  ctx.fill('evenodd')
 }
 for(const [a,c,d,e,f,g] of floor.points){
  ctx.beginPath();ctx.moveTo(a,c);ctx.lineTo(d,e);ctx.lineTo(f,g);ctx.closePath();ctx.fill()
 }
 const pixels=ctx.getImageData(0,0,w,h).data,mask=new Uint8Array(w*h)
 for(let i=0;i<mask.length;i++)mask[i]=Number(pixels[4*i+3]>=96)
 let inner
 if(underground&&shape.footprint.some(p=>p.length>1)){
  // Retain internal islands even inside the soft sight corridor.
  ctx.clearRect(x,z,w*step,h*step)
  for(const [, ...rings] of shape.footprint)for(const ring of rings){
   ctx.beginPath()
   ring.forEach(([a,b],i)=>i?ctx.lineTo(a,b):ctx.moveTo(a,b))
   ctx.closePath();ctx.fill()
  }
  const rgba=ctx.getImageData(0,0,w,h).data
  inner=mask.map((v,i)=>v?0:rgba[i*4+3])
 }
 const opening=underground&&level.shape?projectOpening(mask,inner,{x,z,w,h,step},level,rows):undefined
 const {field,islands}=underground?openingField(mask,inner,w,h,step):{field:signedField(mask,w,h,step)}
 const texture=new T.DataTexture(field,w/scale,h/scale,T.RedFormat)
 texture.magFilter=texture.minFilter=T.LinearFilter;texture.needsUpdate=true
 texture.userData={region:[x,z,w*step,h*step],inner:islands,opening}
 return texture
}
// The native topology already contains the entrance holes and their locked rings.
export function adaptiveGeometry(t,bin,bounds){
 const {vertex_count:n,index_count:k,index_offset:offset}=t
 const queryOnly=t.query_only===true||bounds.query_only===true
 const empty=queryOnly&&n===0&&k===0
 if(t.map!==bounds.map||t.index_type!=='uint32'||t.position_offset!==0||
    !Number.isSafeInteger(n)||!Number.isSafeInteger(k)||(!empty&&(n<3||k<3))||k%3||
    !Number.isSafeInteger(offset)||offset<n*12||offset%4||
    t.bin_bytes!==bin.byteLength||offset+k*4!==bin.byteLength)throw Error('地形缓冲不匹配')
 const p=new Float32Array(bin,0,3*n),idx=new Uint32Array(bin,offset,k)
 const {minX,minZ,maxX,maxZ}=bounds
 const uv=new Float32Array(n*2)
 for(let i=0;i<n;i++){
  const j=i*3
  if(!Number.isFinite(p[j]+p[j+1]+p[j+2]))throw Error('地形坐标无效')
  uv[i*2]=(p[j]-minX)/(maxX-minX)
  uv[i*2+1]=(p[j+2]-minZ)/(maxZ-minZ)
 }
 // XZ buckets keep orbit targets on the actual triangles without a full mesh raycast.
 const step=8,width=Math.ceil((maxX-minX)/step)+1
 const cellX=x=>Math.floor((x-minX)/step),cellZ=z=>Math.floor((z-minZ)/step)
 const buckets=[]
 for(let i=0;i<k;i+=3){
  const a=idx[i]*3,b=idx[i+1]*3,c=idx[i+2]*3
  if(Math.max(a,b,c)>=p.length)throw Error('地形索引越界')
  const x0=p[a],x1=p[b],x2=p[c],z0=p[a+2],z1=p[b+2],z2=p[c+2]
  if((x1-x0)*(z2-z0)>=(x2-x0)*(z1-z0))throw Error('地形三角面绕序错误')
  const left=cellX(Math.min(x0,x1,x2)),right=cellX(Math.max(x0,x1,x2))
  const start=cellZ(Math.min(z0,z1,z2)),end=cellZ(Math.max(z0,z1,z2))
  for(let z=start;z<=end;z++)for(let x=left;x<=right;x++)(buckets[z*width+x]??=[]).push(i)
 }
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.BufferAttribute(p,3))
 g.setAttribute('uv',new T.BufferAttribute(uv,2))
 g.setIndex(new T.BufferAttribute(idx,1));g.computeVertexNormals()
 function surface(x,z,referenceY){
  let best=null,distance=Infinity
  const nearest=Number.isFinite(referenceY)
  for(const i of buckets[cellZ(z)*width+cellX(x)]??[]){
   const a=idx[i]*3,b=idx[i+1]*3,c=idx[i+2]*3
   const ax=p[a],az=p[a+2],bx=p[b]-ax,bz=p[b+2]-az,cx=p[c]-ax,cz=p[c+2]-az
   const det=bx*cz-cx*bz
   const u=((x-ax)*cz-(z-az)*cx)/det,v=(bx*(z-az)-bz*(x-ax))/det
   if(u< -1e-6||v< -1e-6||u+v>1.000001)continue
   const y=p[a+1]*(1-u-v)+p[b+1]*u+p[c+1]*v
   if(!nearest)return y
   const delta=Math.abs(y-referenceY)
   if(delta<distance||(delta===distance&&y<best)){best=y;distance=delta}
  }
  return best
 }
 return {g,surface,queryOnly}
}
// Camera only. Do not manufacture support in an atrium or jump to its bottom floor.
export function floorAim(land,x,z,floorY){
 const y=land.surface(x,z,floorY)
 return y!=null&&Math.abs(y-floorY)<1.5?y:floorY
}
export async function terrain(asset){
 const [m,dem,t,bin,cover,boundary,water]=await Promise.all(['terrain_dem.json','terrain_dem.bin.gz','v3_terrain.json','v3_terrain.bin','ground.json','boundary_clip.json','water.json'].map(k=>asset(k,k==='v3_terrain.bin')))
 const {cols:w,rows:h,minX,minZ,step_m:step}=m
 const q=new Uint16Array(dem)
 if(q.length!==w*h)throw Error('DEM size')
 const {g,surface,queryOnly}=adaptiveGeometry(t,bin,m)
 const palette={soil:'#68644e',grass:'#586341',gravel:'#777465',dirt:'#877557',paving:'#84827a',asphalt:'#464c50',rail:'#554940',plaza:'#89867b'}
 const snow={soil:'#778697',grass:'#93a3b1',gravel:'#60707b',dirt:'#596574',paving:'#515d67',asphalt:'#353f49',rail:'#3f4042',plaza:'#69747d'}
 function paint(colors){
  const p=painter(minX,minZ,m.maxX-minX,m.maxZ-minZ,4096)
  p.ctx.fillStyle=colors.soil;p.ctx.fillRect(0,0,4096,4096)
  for(const a of cover.layers??[])p.fill(a.polygon,colors[a.kind]??colors.soil)
  // Preserve the full survey paint. The fragment shader owns the final cut,
  // including any extra terrain between the playable line and the frame.
  return p.texture()
 }
 let summer,ice
 function release(texture){
  if(!texture)return
  texture.dispose()
  texture.image.width=texture.image.height=1
 }
 function height(x,z,referenceY){
  const native=surface(x,z,referenceY)
  if(native!==null)return native
  // Camera fallback over open holes only. No DEM faces or second mask.
  const fx=(x-minX)/step,fz=(z-minZ)/step
  if(fx<0||fz<0||fx>=w-1||fz>=h-1)return -6
  const i=Math.floor(fz)*w+Math.floor(fx),u=fx%1,v=fz%1
  const y=k=>q[k]>=65534?-6:m.minY+q[k]*m.quantum_m
  return (y(i)*(1-u)+y(i+1)*u)*(1-v)+(y(i+w)*(1-u)+y(i+w+1)*u)*v
 }
 return {g,height,surface,queryOnly,boundary:boundary.polygon,referenceY:t.reference_y??m.reference_y,bounds:m,dispose(){g.dispose();release(summer);release(ice);summer=ice=undefined},texture:winter=>winter?(ice??=paint(snow)):(summer??=paint(palette)),water}
}
