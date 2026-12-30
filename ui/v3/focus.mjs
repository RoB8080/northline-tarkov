import {supportField,verticalField} from './local-support.mjs'
import catalog from '../place-names.json' with {type:'json'}
export function home(bounds,aspect,fov){
 const {minX,maxX,minZ,maxZ}=bounds
 const width=maxX-minX,depth=maxZ-minZ
 const pitch=1.4
 const d=depth*.5*Math.cos(pitch)+.52*Math.max(width/aspect,depth*Math.sin(pitch))/Math.tan(fov*Math.PI/360)
 return {x:(minX+maxX)/2,z:(minZ+maxZ)/2,d,yaw:Math.PI,pitch}
}
const names={dorm3:'三层宿舍',dorm2:'二层宿舍',fort:'新烂尾',gas:'新加油站',red:'大红仓库',labx:'实验楼',power:'锅炉房',chem:'化工厂',treat:'处理厂',treatN:'处理厂北楼',frame:'老烂尾',pump:'泵站',oldgas:'老加油站',zb1011:'ZB-1011',zb1012:'ZB-1012',bp:'黑兵楼',wp:'白兵楼',bn:'黑马楼',wn:'白马楼',king:'国王楼',dome:'雷达穹顶',bb:'黑主教',wb:'白主教','underground/b1':'地下指挥部','underground/aa':'防空掩体','underground/d2':'D2 通道','underground/south':'南侧地堡'}
// The pack keeps old bookmark slots even when all geometry has moved to
// one owner. Resolve the site before looking up an ordinal on its levels.
export function buildingIndex(rows,scene){
 const labels=catalog.maps[catalog.scene_to_map_id[scene]]?.by_id
 const primary=[],byId=new Map()
 for(const b of rows){
  if(!b.building_id||(b.canonical_id??b.building_id)!==b.building_id||!b.floor_y?.length)continue
  const title=labels?.[b.building_id]
  const item=prepare(b)
  if(title){item.name=title.zh;item.en=title.en}
  if(byId.has(item.id))throw Error('重复主楼 '+item.id)
  primary.push(item);byId.set(item.id,item)
 }
 for(const b of rows){
  const id=b.building_id,owner=b.canonical_id??id
  if(!id||id===owner)continue
  const site=byId.get(owner)
  if(byId.has(id)||!site||site.id!==owner)throw Error('无效楼栋归属 '+id)
  byId.set(id,site)
  site.aliases??=[]
  site.aliases.push(id)
 }
 return {primary,byId}
}
function limits(footprint){
 const box=[Infinity,Infinity,-Infinity,-Infinity]
 for(const polygon of footprint)for(const [x,z] of polygon[0]){
  box[0]=Math.min(x,box[0]);box[2]=Math.max(x,box[2])
  box[1]=Math.min(z,box[1]);box[3]=Math.max(z,box[3])
 }
 return box
}
// A surveyed footprint can describe any storey. Neither its presence nor
// a negative world elevation implies that terrain should be cut.
export function isUnderground(b,level){
 return !!level&&(b.below||level.ord<0)
}
export function prepare(b){
 const box=limits(b.footprint)
 if(!box.every(Number.isFinite)||!b.building_id||!b.floor_y.length||[b.ordinals,b.labels,b.floor_cut_y].some(a=>a.length!==b.floor_y.length))throw Error('楼层表无效 '+b.key)
 const [x,z,X,Z]=box
 // Historical standalone tunnels used ascending positive survey numbers.
 // A mixed ordinal list is already canonical, even for a facility asset.
 const below=b.ordinals.every(n=>n<0)||!!b.kind?.startsWith('underground')&&b.ordinals.every(n=>n>0)
 const levels=b.floor_y.map((y,i)=>({y,...cutHeights(y,b.floor_y[i+1],b.floor_cut_y[i],b.ceiling_y?.[i],below,b.low_cut_y?.[i]),label:below?'B'+(b.floor_y.length-i):b.labels[i],source:b.labels[i],ord:b.ordinals[i]}))
 for(const [i,l] of levels.entries()){
  if(b.stair_spans?.length||b.vertical_voids?.length)l.vertical=verticalField(b,i)
  if(b.local_cuts?.length)l.support=supportField(b.local_cuts.filter(p=>p.ordinal===l.ord))
  const footprint=b.level_footprints?.[i]
  if(!footprint?.length)continue
  const shape={footprint,box:limits(footprint),key:b.key}
  shape.focus=interiorPoint(shape)
  l.shape=shape
  if(l.ord<0&&footprint.length>1)l.components=footprint.map((poly,index)=>({
   index,footprint:[poly],box:limits([poly])
  }))
 }
 return {...b,below,id:b.building_id,box,levels,x:(x+X)/2,z:(z+Z)/2,size:Math.max(X-x,Z-z),
  name:names[b.key]??b.name??(below?'地下设施':'室内区域')}
}
function ring(x,z,points){
 let hit=false
 for(let j=points.length-1,i=0;i<points.length;j=i++){
  const [a,b]=points[i],[c,d]=points[j]
  if((b>z)!==(d>z)&&x<(c-a)*(z-b)/(d-b)+a)hit=!hit
 }
 return hit
}
export function has(b,x,z){
 const [a,c,d,e]=b.box
 return x>=a&&x<=d&&z>=c&&z<=e&&b.footprint.some(([rim,...holes])=>ring(x,z,rim)&&!holes.some(r=>ring(x,z,r)))
}
// An opening never spans separate rooms. Keep the last connected outline
// when crossing an inner ring or panning over the surrounding ground.
export function openingAt(level,x,z,previous){
 if(!level.components)return level.shape
 if(previous&&has(previous,x,z))return previous
 let closest,distance=Infinity
 for(const part of level.components){
  if(has(part,x,z))return part
  const edge=part.footprint[0][0]
  const [a,b,c,d]=part.box
  // Across a narrow gap prefer the room over a tiny detached landing.
  // A point inside either shape always wins, including on a later pan.
  const bias=Math.min(1,Math.min(c-a,d-b)/10)
  for(let i=0,j=edge.length-1;i<edge.length;j=i++){
   const [a,b]=edge[j],u=edge[i][0]-a,v=edge[i][1]-b
   const t=Math.max(0,Math.min(1,((x-a)*u+(z-b)*v)/(u*u+v*v||1)))
   const score=Math.hypot(x-a-t*u,z-b-t*v)-bias
   if(score<distance){distance=score;closest=part}
  }
 }
 return previous&&ring(x,z,previous.footprint[0][0])?previous:closest
}
export function focus(buildings,eye,aim){
 let nearest=Infinity,found
 const dy=eye.y-aim.y
 if(dy<=0)return
 for(const b of buildings){
  if(b.below||b.levels.at(-1).ord<0)continue
  for(let j=b.levels.length-1;j>=0;j--){
   const l=b.levels[j]
   if(l.ord<0)continue
   for(const y of [l.cut,l.y]){
    const t=(eye.y-y)/dy
    if(t<=0||t>1.03||t>=nearest)continue
    if(has(l.shape??b,eye.x+t*(aim.x-eye.x),eye.z+t*(aim.z-eye.z))){nearest=t;found=b}
   }
  }
 }
 return found
}
// Select an interior point, even for a concave outline or an atrium.
// A scan between adjacent vertex rows cannot pass through a vertex.
// Pair all ring intersections by parity to exclude holes.
function chamber(poly){
 const [rim,...holes]=poly
 let s=0,x=0,z=0
 for(let j=rim.length-1,i=0;i<rim.length;j=i++){
  const [a,c]=rim[j],[d,e]=rim[i],w=a*e-c*d
  s+=w;x+=(a+d)*w;z+=(c+e)*w
 }
 if(Math.abs(s)<1e-8)return
 x/=3*s;z/=3*s
 let area=Math.abs(s)/2
 for(const r of holes){
  let t=0
  for(let j=r.length-1,i=0;i<r.length;j=i++)t+=r[j][0]*r[i][1]-r[i][0]*r[j][1]
  area-=Math.abs(t)/2
 }
 if(ring(x,z,rim)&&!holes.some(r=>ring(x,z,r)))return {x,z,area}
 const rows=[...new Set(poly.flat().map(v=>v[1]))].sort((a,b)=>a-b)
 let best=0,p
 for(let k=1;k<rows.length;k++){
  const mid=(rows[k]+rows[k-1])/2,xx=[]
  for(const r of poly)for(let j=r.length-1,i=0;i<r.length;j=i++){
   const [a,c]=r[j],[d,e]=r[i]
   if((c>mid)!==(e>mid))xx.push(a+(d-a)*(mid-c)/(e-c))
  }
  xx.sort((a,b)=>a-b)
  for(let i=1;i<xx.length;i+=2){
   const span=xx[i]-xx[i-1],score=Math.min(rows[k]-rows[k-1],span)*span
   if(score>best){best=score;p={x:(xx[i]+xx[i-1])/2,z:mid,area}}
  }
 }
 return p
}
function interiorPoint(b){
 let best
 for(const poly of b.footprint){
  const p=chamber(poly)
  if(p&&(!best||p.area>best.area))best=p
 }
 if(!best)throw Error('无可用楼层轮廓 '+b.key)
 return {x:best.x,z:best.z}
}
export function landing(b,level){
 return level?.shape?.focus??(b.below?interiorPoint(b):b)
}
export function levelTarget(b,l,target,range){
 if(!isUnderground(b,l))return target
 if(!l.shape)return chamberTarget(b,target,range)
 if(has(l.shape,target[0],target[2]))return target
 const [x,y,z]=target
 // Prefer the nearest disjoint chamber when a building-wide aim misses
 // the selected storey. Keep the requested Y for the camera.
 let chosen=l.shape.focus,nearest=Infinity
 for(const poly of l.shape.footprint){
  const p=chamber(poly)
  if(!p)continue
  const distance=Math.hypot(p.x-x,p.z-z)
  if(distance<nearest){nearest=distance;chosen=p}
 }
 return [chosen.x,y,chosen.z]
}
// Underground ordinals are often survey bands. Pick the band supported by nearby objects.
export function entry(b,rows){
 if(!b.below)return Math.max(0,b.levels.findIndex(l=>l.ord===1))
 const p=landing(b),votes=b.levels.map(()=>0)
 for(const i of rows){
  if(i.building_id!==b.id)continue
  const a=i.aabb_min,c=i.aabb_max
  if(Math.hypot((a[0]+c[0])*.5-p.x,(a[2]+c[2])*.5-p.z)>22)continue
  const idx=b.levels.reduce((best,l,j)=>Math.abs(i.minY-l.y)<Math.abs(i.minY-b.levels[best].y)?j:best,0)
  if(Math.abs(i.minY-b.levels[idx].y)<1)votes[idx]++
 }
 return votes.indexOf(Math.max(...votes))
}
// Same camera convention as v2: navigation is in Unity, rendering in Three.
export const northBearing=yaw=>Math.PI-yaw
export const reflectX=p=>({x:-p.x,y:p.y,z:p.z})
export function shift(yaw,right,forward){
 const c=Math.cos(yaw),s=Math.sin(yaw)
 return {x:c*right+s*forward,z:-s*right+c*forward}
}
export function cameraOffset(yaw,pitch,d){
 const k=d*Math.cos(pitch)
 return [k*Math.sin(yaw),d*Math.sin(pitch),-k*Math.cos(yaw)]
}

// floor_cut_y is the old viewing plane, usually +1.8 m, not a ceiling.
// Leave room for the next slab if the underside has not been surveyed.
export function cutHeights(y,next,legacy,underside,underground=false,lowCutY){
 const ceiling=Number.isFinite(underside)&&underside>y?underside:Infinity
 const slab=!underground&&next>y?next-Math.min(.20,(next-y)*.12):Infinity
 const cut=Math.min(y+3.6,ceiling,slab)
 // A survey band can include a raised walking surface. The supplied cut is
 // absolute and does not move the camera datum or change object ownership.
 const low=Number.isFinite(lowCutY)?lowCutY:y+.68
 return {cut,low:Math.min(low,cut),detail:Math.min(cut,legacy)}
}

// A fourth-angle mean is invariant under reversal and quarter turns.
// Project the long, parallel wall skins onto the four outward normals.
// Exclude isolated projections (posts, furniture, exterior stairs).
export function facadePlanes(lines){
 let sumX=0,sumZ=0
 for(const {d,u,v} of lines){
  if(d<.35)continue
  const a=4*Math.atan2(v,u)
  sumX+=d*Math.cos(a);sumZ+=d*Math.sin(a)
 }
 const angle=Math.atan2(sumZ,sumX)/4
 return Array.from({length:4},(_,k)=>{
  const a=angle+k*Math.PI/2,x=Math.cos(a),z=Math.sin(a)
  const parallel=[]
  for(const l of lines){
   if(l.d<.08||Math.abs(l.u*x+l.v*z)>.055)continue
   parallel.push({s:((l.x+l.X)*x+(l.z+l.Z)*z)*.5,d:l.d})
  }
  parallel.sort((a,b)=>b.s-a.s)
  const bands=[]
  for(const p of parallel){
   let g=bands.at(-1)
   if(!g||g.s-p.s>.48){g={s:p.s,length:0};bands.push(g)}
   g.length+=p.d
  }
  const limit=Math.max(1.1,...bands.map(g=>g.length*.17))
  const edge=bands.find(g=>g.length>=limit)??bands[0]
  return {x,z,edge:edge?.s??0,valid:!!edge}
 })
}
export function rearFace(planes,dx,dz,prev){
 const score=p=>p.x*dx+p.z*dz
 const candidate=planes.reduce((a,b)=>score(b)>score(a)?b:a)
 return prev&&score(candidate)-score(prev)<.105*Math.hypot(dx,dz)?prev:candidate
}
// Lower the old face before raising its neighbour. The low plateau never moves.
export function turnRear(state,wanted,dt){
 if(!state.face){state.face=wanted;state.gain=1}
 if(state.face!==wanted){
  state.gain=Math.max(0,state.gain-dt/.095)
  if(state.gain===0)state.face=wanted
 }else state.gain=Math.min(1,state.gain+dt/.115)
 return state.gain<1
}

// Unowned high roof panels and their thin overlays may exceed the source
// pack's vertical ownership search. Never steal an assigned or ambiguous part.
export function bindOverhead(meta,sites){
 const buildings=sites.filter(b=>!b.below)
 const instances=meta.instances.map(i=>{
  if(i.building_id||!['roof','floor','structure'].includes(i.category))return i
  const a=i.aabb_min,c=i.aabb_max
  const x=(a[0]+c[0])*.5,z=(a[2]+c[2])*.5
  const owners=buildings.filter(b=>{
   const h=i.minY-b.levels.at(-1).y
   return h>2&&h<24&&c[0]-a[0]<=b.size*1.2&&c[2]-a[2]<=b.size*1.2&&has(b,x,z)
  })
  return owners.length===1?{...i,building_id:owners[0].id}:i
 })
 return {...meta,instances}
}

// A disjoint site's bounding-box centre may be hundreds of metres from
// every chamber. Never redirect an on-site aim or an ordinary free camera.
export function chamberTarget(site,target,range){
 if(!site?.below||site.footprint.length<2||has(site,target[0],target[2]))return target
 let best=Infinity,p
 const [x,y,z]=target
 for(const polygon of site.footprint){
  let nearest=Infinity
  for(const ring of polygon)for(let i=0,j=ring.length-1;i<ring.length;j=i++){
   const [a,c]=ring[j],u=ring[i][0]-a,v=ring[i][1]-c
   const t=Math.max(0,Math.min(1,((x-a)*u+(z-c)*v)/(u*u+v*v||1)))
   const d=Math.hypot(x-a-t*u,z-c-t*v)
   if(d<=Math.max(10,range))return target
   nearest=Math.min(nearest,d)
  }
  if(nearest>=best)continue
  const part={...site,footprint:[polygon]},center=landing(part)
  if(has(part,center.x,center.z)){best=nearest;p=center}
 }
 return p?[p.x,y,p.z]:target
}
