import * as T from 'three'
import {perimeter,rimGeometry,surveyOutline,finishFrame,distanceAt} from './rim.mjs'
import {frameRings} from './outline.mjs'
import {elevationGuide} from './elevation.mjs'
import {walnutMaps} from './walnut.mjs'
import {controls} from './sand-controls.mjs'

const rimVertex=`
 attribute vec2 rim,arc;
 attribute float relief;
 varying vec2 curve,fillet;
 uniform float edge,bevel,below,globalBelow;
 uniform vec2 elevations;
 varying vec2 profile;
 varying vec3 local;
 void main(){
  local=position;
  curve=arc;
  profile=rim;
  if(rim.y==1.||rim.y==-2.||rim.y==-4.)local.y=elevations.x+relief;
  if(rim.y==0.||rim.y==-5.)local.y=elevations.y;
  if(rim.y==-1.)local.y=max(local.y,elevations.x+relief);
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
 uniform sampler2D map,normalMap,roughnessMap;
 uniform bool woodReady;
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
  bool side=v<.99999;
  vec2 uv=side?edgeUV:local.xz/period;
  vec3 colour=vec3(1.);
  float roughness=.62;
  vec3 normal=n;
  if(woodReady){
   // Divide out the scan's mean base colour, retaining the real pore pattern
   // and local colour variation when applying the dark furniture finish.
   colour=texture2D(map,uv).rgb/vec3(.413,.301,.212);
   vec3 detail=texture2D(normalMap,uv).xyz*2.-1.;
   roughness=clamp(texture2D(roughnessMap,uv).r,.25,.95);
   vec3 dp1=dFdx(local),dp2=dFdy(local);
   vec2 du=dFdx(uv),dv=dFdy(uv);
   vec3 p=cross(dp2,n),q=cross(n,dp1);
   vec3 T=p*du.x+q*dv.x,B=p*du.y+q*dv.y;
   float scale=inversesqrt(max(1.e-16,max(dot(T,T),dot(B,B))));
   normal=normalize(n+grain*scale*(T*detail.x+B*detail.y));
  }
  float sun=dot(normal,key);
  // Three broad values carry the form, even after the fine grain mips out.
  // In linear RGB the stock, chamfer and fascia correspond to #3A2B22,
  // #4C3A2E and #271C16 at nominal illumination.
  float foot=smoothstep(0.,.095,v);
  vec3 fascia=vec3(.481,.463,.494)*(.98+.16*sun)*(.7+.3*foot);
  float roundLight=2.*arcN.x*arcN.y;
  vec3 face=walnut*mix(mix(fascia,vec3(.95+.08*sun),arcN.y),
             vec3(1.714,1.74,1.735),highlight*roundLight*roundLight);
  vec3 albedo=face*mix(vec3(1.),clamp(colour,.42,1.85),grain);
  // Dielectric GGX, Smith masking and Schlick Fresnel. Keep broad, soft
  // reflections even on the lowest roughness samples of the scan.
  vec3 halfDir=normalize(key+eye);
  float nl=max(.001,sun),nv=max(.001,dot(normal,eye)),nh=max(0.,dot(normal,halfDir));
  float r=clamp(roughness*.7+.26,.4,.95),a2=r*r*r*r,k=(r+1.)*(r+1.)/8.;
  float den=nh*nh*(a2-1.)+1.;
  float distribution=a2/(3.141593*den*den);
  float fresnel=.04+.96*pow(1.-clamp(dot(eye,halfDir),0.,1.),5.);
  float spec=distribution*fresnel*nl/(4.*mix(nl,1.,k)*mix(nv,1.,k));
  vec3 c=albedo+satin*vec3(.85,.79,.71)*spec;
  // A vertical return at the terrain cut meets the same walnut face. Keep
  // the dark backing at the very bottom, never between land and wood.
  if(v<0.)c=albedo*(.83+.09*sun);
  c*=brightness;
  gl_FragColor=vec4(c,1.);
  #include <colorspace_fragment>
 }`

// Filterable half-floats keep signed sub-centimetre detail near the cut.
// Both CPU and GPU interpolate through zero at the true edge.
export function distanceTexture(grid){
 const data=new Uint16Array(grid.field.length)
 for(let i=0;i<data.length;i++)data[i]=T.DataUtils.toHalfFloat(grid.field[i]/255)
 const tex=new T.DataTexture(data,grid.w,grid.h,T.RedFormat,T.HalfFloatType)
 tex.minFilter=tex.magFilter=T.LinearFilter
 tex.needsUpdate=true
 return tex
}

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
 const tex=distanceTexture(grid)
 u.boardField.value=tex
 u.boardBox.value.copy(grid.box)
 const wood=walnutMaps(()=>change(undefined,false))
 const uniforms={...u,...wood.uniforms,linerField:{value:tex},fineness:{value:1},satin:{value:1},elevations:{value:new T.Vector2()},edge:{value:0},walnut:{value:new T.Color()},grain:{value:1},bevel:{value:0},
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
   uniform sampler2D linerField;
   uniform float edge;
   void main(){
    float d=texture2D(linerField,st).r*25.5;
    if(d>edge)discard;
    vec3 carbon=vec3(.035,.039,.042)*mix(1.,.65,smoothstep(0.,edge,d));
    gl_FragColor=vec4(carbon,1.);
    #include <colorspace_fragment>
   }`}))
 plate.position.set(grid.box.x+grid.box.z/2,0,grid.box.y+grid.box.w/2)
 lip.userData.plinth=plate.userData.plinth=true
 lip.renderOrder=990
 plate.renderOrder=989
 plate.material.depthWrite=false
 scene.add(lip,plate)
 const defaults={enabled:true,shape:'simple',heightMode:'terrain',smoothing:10,margin:2,rimElevation:0,rimWidth:5.5,skirtDepth:Math.max(9,Math.round(Math.max(grid.box.z,grid.box.w)*.016)),
  bevel:.28,highlight:.92,grain:.52,fineness:1,satin:.4,walnut:'#3a2b22',brightness:1}
 const guide=elevationGuide(grid)
 const surface=meshOnly?undefined:(x,z)=>water(x,z,land.surface(x,z))
 let shape='',filter,style,frame=grid,reliefKey
 function useFrame(mode){
  if(style===mode)return
  style=mode
  if(uniforms.linerField.value!==tex)uniforms.linerField.value.dispose()
  const contours=frameRings(rings,mode,meshOnly)
  frame=finishFrame(contours===rings?grid:perimeter(contours,()=>grid.level),mode==='simple'?grid:null)
  uniforms.linerField.value=distanceTexture(frame)
  plate.scale.set(frame.box.z/grid.box.z,1,frame.box.w/grid.box.w)
  plate.position.set(frame.box.x+frame.box.z/2,0,frame.box.y+frame.box.w/2)
 }
 function apply(settings){
  const {enabled,margin,rimWidth,skirtDepth,walnut,highlight,brightness,bevel}=settings
  const key=[settings.shape,margin,rimWidth,bevel].join('/')
  const follow=settings.heightMode==='terrain'
  const top=(follow?-.24:grid.level)+settings.rimElevation
  const base=Math.min(floor,follow?grid.low+top:top)-skirtDepth
  uniforms.elevations.value.set(top,base)
  plate.position.y=base
  if(enabled&&shape!==key){
   useFrame(settings.shape)
   plate.position.y=base
   const {g,outer}=rimGeometry(frame,settings,floor,surface,grid)
   g.setAttribute('relief',new T.BufferAttribute(new Float32Array(g.attributes.position.count),1))
   reliefKey=null
   lip.geometry.dispose()
   lip.geometry=g
   // Vertical adjustments are uniforms and may exceed the original bounds.
   g.computeBoundingSphere()
   g.boundingSphere.radius+=90
   uniforms.edge.value=outer
   uniforms.bevel.value=bevel
   shape=key
  }
  const smooth=follow?settings.smoothing:0
  if(enabled&&reliefKey!==smooth){
   const {position,relief}=lip.geometry.attributes
   if(follow){
    const at=guide(smooth)
    for(let i=0;i<position.count;i++){
     const x=position.getX(i),z=position.getZ(i)
     let y=at(x,z)
     // Don't let a smoothed slope break through a lower patch of intact
     // ground. Blend back into the guide towards the outer roundover.
     if(surface){
      const d=distanceAt(grid,x,z)-margin
      if(d<2){
       const landY=surface(x,z)
       if(landY!=null&&landY<y)y=T.MathUtils.lerp(landY,y,T.MathUtils.smoothstep(d,.6,2))
      }
     }
     relief.array[i]=y
    }
   }else relief.array.fill(0)
   relief.needsUpdate=true
   reliefKey=smooth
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
  outline(enabled?(follow?grid.low-.24:top+.15):-Infinity,redraw?surveyOutline(grid,sample,margin):undefined)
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
  if(uniforms.linerField.value!==tex)uniforms.linerField.value.dispose()
  tex.dispose()
  wood.dispose()
 }}
}
