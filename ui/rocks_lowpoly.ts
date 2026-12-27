import {terrainClip} from './terrain-clip.ts'
import {cutGLSL} from './cutaway.ts'
import * as T from 'three'

export type Rocks={indexBytes?:2|4;vertices:number;indices:number;ranges:[string,number,number,number[],number[]][]}
type Bounds={cols:number;rows:number;minX:number;minZ:number;step_m:number}

export function rockGeometry(m:Rocks, bytes:DataView){
 const {vertices,indices,ranges}=m
 const width=m.indexBytes??2
 if((width!==2&&width!==4)||vertices>(width===2?65536:1000000)||bytes.byteLength!==6*vertices+width*indices)throw Error('Invalid rock payload')
 const points=new Float32Array(vertices*3),faces=width===4?new Uint32Array(indices):new Uint16Array(indices)
 const parts:[number,string,string][]=[]
 let v=0,i=0
 for(const [id,n,count,origin,step] of ranges){
  const end=v+n
  if(!Number.isInteger(n)||!Number.isInteger(count)||n<=0||count<=0||end>vertices||i+3*count>indices)throw Error('Invalid rock span')
  parts.push([i/3,'rock',id])
  for(let j=v*3;j<end*3;j++){
   const axis=j%3
   points[j]=(origin[axis]+step[axis]*bytes.getUint16(2*j,true))*(axis===0?-1:1)
   if(!Number.isFinite(points[j]))throw Error('Invalid rock position')
  }
  // The scene reflects Unity X. Reverse winding once, keeping global vertex indices.
  for(let face=0;face<count;face++){
   for(const k of [0,2,1]){
    const at=vertices*6+(i+k)*width,index=width===4?bytes.getUint32(at,true):bytes.getUint16(at,true)
    if(index<v||index>=end)throw Error('Invalid rock index')
    faces[i+(k===0?0:3-k)]=index
   }
   i+=3
  }
  v=end
 }
 if(v!==vertices||i!==indices)throw Error('Incomplete rock spans')
 const geometry=new T.BufferGeometry()
 geometry.setAttribute('position',new T.BufferAttribute(points,3))
 geometry.setIndex(new T.BufferAttribute(faces,1))
 geometry.userData.parts=parts
 geometry.computeBoundingSphere()
 return geometry
}

export function rockMesh(geometry:T.BufferGeometry,b:Bounds,mask:Uint8Array,shared:Record<string,T.IUniform>,heights:Float32Array){
 // Suppress buried tails exposed by the cropped outer edge. Interior holes remain untouched.
 const field=new Float32Array(mask.length)
 for(let i=0;i<field.length;i++){
  const border=!mask[i-1]||!mask[i+1]||!mask[i-b.cols]||!mask[i+b.cols]
  field[i]=!mask[i]?1e6:border&&Number.isFinite(heights[i])?heights[i]-2:-1e6
 }
 const limits=new T.DataTexture(field,b.cols,b.rows,T.RedFormat,T.FloatType)
 limits.magFilter=limits.minFilter=T.NearestFilter
 limits.needsUpdate=true
 const material=new T.MeshStandardMaterial({color:0x53534f,flatShading:true,roughness:1})
 material.onBeforeCompile=s=>{
  Object.assign(s.uniforms,{openings:shared.openings,openingBoxes:shared.openingBoxes,openingCount:shared.openingCount,openingSettings:shared.openingSettings,cut:shared.cut,actor:shared.actor,limits:{value:limits},
   boundsXZ:{value:new T.Vector4(b.minX,b.minZ,b.step_m*b.cols,b.step_m*b.rows)}})
  s.vertexShader='varying vec2 rockXZ;varying float rockY;\n'+s.vertexShader.replace('#include <begin_vertex>',
   '#include <begin_vertex>\nrockXZ=position.xz;rockY=position.y;')
  s.fragmentShader=cutGLSL+'varying vec2 rockXZ;varying float rockY;uniform vec4 cut,boundsXZ;uniform vec2 actor;uniform sampler2D limits;\n'+
   s.fragmentShader.replace('#include <clipping_planes_fragment>',`
    if(cut.x==1.&&cut.y<0.&&distance(rockXZ,actor)<cut.w) discard;
    ${terrainClip("vec3(rockXZ.x,rockY,rockXZ.y)",true)}
    vec2 coord=(vec2(-rockXZ.x,rockXZ.y)-boundsXZ.xy)/boundsXZ.zw+.5/vec2(textureSize(limits,0));
    if(any(lessThan(coord,vec2(0.)))||any(greaterThan(coord,vec2(1.)))||rockY<texture2D(limits,coord).r)discard;`)
 }
 material.addEventListener('dispose',()=>limits.dispose())
 const mesh=new T.Mesh(geometry,material)
 mesh.name='rocks_lowpoly'
 mesh.userData.visibleAt=({x,y,z}:T.Vector3)=>{
  const col=Math.floor((-x-b.minX)/b.step_m+.5),row=Math.floor((z-b.minZ)/b.step_m+.5)
  return col>=0&&row>=0&&col<b.cols&&row<b.rows&&y>=field[row*b.cols+col]
 }
 return mesh
}
