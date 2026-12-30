import * as T from 'three'
import {has} from './focus.mjs'

export function zoneBand(bottom,top,level){
 const lo=level?Math.max(bottom,level.y-.35):bottom
 const hi=level?Math.min(top,level.detail??level.cut):top
 return hi>lo?[lo,hi]:null
}

// One RGBA32F stream for all contours. Edges use source XZ in metres.
// The existing floor shader reads this only on visible horizontal fragments.
export function zoneLayer(u){
 let prev,signature,tex
 function sync(pieces,key,levels){
  if(prev===pieces&&signature===key)return
  prev=pieces;signature=key
  const data=[]
  for(const {polygon,mask,bottom,top,focus} of pieces){
   let x=Infinity,z=Infinity,X=-Infinity,Z=-Infinity
   for(const [a,b] of polygon[0]){
    x=Math.min(x,a);X=Math.max(X,a);z=Math.min(z,b);Z=Math.max(Z,b)
   }
   const cx=(x+X)/2,cz=(z+Z)/2
   const local=levels.filter(({b,l})=>has(l.shape??b,cx,cz)||has(b,cx,cz))
   const bands=local.length?local.map(({l})=>zoneBand(bottom,top,l)):[[bottom,top]]
   for(const band of bands){
    if(!band)continue
    const offset=data.length
    data.push(x,z,X,Z,...band,focus?mask:-mask,0)
    for(const ring of polygon)for(let j=1;j<ring.length;j++)data.push(...ring[j-1],...ring[j])
    data[offset+7]=data.length/4
   }
  }
  u.zoneSize.value=data.length/4
  if(!data.length)return
  const height=Math.ceil(data.length/1024)
  if(!tex||tex.image.height<height){
   tex?.dispose()
   tex=new T.DataTexture(new Float32Array(height*1024),256,height,T.RGBAFormat,T.FloatType)
   u.zoneData.value=tex
  }
  tex.image.data.set(data)
  tex.needsUpdate=true
 }
 return {sync,dispose:()=>tex?.dispose()}
}

export const zoneShader=`
uniform highp sampler2D zoneData;
uniform int zoneSize;
vec4 readZone(int k){return texelFetch(zoneData,ivec2(k%256,k/256),0);}
vec3 zoneColor(int m){
 if((m&1)!=0)return vec3(.044,.533,.159);
 if((m&2)!=0)return vec3(.913,.227,.031);
 if((m&4)!=0)return vec3(.032,.616,.833);
 if((m&16)!=0)return vec3(.066,.364,1.);
 if((m&32)!=0)return vec3(1.,.538,.066);
 return vec3(.72,.78,.78);
}
vec3 zoneInk(vec3 base,vec3 world){
 vec2 p=vec2(-world.x,world.z);
 vec2 dx=dFdx(p),dz=dFdy(p);
 float pad=4.*max(length(dx),length(dz));
 float stripe=fract((gl_FragCoord.x-gl_FragCoord.y)/18.);
 vec3 result=base;
 float best=-1.;
 for(int k=0;k<zoneSize;){
  vec4 box=readZone(k),span=readZone(k+1);
  int first=k+2;
  k=int(span.w);
  if(k<=first||k>zoneSize)break;
  if(world.y<span.x||world.y>span.y||any(lessThan(p,box.xy-pad))||any(greaterThan(p,box.zw+pad)))continue;
  bool inside=false;
  float distancePx=1e8,alongPx=0.;
  for(int j=first;j<k;j++){
   vec4 edge=readZone(j);
   vec2 ab=edge.zw-edge.xy,ap=p-edge.xy;
   if((edge.y>p.y)!=(edge.w>p.y)&&ap.x<ab.x*ap.y/ab.y)inside=!inside;
   vec2 delta=ap-ab*clamp(dot(ap,ab)/max(dot(ab,ab),1e-10),0.,1.);
   vec2 normal=delta/max(length(delta),1e-7);
   float dist=length(delta)/max(.0001,length(vec2(dot(normal,dx),dot(normal,dz))));
   if(dist<distancePx){
    distancePx=dist;
    vec2 tangent=ab/max(length(ab),1e-7);
    alongPx=dot(ap,tangent)/max(.0001,length(vec2(dot(tangent,dx),dot(tangent,dz))));
   }
  }
  bool focused=span.z>0.;
  int mask=int(abs(span.z)),second=mask&(mask-1);
  bool dual=second!=0,quest=mask==32;
  float d=inside?distancePx:-distancePx;
  float width=focused?1.10:.76;
  float rim=1.-smoothstep(width-.55,width+.55,abs(dual?abs(d)-1.42:d));
  // Arc distance along the closest edge avoids solid or missing dashes on diagonals.
  float dash=1.-smoothstep(.62,.74,fract(alongPx/13.));
  if(quest)rim*=dash;
  float score=(focused?4.:0.)+(dual?1.:0.)+rim;
  if((!inside&&rim<.01)||score<=best)continue;
  float alt=smoothstep(.46,.54,stripe)*(1.-smoothstep(.94,1.,stripe));
  vec3 a=zoneColor(mask),b=zoneColor(second);
  vec3 fill=dual?mix(a,b,alt):a;
  vec3 edge=dual&&d<0.?b:a;
  float opacity=focused?(dual?.19:.15):(dual?.085:.06);
  // Preserve a faint wash beyond the map dimmer and legible survey lines.
  opacity*=mix(.36,1.,smoothstep(.01,.08,max(base.r,max(base.g,base.b))));
  vec3 paint=inside?mix(base,fill,opacity):base;
  if(quest){
   // Amber needs a dark keyline on stair treads that are already gold.
   vec3 key=vec3(.16,.058,.006);
   if(inside)paint=mix(base,mix(key,a,alt),.30);
   paint=mix(paint,key,(1.-smoothstep(1.5,2.4,abs(d)))*dash*.9);
  }
  result=mix(paint,edge,(focused?.98:.78)*rim);
  best=score;
 }
 return result;
}`
