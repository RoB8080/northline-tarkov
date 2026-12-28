import * as T from 'three'
import {has} from './focus.mjs'

// Bind evidence to the producer's ordinal before any basement display renumbering.
// A missing navigation island, key lock or unverified entrance is not a seal.
function regions(zones,level,support,state='sealed'){
 const rooms=[]
 for(const zone of zones??[]){
  if(zone.ordinal!==level.ord||(!support&&zone.state!==state))continue
  const min=support?level.y:zone.min_y
  const max=support?Math.min(zone.top_y+.035,level.cut):zone.max_y
  if(!Number.isFinite(min)||!Number.isFinite(max)||max<=min)continue
  for(const poly of zone.footprint??[]){
   if(!poly.length||poly.some(r=>r.length<3||r.some(([x,z])=>!Number.isFinite(x)||!Number.isFinite(z))))continue
   const box=[Infinity,Infinity,-Infinity,-Infinity]
   for(const [x,z] of poly[0]){
    box[0]=Math.min(x,box[0]);box[1]=Math.min(z,box[1])
    box[2]=Math.max(x,box[2]);box[3]=Math.max(z,box[3])
   }
   rooms.push({min,max,deckMax:support?zone.top_y+.035:max,support,shade:state==='unverified',box,footprint:[poly]})
  }
 }
 return rooms
}

export function closedRooms(b,l){return regions(b.access_zones,l,false)}
export function platforms(b,l){return regions(b.support_zones,l,true)}

export function closedAt(rooms,x,z,y){
 return rooms.some(r=>(y==null||y>=r.min&&y<=r.max)&&has(r,x,z))
}

// One static RGBA32F table per scene. A selected storey's fourth component
// points to its own polygons only. 0 = not cut, 1 = regular cut, 2+ = offset.
export function accessIndex(buildings){
 const values=[]
 const offsets=new Map(),bounds=new Map()
 for(const b of buildings)for(const l of b.levels){
  const rooms=closedRooms(b,l).concat(platforms(b,l),regions(b.access_zones,l,false,'unverified'))
  if(!rooms.length)continue
  offsets.set(l,values.length/4+2)
  bounds.set(offsets.get(l),rooms)
  values.push(rooms.length,0,0,0)
  for(const room of rooms){
   const polygon=room.footprint[0]
   values.push(...room.box,room.min,room.deckMax,polygon.reduce((n,r)=>n+r.length,0),room.support?2:room.shade?3:1)
   for(const ring of polygon){
    let a=ring.at(-1)
    for(const p of ring){
     values.push(a[0],a[1],p[0],p[1])
     a=p
    }
   }
  }
 }
 if(!values.length)return {offsets,texture:null}
 const height=Math.ceil(values.length/4096)
 if(height>4096)throw Error('Access geometry exceeds texture capacity')
 const data=new Float32Array(height*4096)
 data.set(values)
 const texture=new T.DataTexture(data,1024,height,T.RGBAFormat,T.FloatType)
 texture.userData.bounds=bounds
 texture.needsUpdate=true
 return {offsets,texture}
}

export const accessShader=`
uniform sampler2D accessTable;
vec4 accessRecord(int i){
 return texelFetch(accessTable,ivec2(i%1024,i/1024),0);
}
// Zero: ordinary geometry. One: confirmed enclosure. Two: raised support. Three: shade only.
int sectionZone(float entry,vec3 world,bool supportOnly){
 if(entry<2.)return 0;
 vec2 p=vec2(-world.x,world.z);
 int row=int(entry)-2;
 int count=int(accessRecord(row).x);
 row++;
 for(int j=0;j<count;j++){
  vec4 box=accessRecord(row);
  vec4 band=accessRecord(row+1);
  row+=2;
  int end=row+int(band.z);
  if((!supportOnly||band.w==2.)&&world.y>=band.x&&world.y<=band.y&&all(greaterThanEqual(p,box.xy))&&all(lessThanEqual(p,box.zw))){
   bool inside=false;
   for(int k=row;k<end;k++){
    vec4 edge=accessRecord(k);
    if((edge.y>p.y)!=(edge.w>p.y)&&p.x<edge.x+(p.y-edge.y)*(edge.z-edge.x)/(edge.w-edge.y))inside=!inside;
   }
   if(inside)return int(band.w);
  }
  row=end;
 }
 return 0;
}
int sectionZone(float entry,vec3 world){return sectionZone(entry,world,false);}
`
