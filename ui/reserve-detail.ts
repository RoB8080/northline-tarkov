import {terrainClip} from './terrain-clip.ts'
import {frost,linear} from './snow.ts'
import {cutGLSL} from './cutaway.ts'
import * as T from 'three'
import {rockGeometry,type Rocks} from './rocks_lowpoly.ts'
import {contains} from './model.ts'
import type {Site,Sections} from './sections.ts'
import type {XZ} from './support.ts'

type Point=[number,number,number]
type Paths=XZ[][][]
const palette={canopy:'#99714f',civilian:'#a6907c',fuel:'#697176',rail:'#886e54',military:'#80895c',radome:'#d3dbd7'}
type Attachment={building_id?:string;ordinal?:number;bottom_y?:number;top_y?:number;is_cap?:boolean;section_role?:string}
type Instance=Attachment&{id:string;parts?:(Attachment&{part?:string;index_first:number;triangle_count:number})[]}
export type Props=Rocks & {instances?:Instance[];colors:[string,keyof typeof palette][]}
export interface Underground{
 layers:[string,number,Paths,Paths,Paths,Paths?][]
 slopes:[string,(string|null)[],Point[][]][]
 flights:[string,string[],Point[][]][]
 markers:[string,string,Point][]
 doors:[string,number,Paths][]
 leaves?:[string,string,string,Point[][]][]
}

// Older packs only have quantized object bounds. Accept an elevated cover
// only when its base meets one unambiguous upper deck with broad support.
export function propSection(range:Props['ranges'][number],sites:Site[],owner?:Attachment){
 const [,,,origin,scale]=range
 const [x,y,z]=origin,[w,h,d]=scale.map(v=>v*65535)
 if(owner?.building_id){
  const site=sites.find(s=>s.key===owner.building_id)
  if(!site)return
  const base=owner.bottom_y??(owner.top_y!=null?owner.top_y-h:y)
  const ordinal=owner.ordinal??site.levels.filter(l=>l.floor_y<=base+.4).at(-1)?.ordinal
  if(ordinal!=null){
   const fixed=owner.section_role==='support'||owner.section_role==='perimeter'
   const cap=owner.section_role==='overhead'||(!fixed&&owner.is_cap!==false)
   return [site.id,ordinal+(cap ? .5 : 0)]
  }
  return
 }
 if(Math.min(w,d)<4||h<3)return
 let result:number[]|undefined
 for(const site of sites){
  const [a,b,c,e]=site.bounds
  if(x+w/2<a||x+w/2>c||z+d/2<b||z+d/2>e)continue
  const base=site.levels.find(l=>l.ordinal===1)
  if(!base||y<base.floor_y+2.5)continue
  const deck=site.levels.find(l=>l.ordinal>1&&Math.abs(l.floor_y-y)<.6)
  if(!deck?.footprint)continue
  let count=0
  for(let i=0;i<5;i++)for(let j=0;j<5;j++){
   const p=[x+w*(i+.5)/5,z+d*(j+.5)/5]
   if((deck.footprint as number[][][][]).some(([rim,...holes])=>Array.isArray(rim?.[0])&&contains(p,rim)&&!holes.some(r=>contains(p,r))))count++
  }
  if(count<15)continue
  if(result)return
  result=[site.id,deck.ordinal+.5]
 }
 return result
}

export function propMesh(spec:Props,bytes:DataView,shared:Record<string,T.IUniform>,sites:Site[]=[]){
 const g=rockGeometry(spec,bytes)
 const rgb=new Float32Array(3*spec.vertices),section=new Float32Array(2*spec.vertices)
 const owners=new Map(spec.instances?.map(a=>[a.id,a]))
 let first=0
 spec.ranges.forEach(([,n],i)=>{
  const [kind,group]=spec.colors[i]
  const color=new T.Color(palette[group]??'#697176')
  g.userData.parts[i][1]=kind
  for(let j=first;j<first+n;j++)color.toArray(rgb,j*3)
  const range=spec.ranges[i],pair=propSection(range,sites,owners.get(range[0]))
  if(pair)for(let j=first;j<first+n;j++)section.set(pair,j*2)
  first+=n
 })
 g.setAttribute('color',new T.BufferAttribute(rgb,3))
 g.setAttribute('section',new T.BufferAttribute(section,2))
 // Parts may share vertices across storeys. Expand only the annotated
 // batch, keeping the original triangle order for culling and QA picking.
 let batch=g
 if(sites.length&&spec.instances?.some(o=>o.parts?.length)){
  batch=g.toNonIndexed()
  batch.userData.parts=g.userData.parts
  const tags=batch.getAttribute('section')
  for(const [i,range] of spec.ranges.entries()){
   const owner=owners.get(range[0])
   for(const part of owner?.parts??[]){
    // A part can override the instance with either a role or a cap flag alone.
    const section=propSection(range,sites,{...owner,...part,
     section_role:part.section_role??(part.is_cap==null?owner?.section_role:undefined)})
    if(!section)continue
    const end=part.index_first+3*part.triangle_count
    if(part.index_first<3*g.userData.parts[i][0]||end>3*(g.userData.parts[i][0]+range[2]))throw Error('Invalid prop part span')
    for(let j=part.index_first;j<end;j++)tags.setXY(j,section[0],section[1])
   }
  }
  g.dispose()
 }
 const mat=new T.MeshStandardMaterial({vertexColors:true,flatShading:true,side:T.DoubleSide,roughness:1})
 mat.onBeforeCompile=s=>{
  s.fragmentShader=s.fragmentShader.replace('#include <opaque_fragment>',`
   outgoingLight*=.86+.22*max(0.,dot(normalize(cross(dFdx(vViewPosition),dFdy(vViewPosition))),vec3(.35,.85,.38)));
   #include <opaque_fragment>`)
  Object.assign(s.uniforms,{openings:shared.openings,openingBoxes:shared.openingBoxes,openingCount:shared.openingCount,openingSettings:shared.openingSettings,cut:shared.cut,actor:shared.actor})
  s.uniforms.ceilings=shared.ceilings
  s.vertexShader='attribute vec2 section; varying vec2 owner; varying vec3 propPoint;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\npropPoint=position;owner=section;')
  s.fragmentShader=cutGLSL+`uniform vec4 cut;uniform vec2 actor;uniform highp sampler2D ceilings;
   varying vec2 owner;varying vec3 propPoint;
  `+s.fragmentShader.replace('#include <clipping_planes_fragment>',`
    if(owner.x>0.){
     float lim=cut.x==3.?texelFetch(ceilings,ivec2(int(owner.x+.5),0),0).r:cut.y;
     if(owner.y>lim&&(cut.x==3.||cut.x==0.||(cut.x==2.&&cut.z==owner.x)||
        (cut.x==1.&&distance(actor,propPoint.xz)<cut.w)))discard;
    }
    if(cut.x==1.&&cut.y<0.&&distance(actor,propPoint.xz)<cut.w)discard;
    ${terrainClip('propPoint')}`)
 }
 const mesh=new T.Mesh(batch,mat)
 mesh.name='props_lowpoly'
 return mesh
}

// Underground portals at a measured exterior opening must also be visible
// from above. Use the exact surveyed frame footprint, never the entire B1 slab.
export function entranceMesh(data:Underground,sections?:Sections){
 const entrances=sections?.entrance_boundaries?.filter(e=>e.clearance==='frame_only'&&e.leaves?.length)
 if(!entrances?.length)return
 const surfaces:Underground['layers']=[]
 const leaves:NonNullable<Underground['leaves']>=[]
 for(const frame of entrances){
  const pair=data.leaves?.filter(([layer,,id])=>layer===frame.layer&&frame.leaves!.includes(id))
  if(!pair||pair.length!==frame.leaves!.length)continue
  surfaces.push([frame.layer,frame.floor_y,frame.polygon,[],[]])
  leaves.push(...pair)
 }
 if(!leaves.length)return
 const mesh=bunkerMesh({layers:surfaces,leaves,slopes:[],flights:[],markers:[],doors:[]})
 mesh.name='entrance'
 return mesh
}

// A single vertex-colour batch for measured underground floors, stair triangles and fixtures.
export function bunkerMesh(data:Underground){
 const pos:number[]=[],rgb:number[]=[],parts:[number,string,string][]=[]
 const leaves=new Map<string,{state:string;source:string}>()
 const color=new T.Color()
 function begin(kind:string,id:string,tint:string){
  parts.push([pos.length/9,kind,id]);color.set(tint)
 }
 function put([x,y,z]:Point){
  pos.push(-x,y,z);rgb.push(color.r,color.g,color.b)
 }
 function slab(paths:Paths,y:number,h:number){
  for(const polygon of paths){
   const loops=polygon.map(line=>line.map(([x,z])=>new T.Vector2(x,z)))
   if(!loops[0]?.length)continue
   const tris=T.ShapeUtils.triangulateShape(loops[0],loops.slice(1)),flat=loops.flat()
   for(const tri of tris)for(const k of tri)put([flat[k].x,y+h,flat[k].y])
   if(!h)continue
   for(const loop of loops)for(let j=0;j<loop.length;j++){
    const a=loop[j],b=loop[(j+1)%loop.length]
    put([a.x,y,a.y]);put([b.x,y,b.y]);put([a.x,y+h,a.y])
    put([a.x,y+h,a.y]);put([b.x,y,b.y]);put([b.x,y+h,b.y])
   }
  }
 }
 for(const [id,y,floor,wall,sill,mid]of data.layers){
  begin('floor',id,id.startsWith('d2')?'#88765f':'#776e60');slab(floor,y,0)
  begin('walls',id,'#ded5bd');slab(wall,y,1.12)
  begin('half_wall',id,'#ded5bd');slab(sill,y,.68)
  if(mid?.length){begin('mid_wall',id,'#ded5bd');slab(mid,y,1.4)}
 }
 for(const [id,,tris]of data.slopes){
  begin('incline',id,'#756e62')
  for(const tri of tris)for(const p of tri)put(p)
 }
 for(const [id,,tris]of data.flights){
  begin('flight',id,'#807769')
  for(const tri of tris)for(const p of tri)put(p)
 }
 for(const [id,y,paths]of data.doors){
  begin('door',id,'#b58650');slab(paths,y,.83)
 }
 for(const [layer,state,source,tris]of data.leaves??[]){
  leaves.set(layer+'/'+source,{state,source})
  begin('portal_leaf',layer+'/'+source,state==='locked'?'#956647':'#ac926b')
  for(const tri of tris)for(const p of tri)put(p)
 }
 for(const [id,kind,[x,y,z]]of data.markers){
  begin(kind,id,kind==='d2_exit'?'#a6ee94':kind==='switch'?'#ffb23d':'#dd8754')
  const radius=kind==='valve'?.35:.65
  const ring:XZ[]=Array.from({length:12},(_,j)=>[x+radius*Math.cos(j*Math.PI/6),z+radius*Math.sin(j*Math.PI/6)])
  slab([[ring]],y-.45,.82)
 }
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.Float32BufferAttribute(pos,3))
 g.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
 g.userData.parts=parts
 g.userData.leaves=leaves
 const mesh=new T.Mesh(g,new T.MeshStandardMaterial({side:T.DoubleSide,vertexColors:true,flatShading:true,roughness:1}))
 mesh.material.onBeforeCompile=s=>{
  s.uniforms.winter=mesh.userData.winter??{value:false}
  s.vertexShader='uniform bool winter;\n'+s.vertexShader.replace('#include <color_vertex>',`
   #include <color_vertex>
   if(winter){
    if(distance(color,${linear('#ded5bd')})<.001)vColor=${frost.lowCap};
    else if(distance(color,${linear('#776e60')})<.001||distance(color,${linear('#88765f')})<.001)vColor=${frost.below};
   }`)
 }
 mesh.name='underground'
 return mesh
}
