import * as T from 'three'
import {perimeter,rimGeometry,surveyOutline,finishFrame} from './rim.mjs'
import {exteriorRing} from './play.mjs'
import {frameRings,fogOutline,protectSurvey} from './outline.mjs'
import {elevationGuide} from './elevation.mjs'
import {walnutMaps} from './walnut.mjs'
import {controls} from './sand-controls.mjs'

export const defaultGrainSpan=.64,defaultSmoothing=32

const rimVertex=`
 attribute vec2 rim,widths,facing;
 attribute vec4 axes;
 attribute vec3 relief;
 attribute float innerArc;
 varying vec2 across,fillet;
 varying vec3 alongInside,alongOutside;
 varying vec3 faceNormal;
 uniform float edge,bevel,below,globalBelow;
 uniform vec2 elevations;
 uniform float period;
 // One revolution per closed perimeter avoids an interpolation seam between
 // the last and first arc-length samples. Tile counts are whole numbers.
 vec3 phase(vec2 chart){
  float a=6.28318530718*chart.x/max(chart.y,.001);
  return vec3(cos(a),sin(a),max(1.,floor(chart.y/period+.5)));
 }
 varying vec2 profile;
 varying vec3 local;
 void main(){
  local=position;
  alongInside=phase(axes.xy);
  alongOutside=phase(axes.zw);
  profile=rim;
  if(rim.y>0.||rim.y==-4.)local.y=elevations.x+relief.x;
  if(rim.y==0.||rim.y==-5.||rim.y==-2.)local.y=elevations.y;
  float t=clamp(1.-(edge-rim.x)/bevel,0.,1.);
  if(edge-rim.x<.00001)t=1.;
  t=max(t,innerArc);
  fillet=vec2(t,sqrt(max(0.,1.-t*t)));
  if(rim.y>0.||rim.y==-4.)local.y-=bevel*(1.-fillet.y);
  if(rim.y==1.){
   // Unroll each 90 degree round before continuing across the flat.
   across=max(widths-bevel,vec2(0.))+bevel*acos(clamp(1.-widths/bevel,0.,1.));
  }else across=vec2(local.y-(elevations.x+relief.x-bevel));
  // The top and both rounds share a smooth height gradient. Rotate its
  // normal towards the inward/outward distance gradient at the two lips.
  vec2 horizontal=facing*fillet.x-relief.yz*fillet.y;
  faceNormal=vec3(horizontal.x,fillet.y,horizontal.y);
  gl_Position=projectionMatrix*modelViewMatrix*vec4(local,1.);
  // The lip is decorative. Underground structures always win the depth test.
  if(max(below,globalBelow)>.5)gl_Position.z=gl_Position.w;
 }`
const rimFragment=`
 uniform float highlight,brightness,grain;
 uniform vec3 walnut;
 uniform sampler2D map,normalMap,roughnessMap;
 uniform bool woodReady,stone;
 uniform float period,satin;
 varying vec2 across,fillet;
 varying vec3 alongInside,alongOutside;
 varying vec3 faceNormal;
 varying vec2 profile;
 varying vec3 local;
 // Differentiate the direction before atan so the wrap never picks a
 // coarse mip. The scan's fibres run along its horizontal axis.
 void boardSample(vec3 path,float width,vec3 n,out vec3 colour,out float rough,out vec3 bump){
  vec2 uv=vec2(atan(path.y,path.x)*path.z/6.28318530718,width/period);
  vec2 dir=vec2(-path.y,path.x)*(path.z/6.28318530718)/max(dot(path.xy,path.xy),.001);
  vec2 du=vec2(dot(dir,dFdx(path.xy)),dFdx(uv.y));
  vec2 dv=vec2(dot(dir,dFdy(path.xy)),dFdy(uv.y));
  vec3 fibres=textureGrad(map,uv,du,dv).rgb;
  // Use a second, broader band from the same scan for the slow variation
  // that survives downsampling at tactical zoom.
  vec2 broad=vec2(uv.x,uv.y*.07);
  vec3 figure=textureGrad(map,broad,du*vec2(1.,.07),dv*vec2(1.,.07)).rgb;
  colour=mix(fibres,figure,.57)/vec3(.413,.301,.212);
  vec3 detail=textureGrad(normalMap,uv,du,dv).xyz*2.-1.;
  rough=clamp(textureGrad(roughnessMap,uv,du,dv).r,.25,.95);
  vec3 p=cross(dFdy(local),n),q=cross(n,dFdx(local));
  vec3 T=p*du.x+q*dv.x,B=p*du.y+q*dv.y;
  bump=(T*detail.x+B*detail.y)*inversesqrt(max(1.e-16,max(dot(T,T),dot(B,B))));
 }
 void main(){
  float v=profile.y;
  vec3 n=length(faceNormal)>.001?normalize(faceNormal):vec3(0.,1.,0.);
  vec2 arcN=normalize(fillet);
  vec3 key=normalize(vec3(-.54,.67,-.5));
  vec3 eye=normalize(cameraPosition*vec3(-1.,1.,1.)-local);
  vec3 colour=vec3(1.);
  float roughness=.62;
  vec3 normal=n;
  if(woodReady&&!stone){
   vec3 a,b,na,nb;
   float ra,rb;
   boardSample(alongInside,across.x,n,a,ra,na);
   boardSample(alongOutside,across.y,n,b,rb,nb);
   float weight=v>.75?smoothstep(.2,.8,across.x/max(.001,across.x+across.y)):step(-.5,v);
   colour=mix(a,b,weight);
   roughness=mix(ra,rb,weight);
   normal=normalize(n+1.45*grain*mix(na,nb,weight));
  }
  if(stone){
   // Fixed model-space stipple, attenuated below a pixel.
   vec3 q=local*9.;
   float strength=1.-smoothstep(.35,1.25,length(fwidth(q)));
   vec3 cell=fract(floor(q)*vec3(.1031,.1030,.0973));
   cell+=dot(cell,cell.yxz+33.33);
   float speck=fract((cell.x+cell.y)*cell.z)-.5;
   colour=vec3(1.+speck*strength*.075);
   roughness=.78;
  }
  float sun=dot(normal,key);
  // Three broad values carry the form, even after the fine grain mips out.
  // In linear RGB the stock, chamfer and fascia correspond to #3A2B22,
  // #4C3A2E and #271C16 at nominal illumination.
  float foot=smoothstep(0.,.095,v<0.?v+5.:v);
  vec3 fascia=vec3(.481,.463,.494)*(.98+.16*sun)*(.7+.3*foot);
  float roundLight=2.*arcN.x*arcN.y;
  vec3 face=walnut*mix(mix(fascia,vec3(.95+.08*sun),arcN.y),
             vec3(1.714,1.74,1.735),highlight*roundLight*roundLight);
  if(stone)face=walnut*mix(.62,1.,arcN.y)*(.91+.13*sun+.24*highlight*roundLight);
  vec3 albedo=face*mix(vec3(1.),clamp(colour,.42,1.85),stone?1.:grain);
  // Dielectric GGX, Smith masking and Schlick Fresnel. Keep broad, soft
  // reflections even on the lowest roughness samples of the scan.
  vec3 halfDir=normalize(key+eye);
  float nl=max(.001,sun),nv=max(.001,dot(normal,eye)),nh=max(0.,dot(normal,halfDir));
  float r=clamp(roughness*.69+.17,.39,.89),a2=r*r*r*r,k=(r+1.)*(r+1.)/8.;
  float den=nh*nh*(a2-1.)+1.;
  float distribution=a2/(3.141593*den*den);
  float fresnel=.04+.96*pow(1.-clamp(dot(eye,halfDir),0.,1.),5.);
  float spec=distribution*fresnel*nl/(4.*mix(nl,1.,k)*mix(nv,1.,k));
  vec3 reflected=reflect(-eye,normal);
  float sky=smoothstep(-.16,.92,reflected.y);
  float sheen=(.006+.013*roundLight+.008*sky)*(.98-r)*(.45+.55*fresnel);
  vec3 c=albedo+(stone?vec3(.4):satin*vec3(1.,.85,.68))*(spec*.83+sheen);
  // A vertical return at the terrain cut meets the same walnut face. Keep
  // the dark backing at the very bottom, never between land and wood.
  if(v<-.5&&v>-3.)c=albedo*(.83+.09*sun);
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

// Keep the full signed distance in a single filtered R16F channel.
// The soft band can straddle zero or fall completely inside the survey.
export const fogDefaults={fogStart:0,fogWidth:1.8}
export function fogEnvelope(extent){
 const survey=exteriorRing(extent)
 const grid=perimeter([survey,fogOutline(extent)],()=>0)
 protectSurvey(grid,survey)
 const texture=distanceTexture(grid)
 const {box,w,h,step}=grid
 const {data}=texture.image
 // A coarse eight-cell rejection alone can admit detached towers several
 // metres outside the line. Inspect the texels supporting the actual box.
 function outside({min,max},margin){
  const left=Math.max(0,Math.floor((-max.x-box.x)/step-.5))
  const right=Math.min(w-1,Math.ceil((-min.x-box.x)/step-.5))
  const first=Math.max(0,Math.floor((min.z-box.y)/step-.5))
  const last=Math.min(h-1,Math.ceil((max.z-box.y)/step-.5))
  for(let j=first;j<=last;j++)for(let i=left;i<=right;i++)
   if(T.DataUtils.fromHalfFloat(data[j*w+i])*25.5<=margin)return false
  return true
 }
 return {texture,box,outside}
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
 const grid=finishFrame(perimeter(rings,sample),null,true)
 let floor=Math.min(grid.low,land.bounds.minY??grid.low)
 for(const b of buildings)for(const l of b.levels)floor=Math.min(floor,l.y)
 const tex=distanceTexture(grid)
 u.boardField.value=tex
 u.boardBox.value.copy(grid.box)
 let mistField
 const wood=walnutMaps(()=>change(undefined,false))
 const uniforms={...u,...wood.uniforms,stone:{value:false},linerField:{value:tex},period:{value:1},satin:{value:1},elevations:{value:new T.Vector2()},edge:{value:0},walnut:{value:new T.Color()},grain:{value:1},bevel:{value:0},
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
 const defaults={enabled:true,boundaryStyle:'wood',...fogDefaults,finish:'walnut',sky:'#11171b',snowSky:'#a5b1ba',shape:'simple',heightMode:'terrain',smoothing:defaultSmoothing,margin:2,rimElevation:0,rimWidth:5.5,skirtDepth:Math.max(9,Math.round(Math.max(grid.box.z,grid.box.w)*.016)),
  bevel:.28,highlight:.92,grain:.72,grainSpan:defaultGrainSpan,satin:.65,walnut:'#3a2b22',brightness:1}
 const guide=elevationGuide(grid)
 const surface=meshOnly?null:(x,z)=>water(x,z,land.surface(x,z))
 let shape='',filter,style,frame=grid,reliefKey,config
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
  config=settings
  const {enabled,margin,rimWidth,skirtDepth,walnut,highlight,brightness,bevel}=settings
  const mist=enabled&&settings.boundaryStyle==='fog'
  const woodOn=enabled&&!mist
  const key=[settings.shape,margin,rimWidth,bevel].join('/')
  const follow=settings.heightMode==='terrain'
  const top=(follow?-.24:grid.level)+settings.rimElevation
  const base=Math.min(floor,follow?grid.low+top:top)-skirtDepth
  uniforms.elevations.value.set(top,base)
  plate.position.y=base
  if(woodOn&&shape!==key){
   useFrame(settings.shape)
   plate.position.y=base
   const {g,outer}=rimGeometry(frame,settings,floor,surface,grid)
   g.setAttribute('relief',new T.BufferAttribute(new Float32Array(g.attributes.position.count*3),3))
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
  if(woodOn&&reliefKey!==smooth){
   const {position,relief}=lip.geometry.attributes
   if(follow){
    const at=guide(smooth)
    for(let i=0;i<position.count;i++){
     const x=position.getX(i),z=position.getZ(i)
     relief.setXYZ(i,at(x,z),(at(x+1,z)-at(x-1,z))*.5,(at(x,z+1)-at(x,z-1))*.5)
    }
   }else relief.array.fill(0)
   relief.needsUpdate=true
   reliefKey=smooth
  }
  uniforms.stone.value=settings.finish!=='walnut'
  uniforms.walnut.value.set(settings.finish==='slate'?'#64696c':settings.finish==='graphite'?'#34393d':walnut)
  uniforms.grain.value=settings.grain
  uniforms.period.value=rimWidth/settings.grainSpan
  uniforms.satin.value=settings.satin
  uniforms.highlight.value=highlight
  uniforms.brightness.value=brightness
  plate.visible=lip.visible=woodOn
  if(mist&&!mistField)mistField=fogEnvelope(extent)
  const active=mist?mistField:grid
  const switched=u.boardField.value!==(mist?mistField.texture:tex)
  u.boardField.value=mist?mistField.texture:tex
  u.boardBox.value.copy(active.box)
  // X is zoom-dependent; Y is the altitude reference for the whole map.
  u.boardAir.value.y=datum
  const start=Math.max(0,settings.fogStart),end=start+settings.fogWidth
  u.boardMist.value.set(mist?start:0,mist?end:0)
  u.boardSky.value.set(u.winter.value?settings.snowSky:settings.sky)
  // Leave a fully fogged guard before rejecting terrain geometry.
  const cut=mist?end+.5:enabled?margin:-1
  const refresh=switched||u.boardCut.value!==cut
  const redraw=rings.length>1&&woodOn&&refresh
  outline(woodOn?(follow?grid.low-.24:top+.15):-Infinity,redraw?surveyOutline(grid,sample,margin):undefined)
  if(refresh){
   u.boardCut.value=cut
   filter=enabled?box=>active.outside(box,mist?end:cut):undefined
   change(filter,true)
  }else change(filter,false)
 }
 const remove=import.meta.env?.DEV&&controls(canvas,id,defaults,apply)
 if(!remove)apply(defaults)
 return {attach:spatial=>spatial.setBoundary(filter),season(){
  u.boardSky.value.set(u.winter.value?config.snowSky:config.sky)
 },dispose(){
  if(remove)remove()
  if(uniforms.linerField.value!==tex)uniforms.linerField.value.dispose()
  mistField?.texture.dispose()
  tex.dispose()
  wood.dispose()
 }}
}
