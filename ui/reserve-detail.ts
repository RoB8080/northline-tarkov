import {terrainClip} from './terrain-clip.ts'
import {cutGLSL} from './cutaway.ts'
import * as T from 'three'
import {rockGeometry,type Rocks} from './rocks_lowpoly.ts'
import type {XZ} from './support.ts'

type Point=[number,number,number]
type Paths=XZ[][][]
const palette={canopy:'#99714f',civilian:'#a6907c',fuel:'#697176',rail:'#886e54',military:'#80895c',radome:'#d3dbd7'}
export type Props=Rocks & {colors:[string,keyof typeof palette][]}
export interface Underground{
 layers:[string,number,Paths,Paths,Paths,Paths?][]
 slopes:[string,(string|null)[],Point[][]][]
 flights:[string,string[],Point[][]][]
 markers:[string,string,Point][]
 doors:[string,number,Paths][]
}

export function propMesh(spec:Props,bytes:DataView,shared:Record<string,T.IUniform>){
 const g=rockGeometry(spec,bytes)
 const rgb=new Float32Array(3*spec.vertices)
 let first=0
 spec.ranges.forEach(([,n],i)=>{
  const [kind,group]=spec.colors[i]
  const color=new T.Color(palette[group]??'#697176')
  g.userData.parts[i][1]=kind
  for(let j=first;j<first+n;j++)color.toArray(rgb,j*3)
  first+=n
 })
 g.setAttribute('color',new T.BufferAttribute(rgb,3))
 const mat=new T.MeshStandardMaterial({vertexColors:true,flatShading:true,side:T.DoubleSide,roughness:1})
 mat.onBeforeCompile=s=>{
  s.fragmentShader=s.fragmentShader.replace('#include <opaque_fragment>',`
   outgoingLight*=.86+.22*max(0.,dot(normalize(cross(dFdx(vViewPosition),dFdy(vViewPosition))),vec3(.35,.85,.38)));
   #include <opaque_fragment>`)
  Object.assign(s.uniforms,{openings:shared.openings,openingBoxes:shared.openingBoxes,openingCount:shared.openingCount,openingSettings:shared.openingSettings,cut:shared.cut,actor:shared.actor})
  s.vertexShader='varying vec3 propPoint;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\npropPoint=position;')
  s.fragmentShader=cutGLSL+'uniform vec4 cut;uniform vec2 actor;varying vec3 propPoint;\n'+s.fragmentShader.replace('#include <clipping_planes_fragment>','if(cut.x==1.&&cut.y<0.&&distance(actor,propPoint.xz)<cut.w) discard;'+terrainClip('propPoint'))
 }
 const mesh=new T.Mesh(g,mat)
 mesh.name='props_lowpoly'
 return mesh
}

// A single vertex-colour batch for measured underground floors, stair triangles and fixtures.
export function bunkerMesh(data:Underground){
 const pos:number[]=[],rgb:number[]=[],parts:[number,string,string][]=[]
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
 const mesh=new T.Mesh(g,new T.MeshStandardMaterial({side:T.DoubleSide,vertexColors:true,flatShading:true,roughness:1}))
 mesh.name='underground'
 return mesh
}
