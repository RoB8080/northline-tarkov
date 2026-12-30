import * as T from 'three'
import {has} from './focus.mjs'

export function zoneBand(bottom,top,level){
 const lo=level?Math.max(bottom,level.y-.35):bottom
 const hi=level?Math.min(top,level.detail??level.cut):top
 return hi>lo?[lo,hi]:null
}

// Keep an index in the same texture, after the contour stream. One lookup
// per fragment selects a small cell, even on maps with many stacked prisms.
const cells=32
function appendGrid(data,rows,grid){
 const pad=12
 const x=Math.min(...rows.map(r=>r.x))-pad,z=Math.min(...rows.map(r=>r.z))-pad
 const sx=cells/(Math.max(...rows.map(r=>r.X))+pad-x)
 const sz=cells/(Math.max(...rows.map(r=>r.Z))+pad-z)
 grid.set(x,z,sx,sz)
 const lists=Array.from({length:cells*cells},()=>[])
 for(const row of rows){
  const a=Math.max(0,Math.floor((row.x-x-pad)*sx)),b=Math.min(cells-1,Math.floor((row.X-x+pad)*sx))
  const c=Math.max(0,Math.floor((row.z-z-pad)*sz)),d=Math.min(cells-1,Math.floor((row.Z-z+pad)*sz))
  for(let j=c;j<=d;j++)for(let i=a;i<=b;i++)lists[j*cells+i].push(row)
 }
 const base=data.length
 data.push(...new Array(lists.length*4).fill(0))
 lists.forEach((list,i)=>{
  data[base+4*i]=data.length/4
  for(const {offset,band} of list.sort((a,b)=>a.band[0]-b.band[0]))
   data.push(offset/4,...band,0)
  data[base+4*i+1]=data.length/4
 })
}

// One RGBA32F stream for all contours. Edges use source XZ in metres.
// The existing floor shader reads this only on visible horizontal fragments.
export function zoneLayer(u){
 let prev,signature,tex
 function sync(pieces,key,levels){
  if(prev===pieces&&signature===key)return
  prev=pieces;signature=key
  const data=[],rows=[]
  for(const {polygon,mask,bottom,top,focus,focusMask} of pieces){
   let x=Infinity,z=Infinity,X=-Infinity,Z=-Infinity
   for(const [a,b] of polygon[0]){
    x=Math.min(x,a);X=Math.max(X,a);z=Math.min(z,b);Z=Math.max(Z,b)
   }
   const cx=(x+X)/2,cz=(z+Z)/2
   // A large exterior danger volume may cover several unrelated buildings.
   // Its floors are clipped per visible fragment, never by one remote centroid.
   const local=(mask&63)===0?[]:levels.filter(({b,l})=>has(l.shape??b,cx,cz)||has(b,cx,cz))
   const bands=local.length?local.map(({l})=>zoneBand(bottom,top,l)):[[bottom,top]]
   for(const band of bands){
    if(!band)continue
    const offset=data.length
    const code=focusMask&&focusMask!==mask?mask+(focusMask<<8):mask
    rows.push({x,z,X,Z,band,offset})
    data.push(x,z,X,Z,...band,focus?code:-mask,0)
    for(const ring of polygon)for(let j=1;j<ring.length;j++)data.push(...ring[j-1],...ring[j])
    data[offset+7]=data.length/4
   }
  }
  u.zoneSize.value=data.length/4
  if(!data.length)return
  appendGrid(data,rows,u.zoneGrid.value)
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
uniform vec4 zoneGrid;
vec4 readZone(int k){return texelFetch(zoneData,ivec2(k%256,k/256),0);}
vec3 zoneColor(int m){
 if((m&1)!=0)return vec3(.044,.533,.159);
 if((m&2)!=0)return vec3(.913,.227,.031);
 if((m&4)!=0)return vec3(.032,.616,.833);
 if((m&16)!=0)return vec3(.066,.364,1.);
 if((m&32)!=0)return vec3(1.,.538,.066);
 if((m&64)!=0)return vec3(.93,.05,.054);
 if((m&128)!=0)return vec3(.86,.245,.067);
 return vec3(.72,.78,.78);
}
vec3 zoneInk(vec3 base,vec3 world,bool outside,bool supported,bool floorContact){
 vec2 p=vec2(-world.x,world.z);
 vec2 dx=dFdx(p),dz=dFdy(p);
 float pad=4.*max(length(dx),length(dz));
 float stripe=fract((gl_FragCoord.x-gl_FragCoord.y)/18.);
 vec3 result=base;
 float best=-1.;
 ivec2 cell=ivec2(floor((p-zoneGrid.xy)*zoneGrid.zw));
 if(any(lessThan(cell,ivec2(0)))||any(greaterThanEqual(cell,ivec2(${cells}))))return base;
 vec2 spanIndex=readZone(zoneSize+cell.y*${cells}+cell.x).xy;
 for(int r=int(spanIndex.x);r<int(spanIndex.y);r++){
  vec3 row=readZone(r).xyz;
  bool lifted=world.y<row.y;
  if(lifted&&(!floorContact||row.y-world.y>.12))break;
  if(world.y>row.z)continue;
  int first=int(row.x)+2;
  vec4 box=readZone(first-2);
  if(any(lessThan(p,box.xy-pad))||any(greaterThan(p,box.zw+pad)))continue;
  vec4 span=readZone(first-1);
  int k=int(span.w);
  int code=int(abs(span.z)),mask=code&255;
  // Keep the surveyed limit on ambient danger, but never erase a verified
  // shared trigger where an exit or objective straddles that limit.
  if(outside?(mask&63)==0:!supported)mask&=63;
  if(lifted)mask&=63;
  if(mask==0||k<=first||k>zoneSize)continue;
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
  int primary=focused&&code>255?(code>>8)&mask:mask;
  if(primary==0)primary=mask;
  int second=mask&(mask-1);
  bool dual=second!=0,quest=mask==32;
  float d=inside?distancePx:-distancePx;
  float width=focused?1.10:.76;
  float rim=1.-smoothstep(width-.55,width+.55,abs(dual?abs(d)-1.42:d));
  // Arc distance along the closest edge avoids solid or missing dashes on diagonals.
  float dash=1.-smoothstep(.62,.74,fract(alongPx/13.));
  if(quest)rim*=dash;
  float score=(lifted?0.:8.)+(focused?4.:0.)+(dual?1.:0.)+rim;
  if((!inside&&rim<.01)||score<=best)continue;
  float alt=smoothstep(.46,.54,stripe)*(1.-smoothstep(.94,1.,stripe));
  // Focused ink leads. Keep the danger cue in overlaps, including three-way
  // intersections. A single fragment is composed once, never alpha-stacked.
  int firstBit=primary&(-primary);
  int rest=mask^firstBit;
  int other=(rest&192)!=0?rest&192:rest;
  vec3 a=zoneColor(firstBit),b=zoneColor(other);
  bool hazard=(mask&192)!=0;
  if(dual&&focused&&code>255)b=mix(base,b,.67);
  vec3 fill=dual?mix(a,b,alt):a;
  vec3 edge=dual&&d<0.?b:a;
  float opacity=focused?(dual?.24:.15):(dual?.11:(hazard?.105:.06));
  // Preserve a faint wash beyond the map dimmer and legible survey lines.
  opacity*=mix(focused&&dual?.72:.36,1.,smoothstep(.01,.08,max(base.r,max(base.g,base.b))));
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
