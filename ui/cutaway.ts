import {DataArrayTexture,LinearFilter,RedFormat,Vector4} from 'three'
import type {Vec} from './types.ts'

export type Region={polygons:Vec[][][];terrain:number;rocks:number}
type Point={x:number;y:number;z:number}
export const clearance=5,feather=5
const reach=clearance+feather,extent=reach+2,size=512,maxLayers=16
const stride=3,maxSteps=32

// Exact separable Euclidean distance transform. Vertical sweep, then the
// lower envelope of squared-distance parabolas in each row. One byte per texel.
export function distanceField(rgba:Uint8ClampedArray,n:number,step:number){
 const sq=new Float32Array(n*n),out=new Uint8Array(n*n)
 const v=new Int32Array(n),start=new Float64Array(n)
 for(let x=0;x<n;x++){
  let d=n*2
  for(let i=x;i<sq.length;i+=n){
   d=rgba[i*4+3]?0:d+1
   sq[i]=d*d
  }
  d=n*2
  for(let i=sq.length-n+x;i>=0;i-=n){
   d=sq[i]===0?0:d+1
   sq[i]=Math.min(sq[i],d*d)
  }
 }
 for(let i=0;i<sq.length;i+=n){
  let k=0
  v[0]=0;start[0]=-Infinity
  for(let q=1;q<n;q++){
   let cross
   for(;;){
    const p=v[k]
    cross=(sq[i+q]-sq[i+p])/(2*(q-p))+(q+p)/2
    if(cross>start[k])break
    k--
   }
   k++;v[k]=q;start[k]=cross
  }
  const last=k
  k=0
  for(let x=0;x<n;x++){
   while(k<last&&start[k+1]<x)k++
   const p=v[k]
   out[i+x]=Math.min(255,Math.round(Math.sqrt((p-x)**2+sq[i+p])*step*255/extent))
  }
 }
 return out
}

// Separate elevation bands so selecting two basements on a slope cannot
// project the shallower one's opening from the bottom of the deeper one.
export function bands(regions:Region[]){
 const groups=new Map<number,Region[]>()
 for(const r of regions){
  const flags=Number(r.terrain<1e6)+2*Number(r.rocks<1e6)
  if(!flags||!r.polygons.length)continue
  const list=groups.get(flags)??[]
  list.push({...r});groups.set(flags,list)
 }
 const result:Region[]=[]
 for(const list of groups.values()){
  const height=(r:Region)=>Math.min(r.terrain,r.rocks)
  list.sort((a,b)=>height(a)-height(b))
  while(list.length>Math.floor(maxLayers/groups.size)||list.some((r,i)=>i&&height(r)-height(list[i-1])<.25)){
   let j=1
   for(let i=2;i<list.length;i++)if(height(list[i])-height(list[i-1])<height(list[j])-height(list[j-1]))j=i
   const [next]=list.splice(j,1)
   list[j-1].polygons=list[j-1].polygons.concat(next.polygons)
  }
  result.push(...list)
 }
 return result
}

function raster(paths:Vec[][][],ctx:CanvasRenderingContext2D){
 let x=Infinity,z=Infinity,right=-Infinity,bottom=-Infinity
 for(const poly of paths)for(const ring of poly)for(const p of ring){
  x=Math.min(x,p[0]);z=Math.min(z,p[1]);right=Math.max(right,p[0]);bottom=Math.max(bottom,p[1])
 }
 const scale=(Math.max(right-x,bottom-z)+2*extent)/(size-2)
 x-=extent+scale;z-=extent+scale
 ctx.resetTransform();ctx.clearRect(0,0,size,size)
 ctx.setTransform(1/scale,0,0,1/scale,-x/scale,-z/scale)
 for(const poly of paths){
  ctx.beginPath()
  for(const ring of poly){
   ring.forEach(([u,w],i)=>ctx[i?'lineTo':'moveTo'](u,w))
   ctx.closePath()
  }
  ctx.fill('evenodd')
 }
 return {x,z,width:size*scale,field:distanceField(ctx.getImageData(0,0,size,size).data,size,scale)}
}

// Points use game XZ, the camera uses Three's mirrored X. Keep static queries
// (storey ownership, loot filtering) independent of the current projection.
// Native rim faces extend five metres below a jagged DEM edge. Cut them
// together with the lip even where it dips slightly under the selected slab.
export const approachDepth=2,retainingDepth=5
export function intersectsOpening(x:number,z:number,h:number,inside:(x:number,z:number)=>boolean,y?:number,eye?:Point,depth=0){
 if(y!=null&&y<=h-depth)return false
 if(inside(x,z))return true
 if(!eye||y==null||y<=h||eye.y-y<=.001)return false
 const along=(y-h)/(eye.y-y)
 const dx=(x+eye.x)*along,dz=(z-eye.z)*along
 const step=Math.max(1/maxSteps,stride/Math.max(.001,Math.hypot(dx,dz)))
 for(let j=1;j<=maxSteps;j++){
  const t=Math.min(1,j*step)
  if(inside(x+t*dx,z+t*dz))return true
  if(t===1)break
 }
 return false
}

export function cutaway(){
 const boxes=Array.from({length:maxLayers},()=>new Vector4())
 const settings=boxes.map(()=>new Vector4())
 const texture=new DataArrayTexture(new Uint8Array([255]),1,1,1)
 texture.format=RedFormat;texture.magFilter=texture.minFilter=LinearFilter
 texture.needsUpdate=true
 const uniforms={openings:{value:texture},openingBoxes:{value:boxes},openingSettings:{value:settings},openingCount:{value:0}}
 let ctx:CanvasRenderingContext2D|undefined
 let layers:ReturnType<typeof raster>[]=[]
 function build(regions:Region[]){
  if(!ctx){
   const canvas=document.createElement('canvas')
   canvas.width=canvas.height=size
   ctx=canvas.getContext('2d',{willReadFrequently:true})!
  }
  const batch=bands(regions)
  const canvas=ctx
  layers=batch.map(r=>raster(r.polygons,canvas))
  uniforms.openingCount.value=layers.length
  if(!layers.length)return
  const data=new Uint8Array(size*size*layers.length)
  layers.forEach(({x,z,width,field},i)=>{
   const r=batch[i]
   data.set(field,i*size*size)
   boxes[i].set(x,z,width,Math.min(r.terrain,r.rocks))
   settings[i].set(Number(r.terrain<1e6),Number(r.rocks<1e6),0,0)
  })
  texture.dispose()
  texture.image={data,width:size,height:size,depth:layers.length}
  texture.needsUpdate=true
 }
 // Picking mirrors the shader; purely spatial queries never change with the camera.
 function removed(x:number,z:number,y?:number,eye?:Point,rock=false,depth=0){
  return layers.some(({x:left,z:top,width,field},i)=>{
   if(!(rock?settings[i].y:settings[i].x))return false
   return intersectsOpening(x,z,boxes[i].w,(px,pz)=>{
    const u=Math.floor((px-left)*size/width),v=Math.floor((pz-top)*size/width)
    return u>=0&&v>=0&&u<size&&v<size&&field[v*size+u]*extent/255<clearance+feather/2
   },y,eye,depth)
  })
 }
 return {uniforms,build,removed,dispose:()=>texture.dispose()}
}

export const cutGLSL=`
uniform highp sampler2DArray openings;
uniform int openingCount;
uniform vec4 openingBoxes[${maxLayers}],openingSettings[${maxLayers}];
// Trace the line from the foreground fragment down to the selected deck.
// The swept window also clears the wall tops and the vertical footprint.
float opening(vec3 world,bool rock,float depth){
 vec3 ray=world-cameraPosition;
 vec2 p=vec2(-world.x,world.z);
 float d=${extent}.0;
 for(int i=0;i<openingCount;i++){
  vec4 box=openingBoxes[i];
  if((rock?openingSettings[i].y:openingSettings[i].x)<.5||world.y<=box.w-depth)continue;
  vec2 uv=(p-box.xy)/box.z;
  vec2 delta=ray.y<-.001&&world.y>box.w?vec2(-ray.x,ray.z)*((box.w-world.y)/ray.y)/box.z:vec2(0.);
  if(any(lessThan(max(uv,uv+delta),vec2(0.)))||any(greaterThan(min(uv,uv+delta),vec2(1.))))continue;
  // Fixed spacing keeps existing taps stationary as a grazing ray lengthens.
  float dt=max(1./${maxSteps}.,${stride}./max(.001,length(delta)*box.z));
  for(int j=0;j<=${maxSteps};j++){
   float t=min(1.,float(j)*dt);
   vec2 q=uv+delta*t;
   d=min(d,textureLod(openings,vec3(q,float(i)),0.).r*${extent}.0);
   if(d<=${clearance}.)return 1.;
   if(t>=1.)break;
  }
 }
 return 1.-smoothstep(${clearance}.0,${reach}.0,d);
}
float opening(vec3 world,bool rock){return opening(world,rock,0.);}
`
