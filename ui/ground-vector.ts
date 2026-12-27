import {groundKind,frost} from './snow.ts'
import {hazardBoundary} from './hazard-boundary.ts'
import * as T from 'three'
import type {Relief} from './relief'

// The textures store exact vector coordinates and a spatial index, never a raster
// of the map. A pixel tests the original triangles in reverse SVG painter order.
export function vectorIndex(r:Relief,g:T.BufferGeometry,count:number,features:import('./types').Feature[]=[]){
 const {minX,minZ,cols,rows,step_m}=r.m,step=6
 const w=Math.ceil(cols*step_m/step),h=Math.ceil(rows*step_m/step)
 const grid=Array.from({length:w*h},()=>[] as number[])
 const p=g.getAttribute('position'),t=g.getAttribute('tint')
 const col=new T.Color(),records:number[]=[]
 function triangle(x:number,z:number,u:number,v:number,s:number,b:number,rgb:number){
  const det=(u-x)*(b-z)-(v-z)*(s-x)
  if(Math.abs(det)<1e-7)return
  const id=records.length/12
  records.push(x,z,u,v,s,b,det,groundKind(rgb),col.r,col.g,col.b,r.m.structures&&(rgb===0x9b392e||rgb===0x912f37)?1:0)
  const a=Math.max(0,Math.floor((Math.min(z,v,b)-minZ)/step)),end=Math.min(h-1,Math.floor((Math.max(z,v,b)-minZ)/step))
  for(let j=a;j<=end;j++){
   const lo=minZ+j*step,hi=lo+step
   let left=Infinity,right=-Infinity
   function edge(x:number,z:number,u:number,v:number){
    if(z>v){[z,v]=[v,z];[x,u]=[u,x]}
    if(z>hi||v<lo)return
    const m=v===z?0:(u-x)/(v-z)
    const l=z>=lo?x:x+(lo-z)*m,k=v<=hi?u:u+(hi-v)*m
    left=Math.min(l,k,left);right=Math.max(l,k,right)
   }
   edge(x,z,u,v);edge(u,v,s,b);edge(s,b,x,z)
   for(let k=Math.max(0,Math.floor((left-minX)/step));k<=Math.min(w-1,Math.floor((right-minX)/step));k++)grid[j*w+k].push(id)
  }
 }
 for(let i=0;i<count;i+=3){
  const rgb=col.fromBufferAttribute(t,i).getHex()
  if(rgb===0x3e4041||rgb===0x292c29)continue // rock silhouettes replaced by solids
  const x=-p.getX(i),z=p.getZ(i),u=-p.getX(i+1),v=p.getZ(i+1),s=-p.getX(i+2),b=p.getZ(i+2)
  if(features.length&&(rgb===0xdb7051||rgb===0xcb5252))continue
  triangle(x,z,u,v,s,b,rgb)
 }
 for(const mine of [false,true]){
  const rings=features.filter(f=>f.kind===(mine?'danger_small':'danger')).map(f=>f.rings[0] as [number,number][]).filter(Boolean)
  const rgb=mine?0xdb7051:0xcb5252
  col.setHex(rgb)
  for(const [[x,z],[u,v]] of hazardBoundary(rings)){
   const l=Math.hypot(u-x,v-z),a=(u-x)/l,b=(v-z)/l,w=mine?.38:.56
   for(let j=0;j<l;j+=mine?3.7:6){
    const k=Math.min(l,j+(mine?2.4:4)),X=x+a*j,Z=z+b*j,U=x+a*k,V=z+b*k
    triangle(X-b*w,Z+a*w,X+b*w,Z-a*w,U-b*w,V+a*w,rgb)
    triangle(U-b*w,V+a*w,U+b*w,V-a*w,X+b*w,Z-a*w,rgb)
   }
  }
 }
 const head=new Float32Array(w*h*4),flat:number[]=[]
 grid.forEach((list,i)=>{
  head[i*4]=flat.length;head[i*4+1]=list.length
  for(let j=list.length-1;j>=0;j--)flat.push(list[j])
 })
 function texture(data:Float32Array,width:number,height:number){
  const tex=new T.DataTexture(data,width,height,T.RGBAFormat,T.FloatType)
  tex.needsUpdate=true
  return tex
 }
 function packed(a:number[]){
  const size=Math.max(1,Math.ceil(a.length/4096)),data=new Float32Array(size*4096)
  data.set(a);return texture(data,1024,size)
 }
 const tiles=texture(head,w,h),ids=packed(flat),tri=packed(records)
 return {uniforms:{tiles:{value:tiles},ids:{value:ids},tri:{value:tri},origin:{value:new T.Vector3(minX,minZ,step)}},
  dispose(){tiles.dispose();ids.dispose();tri.dispose()}}
}
export const vectorGLSL=`
 uniform highp sampler2D tiles,ids,tri;
 uniform vec3 origin;
 uniform bool winter;
 ivec2 atIndex(int i){return ivec2(i%1024,i/1024);}
 vec3 vectorPaint(vec2 p,vec3 base){
  ivec2 tile=ivec2(floor((p-origin.xy)/origin.z));
  if(any(lessThan(tile,ivec2(0)))||any(greaterThanEqual(tile,textureSize(tiles,0))))return base;
  ivec2 head=ivec2(texelFetch(tiles,tile,0).xy);
  for(int k=head.x;k<head.x+head.y;k++){
   int t=3*int(texelFetch(ids,atIndex(k/4),0)[k%4]);
   vec4 ab=texelFetch(tri,atIndex(t),0),cd=texelFetch(tri,atIndex(t+1),0);
   vec2 e=ab.zw-ab.xy,f=cd.xy-ab.xy,s=p-ab.xy;
   float u=(s.x*f.y-s.y*f.x)/cd.z,v=(e.x*s.y-e.y*s.x)/cd.z;
   if(min(min(u,v),1.-u-v)>=-.000001){
    vec4 paint=texelFetch(tri,atIndex(t+2),0);
    if(paint.a>.5)return paint.rgb*mix(.24,1.,smoothstep(.55,.61,fract((p.x+p.y)/6.)));
    if(winter){
     if(cd.w==1.)return base;
     if(cd.w==2.)return ${frost.dirt};
     if(cd.w==3.)return ${frost.road};
     if(cd.w==4.)return ${frost.plaza};
     if(cd.w==5.)return ${frost.trees};
    }
    return paint.rgb;
   }
  }
  return base;
 }`
