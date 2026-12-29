import * as T from 'three'
import {perimeter,rimGeometry,surveyOutline} from './rim.mjs'
import {walnutMap} from './walnut.mjs'
import {controls} from './sand-controls.mjs'

const rimVertex=`
 attribute vec2 rim,arc;
 varying vec2 curve,fillet;
 uniform float edge,bevel,below,globalBelow;
 uniform vec2 elevations;
 varying vec2 profile;
 varying vec3 local;
 void main(){
  local=position;
  curve=arc;
  profile=rim;
  if(rim.y==1.||rim.y==-2.)local.y=elevations.x;
  if(rim.y==0.)local.y=elevations.y;
  float t=clamp(1.-(edge-rim.x)/bevel,0.,1.);
  if(edge-rim.x<.00001)t=1.;
  fillet=vec2(t,sqrt(max(0.,1.-t*t)));
  if(rim.y==1.)local.y-=bevel*(1.-fillet.y);
  gl_Position=projectionMatrix*modelViewMatrix*vec4(local,1.);
  // The lip is decorative. Underground structures always win the depth test.
  if(max(below,globalBelow)>.5)gl_Position.z=gl_Position.w;
 }`
const rimFragment=`
 uniform float highlight,brightness,grain;
 uniform vec3 walnut;
 uniform sampler2D woodMap;
 uniform float fineness,satin;
 varying vec2 curve,fillet;
 varying vec2 profile;
 varying vec3 local;
 void main(){
  float v=profile.y;
  vec3 n=normalize(cross(dFdx(local),dFdy(local)));
  vec2 arcN=normalize(fillet);
  if(v>=0.&&arcN.x>0.&&length(n.xz)>.0001)
   n=vec3(normalize(n.xz).x*arcN.x,arcN.y,normalize(n.xz).y*arcN.x);
  vec3 key=normalize(vec3(-.54,.67,-.5));
  vec3 eye=normalize(cameraPosition*vec3(-1.,1.,1.)-local);
  float period=36./fineness;
  float perimeter=max(curve.y,.001);
  float repeats=max(1.,floor(perimeter/period+.5));
  vec2 edgeUV=vec2(curve.x*repeats/perimeter,local.y/period);
  vec4 sideSample=texture2D(woodMap,edgeUV);
  vec4 topSample=texture2D(woodMap,local.xz/period);
  vec4 wood=abs(n.y)<.35?sideSample:topSample;
  vec3 tangent=abs(n.y)<.35?normalize(vec3(n.z,0.,-n.x)):vec3(1.,0.,0.);
  vec3 bitangent=abs(n.y)<.35?vec3(0.,1.,0.):vec3(0.,0.,1.);
  vec2 bump=wood.gb-.5;
  vec3 normal=normalize(n+.35*grain*(bump.x*tangent+bump.y*bitangent));
  float sun=dot(normal,key);
  float shade=.85+.29*sun;
  // Three broad values carry the form, even after the fine grain mips out.
  // In linear RGB the stock, chamfer and fascia correspond to #3A2B22,
  // #4C3A2E and #271C16 at nominal illumination.
  float foot=smoothstep(0.,.095,v);
  vec3 fascia=vec3(.481,.463,.494)*(.98+.16*sun)*(.7+.3*foot);
  float roundLight=2.*arcN.x*arcN.y;
  vec3 face=walnut*mix(mix(fascia,vec3(.95+.08*sun),arcN.y),
             vec3(1.714,1.74,1.735),highlight*roundLight*roundLight);
  float contrast=clamp((wood.r-.5)*1.8,-.6,.6)*grain;
  float gloss=pow(max(0.,dot(normal,normalize(key+eye))),mix(50.,10.,wood.a));
  vec3 c=face*(1.+contrast+.09*satin*gloss*(1.-wood.a));
  if(v<0.){
   float strata=.015*sin(local.y*2.3)+.011*cos(local.y*5.3);
   vec3 soil=mix(vec3(.035,.033,.03),vec3(.073,.07,.058),smoothstep(-2.,-1.,v));
   c=(soil+strata*.28)*shade;
  }
  c*=brightness;
  gl_FragColor=vec4(c,1.);
  #include <colorspace_fragment>
 }`

export function sandTable({scene,u,land,water,buildings,datum,extent,id,canvas,change,outline}){
 const rings=extent.clip.map(p=>p[0]).filter(r=>r?.length>=3)
 if(!rings.length)return
 const meshOnly=land.queryOnly||land.bounds.draw_terrain===false
 const sample=(x,z)=>{
  if(meshOnly){
   const y=land.surface(x,z,datum)
   return y!=null&&Math.abs(y-datum)<3?y:datum
  }
  return water(x,z,land.height(x,z))
 }
 const grid=perimeter(rings,sample)
 let floor=grid.low
 for(const b of buildings)for(const l of b.levels)floor=Math.min(floor,l.y)
 const tex=new T.DataTexture(grid.field,grid.w,grid.h,T.RedFormat)
 tex.minFilter=tex.magFilter=T.LinearFilter
 tex.needsUpdate=true
 u.boardField.value=tex
 u.boardBox.value.copy(grid.box)
 const wood=walnutMap()
 const uniforms={...u,woodMap:{value:wood},fineness:{value:1},satin:{value:1},elevations:{value:new T.Vector2()},edge:{value:0},walnut:{value:new T.Color()},grain:{value:1},bevel:{value:0},
  highlight:{value:0},brightness:{value:1}}
 const lip=new T.Mesh(new T.BufferGeometry(),new T.ShaderMaterial({
  uniforms,vertexShader:rimVertex,fragmentShader:rimFragment,side:T.DoubleSide
 }))
 // Bottom closure on the common base plane. No extra slab across playable decks.
 const plate=new T.Mesh(new T.PlaneGeometry(grid.box.z,grid.box.w).rotateX(-Math.PI/2),
  new T.ShaderMaterial({uniforms,side:T.DoubleSide,vertexShader:`
   varying vec2 st;
   void main(){
    st=vec2(uv.x,1.-uv.y);
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
   }`,fragmentShader:`
   varying vec2 st;
   uniform sampler2D boardField;
   uniform vec3 walnut;
   uniform float brightness,edge;
   void main(){
    float d=texture2D(boardField,st).r*25.5;
    if(d>edge)discard;
    gl_FragColor=vec4(mix(vec3(.015,.017,.018),walnut*.29,.24)*brightness,1.);
    #include <colorspace_fragment>
   }`}))
 plate.position.set(grid.box.x+grid.box.z/2,0,grid.box.y+grid.box.w/2)
 lip.userData.plinth=plate.userData.plinth=true
 lip.renderOrder=990
 plate.renderOrder=989
 plate.material.depthWrite=false
 scene.add(lip,plate)
 const defaults={enabled:true,margin:2,rimElevation:0,rimWidth:5.5,skirtDepth:Math.max(9,Math.round(Math.max(grid.box.z,grid.box.w)*.016)),
  bevel:.28,highlight:.92,grain:.2,fineness:1,satin:.22,walnut:'#3a2b22',brightness:1}
 let shape='',filter
 function apply(settings){
  const {enabled,margin,rimWidth,skirtDepth,walnut,highlight,brightness,bevel}=settings
  const key=[margin,rimWidth,bevel].join('/')
  const top=grid.level+settings.rimElevation
  const base=Math.min(floor,top)-skirtDepth
  uniforms.elevations.value.set(top,base)
  plate.position.y=base
  if(enabled&&shape!==key){
   const {g,outer}=rimGeometry(grid,settings,floor,meshOnly?undefined:(x,z)=>water(x,z,land.surface(x,z)))
   lip.geometry.dispose()
   lip.geometry=g
   // Vertical adjustments are uniforms and may exceed the original bounds.
   g.computeBoundingSphere()
   g.boundingSphere.radius+=90
   uniforms.edge.value=outer
   uniforms.bevel.value=bevel
   shape=key
  }
  uniforms.walnut.value.set(walnut)
  uniforms.grain.value=settings.grain
  uniforms.fineness.value=settings.fineness
  uniforms.satin.value=settings.satin
  uniforms.highlight.value=highlight
  uniforms.brightness.value=brightness
  plate.visible=lip.visible=enabled
  const cut=enabled?margin:-1
  const redraw=rings.length>1&&enabled&&u.boardCut.value!==cut
  outline(enabled?top+.15:-Infinity,redraw?surveyOutline(grid,sample,margin):undefined)
  if(u.boardCut.value!==cut){
   u.boardCut.value=cut
   filter=enabled?box=>grid.outside(box,margin):undefined
   change(filter,true)
  }else change(filter,false)
 }
 const remove=import.meta.env?.DEV&&controls(canvas,id,defaults,apply)
 if(!remove)apply(defaults)
 return {attach:spatial=>spatial.setBoundary(filter),dispose(){
  if(remove)remove()
  tex.dispose()
  wood.dispose()
 }}
}
