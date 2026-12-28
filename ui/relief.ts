import {frost,linear} from './snow.ts'
import {panHeight} from './camera-plane.ts'
import {terrainClip} from './terrain-clip.ts'
import {cutGLSL,approachDepth,retainingDepth} from './cutaway.ts'
import {foundationSeams,thresholds} from './foundation.ts'
import {supports,obstacles,type Layers} from './support.ts'
import {vectorIndex,vectorGLSL} from './ground-vector.ts'
import * as T from 'three'

import {rockGeometry,rockMesh,type Rocks} from './rocks_lowpoly.ts'

import {propMesh,type Props,type Underground} from './reserve-detail.ts'
interface Meta extends Layers{
 openings?:{vertices:[number,number,number][];indices:number[];offsets:[number,number][];rims:[number,number][];area:number;native:number;cell:number}
 draw_terrain?:boolean
 water?:['river'|'sea'|'lake'|'pond',[number,number,number][][]][]
 props?:Props
 subsurface?:Underground
 border?:{skip:number[];triangles:[number,number,number][]}
 rocks_lowpoly?:Rocks;key:string;valid_nodes:number;hole_nodes:number;missing_tile_nodes:number;cols:number;rows:number;minX:number;minZ:number;minY:number;quantum_m:number;step_m:number}
export function decodeRelief(raw:ArrayBuffer){
 const d=new DataView(raw),offset=4+d.getUint32(0,true)
 const [m,anchors]:[Meta,[number,number,number,number,string,number][]]=JSON.parse(new TextDecoder().decode(new Uint8Array(raw,4,offset-4)))
 const {cols,rows,minX,minZ,step_m:step}=m,n=cols*rows
 const start=offset+2*n+Math.ceil(n/8)
 const rocks=m.rocks_lowpoly
 const rockSize=rocks?rocks.vertices*6+rocks.indices*(rocks.indexBytes??2):0
 const props=m.props
 const propSize=props?props.vertices*6+props.indices*2:0
 const mask=rocks?new Uint8Array(n):undefined
 if(cols<2||rows<2||step!==2||start+rockSize+propSize!==raw.byteLength)throw Error('Invalid DEM')
 const index=new Int32Array(n).fill(-1),positions:number[]=[],uv:number[]=[],cells:number[]=[]
 const nearHole=new Set<number>()
 const heights=new Float32Array(n).fill(NaN)
 let holes=0,outside=0
 for(let i=0;i<n;i++){
  const q=d.getUint16(offset+2*i,true)
  if(mask&&q<65534)mask[i]=255
  if(q>=65534){outside++;continue}
  if(d.getUint8(offset+2*n+(i>>3))&(1<<(i&7))){holes++;for(let j=-1;j<=1;j++)for(let k=-1;k<=1;k++)nearHole.add(i+j*cols+k);continue}
  const x=i%cols,z=Math.floor(i/cols)
  heights[i]=m.minY+q*m.quantum_m
  index[i]=positions.length/3
  positions.push(-minX-x*step,heights[i],minZ+z*step)
  uv.push(x/(cols-1),z/(rows-1))
 }
 if(holes!==m.hole_nodes||positions.length/3!==m.valid_nodes)throw Error('Terrain mask mismatch')
 if(m.draw_terrain!==false)for(let z=0;z<rows-1;z++)for(let x=0;x<cols-1;x++){
  const i=z*cols+x,a=index[i],b=index[i+1],c=index[i+cols],e=index[i+cols+1]
  if(Math.min(a,b,c,e)>=0)cells.push(a,b,c,b,e,c)
  else if(Math.min(a,b,c)>=0)cells.push(a,b,c)
  else if(Math.min(b,e,c)>=0)cells.push(b,e,c)
  else if(Math.min(a,b,e)>=0)cells.push(a,b,e)
  else if(Math.min(a,e,c)>=0)cells.push(a,e,c)
 }
 // Each unpaired edge bordering a missing cell gets a vertical retaining
 // face only. Duplicate vertices keep the terrain normals smooth at the rim.
 const patch=m.openings
 const rimIDs=new Set(Array.from(nearHole,i=>index[i]))
 const edges=new Map<number,[number,number]>()
 if(!patch)for(let i=0;i<cells.length;i+=3)for(let k=0;k<3;k++){
  const a=cells[i+k],b=cells[i+(k+1)%3]
  if(!rimIDs.has(a)&&!rimIDs.has(b))continue
  const key=Math.min(a,b)*n+Math.max(a,b)
  if(!edges.delete(key))edges.set(key,[a,b])
 }
 const rim:number[]=[],rimUV:number[]=[],rimIndices:number[]=[]
 for(const [a,b] of edges.values()){
  const x=Math.round(uv[2*a]*(cols-1)),z=Math.round(uv[2*a+1]*(rows-1))
  let hole=false
  for(let j=z-1;j<=z+1;j++)for(let k=x-1;k<=x+1;k++){
   if(j<0||j>=rows||k<0||k>=cols)continue
   const id=j*cols+k
   if(d.getUint8(offset+2*n+(id>>3))&(1<<(id&7)))hole=true
  }
  if(!hole)continue
  const start=(positions.length+rim.length)/3
  for(const i of [a,b]){
   const [X,Y,Z]=positions.slice(i*3,i*3+3)
   rim.push(X,Y,Z,X,Y-retainingDepth,Z)
   rimUV.push(-1,1,-1,0)
  }
  rimIndices.push(start+2,start,start+1,start+2,start+1,start+3)
 }
 // Only the native opening outline receives a retaining wall. Side faces
 // use separate normals and do not bridge doorways or alter the support map.
 if(patch)for(const pair of patch.rims){
  const start=(positions.length+rim.length)/3
  for(const id of pair){
   const [x,y,z]=patch.vertices[id]
   rim.push(-x,y,z,-x,y-retainingDepth,z)
   rimUV.push(-1,1,-1,0)
  }
  rimIndices.push(start+2,start,start+1,start+2,start+1,start+3)
 }
 // Keep raw DEM and hole topology for sampling. Swap the perimeter only for drawing.
 let drawCells=cells
 const fringe:number[]=[],fringeUV:number[]=[],fringeIndices:number[]=[]
 const patches=new Map(patch?.offsets.map(([cell,start],k)=>[cell,[start,patch.offsets[k+1]?.[1]??patch.indices.length]] as const))
 if(m.border||patch){
  const skip=new Set(m.border?.skip)
  for(const i of patches.keys())skip.add(i)
  drawCells=[]
  for(let j=0;j<cells.length;j+=3){
   const a=cells[j],b=cells[j+1],c=cells[j+2]
   const col=Math.round(Math.min(uv[2*a],uv[2*b],uv[2*c])*(cols-1))
   const row=Math.round(Math.min(uv[2*a+1],uv[2*b+1],uv[2*c+1])*(rows-1))
   if(!skip.has(row*cols+col))drawCells.push(a,b,c)
  }
  const ids=new Map<string,number>()
  for(const [x,y,z] of m.border?.triangles??[]){
   const key=x+','+z
   let id=ids.get(key)
   if(id==null){
    id=(positions.length+rim.length+fringe.length)/3
    ids.set(key,id);fringe.push(-x,y,z)
    fringeUV.push((x-minX)/step/(cols-1),(z-minZ)/step/(rows-1))
   }
   fringeIndices.push(id)
  }
 }
 if(patch){
  const base=(positions.length+rim.length+fringe.length)/3
  for(const [x,y,z] of patch.vertices){
   fringe.push(-x,y,z)
   fringeUV.push((x-minX)/step/(cols-1),(z-minZ)/step/(rows-1))
  }
  for(const i of patch.indices)fringeIndices.push(base+i)
 }
 const sample=(x:number,z:number)=>{
  const u=(x-minX)/step,v=(z-minZ)/step
  if(u<0||v<0||u>cols-1||v>rows-1)return
  const j=Math.min(cols-2,Math.floor(u)),k=Math.min(rows-2,Math.floor(v)),i=k*cols+j
  const a=u-j,b=v-k
  const span=patches.get(i)
  if(patch&&span){
   // Use the same clipped triangles for marker, navigation and terrain hits.
   const at=(k:number)=>patch.vertices[patch.indices[k]]
   for(let t=span[0];t<span[1];t+=3){
    const [X,Y,Z]=at(t),[U,V,W]=at(t+1),[P,Q,R]=at(t+2)
    const det=(U-X)*(R-Z)-(W-Z)*(P-X)
    if(det<=0)continue
    const l=((x-X)*(R-Z)-(z-Z)*(P-X))/det,r=((U-X)*(z-Z)-(W-Z)*(x-X))/det
    if(l>=-1e-7&&r>=-1e-7&&l+r<=1.0000001)return Y+l*(V-Y)+r*(Q-Y)
   }
   return
  }
  // Sample precisely the triangle used by the index buffer, including hole edges.
  const A=heights[i],B=heights[i+1],C=heights[i+cols],D=heights[i+cols+1]
  if(a===0&&b===0)return Number.isFinite(A)?A:undefined
  const y=Number.isNaN(B)||Number.isNaN(C)
    ? a>=b?A*(1-a)+B*(a-b)+D*b:A*(1-b)+C*(b-a)+D*a
    : a+b<=1?A*(1-a-b)+B*a+C*b:B*(1-b)+C*(1-a)+D*(a+b-1)
  return Number.isFinite(y)?y:undefined
 }
 const key=(x:number,z:number)=>Math.round(x*100)*100000+Math.round(z*100)
 const points=new Map<number,typeof anchors>()
 for(const row of anchors){
  const k=key(row[0],row[1]),list=points.get(k)??[]
  list.push(row);points.set(k,list)
 }
 function anchor(x:number,z:number,y?:number){
  const list=points.get(key(x,z))
  if(!list)return
  return (y==null?list[0]:list.reduce((a,b)=>Math.abs(b[3]-y)<Math.abs(a[3]-y)?b:a))[2]
 }
 const {support,array,basement}=supports(m,m.key==='streets-of-tarkov'?m.water:undefined)
 // Preserve the native hole mask. Only surveyed foundations and at-grade
 // approaches can contribute to the display surface.
 // Measured rims stop at the collision edge, which can still fall short of
 // the visible plinth. Keep the lower DEM seam behind that higher shelf.
 const seams=patch?foundationSeams(m,patch):[]
 const hasApproach=m.surface_spans?.some(([,count,k])=>count>0&&k==='entrance_apron')
 const entries=patch&&m.subsurface?thresholds(m.subsurface,patch,sample,hasApproach):undefined
 const extra=(slopes:Layers['slopes'])=>supports({plates:[],slopes,skirts:[],portals:[],solids:[]})
 const porch=entries?.faces.length?{...extra(entries.faces),paint:entries.paint}:undefined
 const apron=seams.length?extra(seams):undefined
 const city=!!m.street
 const surface=(x:number,z:number)=>{
  const slab=support(x,z)
  if(slab!=null||city)return slab
  const ground=sample(x,z)??apron?.support(x,z)
  const entry=porch?.support(x,z)
  return entry!=null&&(ground==null||entry>ground)?entry:ground
 }
 // Height beneath a native opening is for camera navigation only.
 const navigation=(x:number,z:number)=>city||m.draw_terrain===false?support(x,z,undefined,1):
  panHeight((x-minX)/step,(z-minZ)/step,cols,rows,i=>{
   const q=d.getUint16(offset+2*i,true)
   return q>=65534?NaN:m.minY+q*m.quantum_m
  })
 return {navigation,drawCells,fringe,fringeUV,fringeIndices,apron,porch,propData:props&&new DataView(raw,start+rockSize,propSize),heights,rockData:rocks&&new DataView(raw,start,rockSize),mask,city,support,surface,array,basement,m,positions,uv,cells,rim,rimUV,rimIndices,sample,anchor,holes,outside}
}
export type Relief=ReturnType<typeof decodeRelief>
// Keep non-indexed triangle ranges stable for picking, clipping and floor batches.
// Never move just one missing corner to the origin across the map.
export function drapeShells(pos:T.BufferAttribute|T.InterleavedBufferAttribute,
 tags:T.BufferAttribute|T.InterleavedBufferAttribute,start:number,end:number,
 r:Pick<Relief,'city'|'surface'>&Partial<Pick<Relief,'m'>>,surveyed:Set<number>,bases:Map<number,number>){
 if(start%3||end%3||end>pos.count)throw Error('Invalid shell range')
 for(let j=start;j<end;j+=3){
  for(let i=j;i<j+3;i++){
   const id=tags.getY(i),level=tags.getX(i)
   if(level<0&&r.m?.subsurface)continue
   if(level<0){pos.setY(i,pos.getY(i)-8.45);continue}
   if(level!==1)continue
   const y=surveyed.has(id)||r.city?undefined:
     bases.get(id)??r.surface(-pos.getX(i),pos.getZ(i))
   if(y==null||!Number.isFinite(y)){
    for(let k=j;k<j+3;k++)pos.setXYZ(k,0,0,0)
    break
   }
   pos.setY(i,y+pos.getY(i))
  }
 }
}
const cache=new WeakMap<ArrayBuffer,Relief>()
export function reliefFor(buffer?:ArrayBuffer){
 if(!buffer)return
 let value=cache.get(buffer)
 if(!value){value=decodeRelief(buffer);cache.set(buffer,value)}
 return value
}
export function reliefKey(key:string){
 return key==='ground-zero-21'?'ground-zero':['reserve','customs','woods','shoreline','ground-zero','interchange','lighthouse','streets-of-tarkov'].includes(key)?key:undefined
}
export async function loadRelief(key='reserve',base?:string){
 const path='./maps/'+reliefKey(key)+'.relief.bin'
 const response=await fetch(base?new URL(path,base):path,{cache:'no-store'})
 if(!response.ok||!response.body)throw Error('地形未加载')
 return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
}

// Unity and the scene differ only by the sign of X. Keep every measured crest and drop.
export function waterMesh(bodies:NonNullable<Meta['water']>){
 const vertices=new Float32Array(bodies.reduce((n,[,ts])=>n+ts.length*9,0))
 let i=0
 for(const [,ts] of bodies)for(const face of ts)for(const [x,y,z] of face){
  vertices[i++]=-x;vertices[i++]=y;vertices[i++]=z
 }
 const geometry=new T.BufferGeometry()
 geometry.setAttribute('position',new T.BufferAttribute(vertices,3))
 const mesh=new T.Mesh(geometry,new T.MeshBasicMaterial({
  color:'#254d57',transparent:false,depthTest:true,depthWrite:true,
  side:T.DoubleSide,forceSinglePass:true
 }))
 mesh.name='water'
 mesh.renderOrder=-1.90
 return mesh
}
export function terrainMesh(r:Relief,geo:T.BufferGeometry,ground:number,shared:Record<string,T.IUniform>,sites:import('./sections.ts').Site[]=[],features:import('./types').Feature[]=[]){
 const paint=vectorIndex(r,geo,ground,features)
 const g=new T.BufferGeometry()
 const xyz=r.positions.concat(r.rim,r.fringe),uv=r.uv.concat(r.rimUV,r.fringeUV)
 const indices=r.drawCells.concat(r.rimIndices,r.fringeIndices)
 if(r.apron)for(let i=0;i<r.apron.array.length;i+=3){
  indices.push(xyz.length/3)
  xyz.push(-r.apron.array[i],r.apron.array[i+1],r.apron.array[i+2])
  uv.push(0,0)
 }
 g.setAttribute('position',new T.Float32BufferAttribute(xyz,3))
 g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
 g.setIndex(indices);g.computeVertexNormals()
 const mat=new T.ShaderMaterial({transparent:true,depthWrite:true,uniforms:{...shared,...paint.uniforms,city:{value:r.city},deck:{value:false},lowerDeck:{value:false}},
 vertexShader:`varying vec2 st;varying float h;varying vec3 n;varying vec2 world;
 void main(){world=position.xz;st=uv;h=position.y;n=normal;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
 fragmentShader:` ${vectorGLSL}
 ${cutGLSL}
 uniform bool city,deck,lowerDeck;uniform vec4 cut;uniform vec2 actor;varying vec2 world;varying vec2 st;varying float h;varying vec3 n;
 void main(){
  float reveal=0.;
  if(!lowerDeck&&cut.y<0.){
    if(cut.x==1. && distance(world,actor)<cut.w)discard;
    float depth=deck?0.:${approachDepth}.0+(st.x<0.?${retainingDepth}.0*(1.-st.y):0.);
    if(cut.x==0.||(cut.x>=2.&&cut.z>0.))reveal=opening(vec3(world.x,h,world.y),false,depth);
    if(cut.x>=2. && cut.z>0.){
      #ifdef CUT_GHOST
       if(reveal<=0.)discard;
      #else
       if(reveal>0.)discard;
      #endif
    }
  }
  float slope=clamp(dot(normalize(n),normalize(vec3(-.48,.78,-.4))),-.5,1.);
  float a=h/3.;float dx=max(.001,fwidth(a));float line=1.-smoothstep(0.,1.15*dx,abs(fract(a+.5)-.5));
  vec3 base=deck?vec3(.062,.066,.064):vec3(.023,.029,.023);
  if(winter){
   vec3 terrain=mix(${frost.grass},${frost.peak},smoothstep(0.,38.,h));
   base=deck?(lowerDeck?${frost.below}:${frost.road}):mix(${frost.shadow},terrain,smoothstep(-.25,.8,slope));
   if(!deck)base=mix(base,${frost.shadow},line*.19*smoothstep(.002,.02,dx)*(1.-smoothstep(.22,.5,dx)));
  }
  vec2 wp=vec2(-world.x,world.y);
  #ifdef THRESHOLD
   wp=st;
  #endif
  ${r.m.structures||r.m.border?`
  // Rotated-grid 4x supersampling across one projected pixel, including grazing views.
  vec2 dxp=dFdx(wp),dyp=dFdy(wp);
  vec2 tapA=.375*dxp+.125*dyp,tapB=.375*dyp-.125*dxp;
  if(!lowerDeck&&(deck||st.x>=0.)&&(!city||deck))base=.25*(vectorPaint(wp+tapA,base)+vectorPaint(wp-tapA,base)+vectorPaint(wp+tapB,base)+vectorPaint(wp-tapB,base));
  `:'if(!city||deck)base=vectorPaint(wp,base);'} 
  if(deck)slope=.78;
  vec3 rgb=base*(.59+.62*slope)+vec3(.019,.017,.012)*smoothstep(-8.,24.,h);
  if(!deck)rgb+=vec3(.018,.022,.018)*line*smoothstep(.002,.02,dx)*(1.-smoothstep(.22,.5,dx));
  if(winter)rgb=base;
  if(!deck&&st.x<0.)rgb=mix(vec3(.006),vec3(.022,.025,.022),st.y);
  #ifdef CUT_GHOST
   // Only this depth-free pass draws the transition. Even nearly transparent
   // terrain must not occlude a basement or set the street stencil bit.
   gl_FragColor=cut.x==0.?vec4(rgb*.72,mix(.15,.03,reveal))
                         :vec4(rgb*mix(1.,.72,reveal),mix(1.,.15,reveal));
   if(winter){
    float fade=cut.x==0.?1.:reveal;
    gl_FragColor=vec4(mix(rgb,${frost.void}+rgb*.11,fade),mix(1.,.11,fade)*(1.-reveal*.8));
   }
   if(!deck&&st.x<0.)gl_FragColor.a*=1.-reveal;
  #else
   gl_FragColor=vec4(rgb,1.);
  #endif
  #include <colorspace_fragment>
 }`})
 const mesh=new T.Mesh(g,mat);mesh.renderOrder=-2
 mat.addEventListener('dispose',()=>paint.dispose())
 const solid=obstacles(r.m,r.city?()=>undefined:r.sample,sites)
 const objects=new T.Mesh(solid,new T.ShaderMaterial({
  defines:solid.hasAttribute('deckMine')?{DECK_MINES:1}:{},
  transparent:true,side:T.DoubleSide,forceSinglePass:true,depthWrite:true,vertexColors:true,uniforms:shared,
  vertexShader:`varying vec3 tint;varying vec3 world;
  #ifdef DECK_MINES
   attribute float deckMine; varying float warning;
  #endif
  uniform bool winter;attribute vec2 section;uniform highp sampler2D ceilings;uniform vec4 cut;
  void main(){
   if(section.x>0.){
    float limit=cut.x==3.?texelFetch(ceilings,ivec2(int(section.x),0),0).r:cut.x==0.?cut.y:99.;
    if(limit<section.y){gl_Position=vec4(2.,2.,2.,1.);return;}
   }
   world=position;tint=color;
   #ifdef DECK_MINES
    warning=deckMine;
   #endif
   if(winter){
    if(distance(color,${linear('#777569')})<.001)tint=${frost.road};
    else if(distance(color,${linear('#ebe4cd')})<.001)tint=${frost.roof};
    else if(distance(color,${linear('#717576')})<.001)tint=${frost.side};
    else tint=${frost.concrete};
   }
   gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader:`${cutGLSL}
  uniform vec4 cut;uniform vec2 actor; varying vec3 tint;varying vec3 world;
  #ifdef DECK_MINES
   varying float warning;
  #endif
  void main(){
   if(cut.x==1.&&cut.y<0.&&distance(world.xz,actor)<cut.w)discard;
   ${terrainClip("world")}
   vec3 n=normalize(cross(dFdx(world),dFdy(world)));
   vec3 albedo=tint;
   #ifdef DECK_MINES
   // Warm counter-hatching separates raised deck warnings from the darker ground stripes.
   float stripe=(world.x+world.z)/4.;
   float aa=clamp(fwidth(stripe),.005,.48);
   if(warning>.5)albedo=${linear('#e95c32')}*mix(.25,1.,smoothstep(.25-aa,.25+aa,abs(fract(stripe)-.5)));
   #endif
   gl_FragColor=vec4(albedo*(.8+.38*dot(n,normalize(vec3(-.48,.78,-.4)))),1.);
   #include <colorspace_fragment>
  }`
 }))
 objects.renderOrder=-1.97
 const parts:T.Mesh[]=[objects]
 for(const deck of [r.array,r.basement,r.porch?.array]){
  if(!deck?.length)continue
  const lower=deck===r.basement,entry=deck===r.porch?.array
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(deck.map((q,i)=>i%3?q:-q),3))
  g.setAttribute('uv',new T.Float32BufferAttribute(entry?r.porch!.paint:new Float32Array(deck.length/3*2),2))
  g.computeVertexNormals()
  const surface=new T.Mesh(g,new T.ShaderMaterial({
   uniforms:{...mat.uniforms,deck:{value:true},lowerDeck:{value:lower}},
   defines:entry?{THRESHOLD:1}:{},
   vertexShader:mat.vertexShader,fragmentShader:mat.fragmentShader,
   side:T.DoubleSide,transparent:false,forceSinglePass:true,polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:2
  }))
  surface.name=lower?'street-B1':entry?'threshold':'street'
  surface.renderOrder=lower?-1.99:-4
  // Reserve the high stencil bit for actual street coverage. Discarded
  // cutaways and open shafts never write this bit.
  if(surface.name==='street'){
   const deckMask=surface.material
   deckMask.stencilWrite=true
   deckMask.stencilWriteMask=0x80
   deckMask.stencilRef=0x80
   deckMask.stencilZPass=T.ReplaceStencilOp
  }
  parts.push(surface)
 }
 if(r.m.rocks_lowpoly&&r.mask&&r.rockData)
  parts.push(rockMesh(rockGeometry(r.m.rocks_lowpoly,r.rockData),r.m,r.mask,shared,r.heights))
 if(r.m.props&&r.propData)parts.push(propMesh(r.m.props,r.propData,shared,sites))
 if(r.m.water?.length){
  const water=waterMesh(r.m.water)
  // Depth from the original DEM at the shoreline, without changing the water mesh.
  const {cols,rows,minX,minZ,step_m}=r.m
  const bed=new T.DataTexture(Uint8Array.from(r.heights,y=>Number.isFinite(y)?Math.max(1,Math.min(255,Math.round(y-r.m.minY)+1)):0),cols,rows,T.RedFormat)
  bed.magFilter=bed.minFilter=T.LinearFilter;bed.needsUpdate=true
  water.material.onBeforeCompile=s=>{
   Object.assign(s.uniforms,{winter:shared.winter,bed:{value:bed},bounds:{value:new T.Vector4(minX,minZ,step_m,r.m.minY)}})
   s.vertexShader='varying vec3 waterPoint;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nwaterPoint=position;')
   s.fragmentShader='uniform bool winter; uniform sampler2D bed; uniform vec4 bounds; varying vec3 waterPoint;\n'+s.fragmentShader.replace('#include <color_fragment>',`
    #include <color_fragment>
    if(winter){
     vec2 uv=((vec2(-waterPoint.x,waterPoint.z)-bounds.xy)/bounds.z+.5)/vec2(textureSize(bed,0));
     float sampleY=texture2D(bed,uv).r*255.;
     float depth=waterPoint.y-(sampleY-1.+bounds.w);
     diffuseColor.rgb=mix(${frost.ice},${frost.shore},step(.99,sampleY)*(1.-smoothstep(0.,2.5,depth)));
    }`)
  }
  water.material.addEventListener('dispose',()=>bed.dispose())
  if(r.m.draw_terrain===false&&r.m.key==='streets-of-tarkov'){
   const tunnel=parts.find(p=>p.name==='street-B1')
   if(!tunnel)throw Error('Missing tunnel deck')
   tunnel.add(water)
  }else parts.push(water)
 }
 mesh.add(...parts)
 return mesh
}
