import {zoneShader} from './zones.mjs'
import {accessShader} from './access.mjs'
import * as T from 'three'
// Linear RGB matching the neutral #2B2E31 cut edge in both passes.
const charcoal='vec3(.0242,.0273,.0307)'
const vertexShader=`
#ifdef FACADE
 flat out vec4 tower;
#endif
varying float pavement;
varying vec3 wp,shade,wn;
varying vec2 st;
varying float owner,role,originY,partFloor;
flat out float finish;
flat out float deckSlot;
#ifndef GROUND
 #ifdef VEGETATION
  attribute float tone;
  varying float crown;
  attribute vec3 paint;
 #else
  attribute float roadway;
  #ifdef USE_INSTANCING
   attribute vec4 tag;
   attribute vec3 paint;
  #else
   attribute float materialSlot;
   uniform highp sampler2D objectData;
   vec4 readSlot(int n){return texelFetch(objectData,ivec2(n%1024,n/1024),0);}
  #endif
 #endif
#endif
void main(){
 #if !defined(GROUND) && !defined(VEGETATION) && !defined(USE_INSTANCING)
  int offset=int(materialSlot)*2;
  vec4 tag=readSlot(offset);
  vec3 paint=readSlot(offset+1).rgb;
  #ifdef FACADE
   tower=readSlot(int(readSlot(offset+1).a));
  #endif
 #endif
 deckSlot=0.;finish=0.;pavement=0.;vec4 p=vec4(position,1.);
 vec3 n=normal;
 #ifdef USE_INSTANCING
  p=instanceMatrix*p;
  n=transpose(inverse(mat3(instanceMatrix)))*n;
 #endif
 #ifdef GROUND
  owner=0.;role=0.;originY=0.;partFloor=-1.;shade=vec3(1.);
 #else
  #ifdef VEGETATION
   owner=0.;role=0.;originY=0.;partFloor=-1.;shade=paint*tone;crown=position.y;
  #else
   pavement=roadway;owner=tag.x;deckSlot=floor(tag.y*.25);role=floor(tag.y)-deckSlot*4.;finish=fract(tag.y);originY=tag.z;partFloor=tag.w;shade=paint;
  #endif
 #endif
 p=modelMatrix*p;
 n=mat3(modelMatrix)*n;
 st=uv;wp=p.xyz;wn=n/max(length(n),.0001);
 gl_Position=projectionMatrix*viewMatrix*p;
}`
// rear.xy is the outward unit normal in Three world coordinates. Only
// the last 85 cm before the facade are curved, regardless of building size.
const profile=`
uniform vec4 rear;
uniform float cutY,lowY,peel;
const float roll=.85;
float cutHeight(vec2 p){
 float t=clamp(1.+(dot(rear.xy,p)-rear.z)/roll,0.,1.);
 float s=t*t*t*(10.+t*(6.*t-15.));
 return mix(cutY,mix(lowY,cutY,rear.w*s),peel);
}
`
// Same per-fragment wall limits for render, shadow, picking and stencil.
// A zero count restores the original owner without touching batch data.
const shellProfile=`
float shellHeight(int slot,vec3 p,bool support){
 int count=int(texelFetch(storeys,ivec2(slot,0),0).x);
 float limit=1e6;
 for(int j=1;j<=count;j++){
  int id=int(texelFetch(storeys,ivec2(slot+j,0),0).x);
  vec4 wall=texelFetch(storeys,ivec2(id,0),0);
  int zone=sectionZone(wall.w,p);
  if(zone==1)continue;
  float h=id==int(house)&&!(zone==2&&support)?cutHeight(p.xz):wall.x;
  limit=min(limit,h);
 }
 return limit;
}
`
const boardClip=`
 uniform sampler2D boardField;
 uniform vec4 boardBox;
 uniform float boardCut;
 uniform vec2 boardMist;
 uniform vec2 boardAir;
 uniform vec3 boardSky;
 float boardDistance(vec2 p){
  vec2 uv=(vec2(-p.x,p.y)-boardBox.xy)/boardBox.zw;
  return textureLod(boardField,uv,0.).r*25.5;
 }
 // The short surveyed band buries terrain seams. Opaque architecture
 // keeps writing depth across that band, even where its colour is pure sky.
 bool fogEnabled(){return boardMist.y>boardMist.x;}
 vec3 fadeBoundary(vec3 lit,vec3 p,bool shell){
  if(!fogEnabled())return lit;
  float d=boardDistance(p.xz);
  // Zoom and altitude may widen only the outside of the fog band.
  if(d<=boardMist.x)return lit;
  float rise=shell?smoothstep(4.,23.,p.y-boardAir.y):0.;
  float end=min(33.,boardMist.y+rise*mix(16.,12.,boardAir.x));
  float t=smoothstep(boardMist.x,end,d);
  t+=t*(1.-t)*(.15+.40*boardAir.x);
  // Diffuse sky tint in linear light, exactly zero at both endpoints.
  vec3 light=vec3(.22,.27,.32)*(1.-boardSky);
  return mix(lit,boardSky,t)+light*(t*(1.-t));
 }
 bool offBoard(vec2 p){
  return boardCut>=0.&&boardDistance(p)>boardCut;
 }`
const fragmentShader=`
${boardClip}
${zoneShader}
flat in float finish;
#ifdef FACADE
 flat in vec4 tower;
#endif
varying float pavement;
uniform highp sampler2D zoneHeight;
uniform sampler2D extentMask,storeys;
flat in float deckSlot;
${accessShader}
varying vec3 wp,shade,wn;
varying vec2 st;
varying float owner,role,originY,partFloor;
#ifdef VEGETATION
 varying float crown;
 uniform vec3 frost;
#endif
uniform float house,viewFloor,detailY,baseY,winter,below,globalBelow;
uniform vec3 ice,deckColor;
uniform vec3 eye,aim,sun;
uniform vec4 region;
uniform sampler2D apertures;
uniform int apertureCount;
uniform sampler2D groundTex,foot,shadowTex,priorDepth;
uniform float depthMix;
uniform vec4 terrainBox;
vec3 soilTint(vec2 p){
 vec2 uv=(vec2(-p.x,p.y)-terrainBox.xy)/terrainBox.zw;
 vec4 soil=textureLod(groundTex,uv,1.);
 float l=dot(soil.rgb,vec3(.22,.68,.10));
 return vec3(.012,.016,.021)+soil.a*mix(vec3(l),soil.rgb,.38)*mix(.29,.16,winter);
}
uniform mat4 sunVP;
uniform float sunSpan,shadowWeight;
${profile}
${shellProfile}
float floorDistance(vec2 p){
 vec2 t=(vec2(-p.x,p.y)-region.xy)/region.zw;
 if(any(lessThan(t,vec2(0.)))||any(greaterThan(t,vec2(1.))))return 12.;
 return textureLod(foot,t,0.).r*24.-12.;
}
float holeDistance(int j,vec2 p){
 float d=12.;
 if(j<0){
  d=floorDistance(p);
 }else{
  vec4 bounds=texelFetch(storeys,ivec2(j,3),0);
  vec2 uv=(vec2(-p.x,p.y)-bounds.xy)/bounds.zw;
  if(all(greaterThanEqual(uv,vec2(0.)))&&all(lessThanEqual(uv,vec2(1.)))){
   vec4 tile=texelFetch(storeys,ivec2(j,4),0);
   vec2 st=(tile.xy+uv*tile.zw)/vec2(textureSize(apertures,0));
   d=textureLod(apertures,st,0.).r*24.-12.;
  }
 }
 return d;
}
float visibility(vec3 n){
 if(shadowWeight<=0.)return 1.;
 vec3 coord=(sunVP*vec4(wp+n*.024,1.)).xyz*.5+.5;
 if(any(lessThan(coord,vec3(.002)))||any(greaterThan(coord,vec3(.998))))return 1.;
 float sum=0.;
 float ndl=max(.1,abs(dot(n,sun)));
 float slope=sqrt(max(0.,1.-ndl*ndl))/ndl;
 float bias=(.013+sunSpan/2048.*min(2.,1.65*slope))/1100.;
 for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){
  vec2 uv=coord.xy+vec2(float(i),float(j))/2048.;
  float lit=step(coord.z-bias,textureLod(shadowTex,uv,0.).x);
  if(depthMix<1.)lit=mix(step(coord.z-bias,textureLod(priorDepth,uv,0.).x),lit,depthMix);
  sum+=lit;
 }
 float edge=max(abs(coord.x-.5),abs(coord.y-.5));
 return mix(1.,sum/9.,shadowWeight*(1.-smoothstep(.37,.498,edge)));
}
void main(){
 #if defined(GROUND) && !defined(DEPTH) && !defined(PICK)
  gl_FragDepth=gl_FragCoord.z;
 #endif
 #ifdef GROUND
  // A near-vertical survey edge beyond the play line is not a wall. Clip
  // only the terrain in the colour, pick and shadow passes alike.
  vec3 groundFace=cross(dFdx(wp),dFdy(wp));
  if(boardCut>=0.){
   float d=boardDistance(wp.xz);
   if(d>boardCut||(boardMist.y<=boardMist.x&&d>.08&&abs(groundFace.y)<.5*length(groundFace)))discard;
  }
 #else
  if(!fogEnabled()&&offBoard(wp.xz))discard;
 #endif
 // In the light pass the aperture follows the sunlight ray. Turning
 // the viewing camera alone must never change the caster silhouette.
 #ifdef DEPTH
  vec3 lightEye=aim+sun*550.;
  #define eye lightEye
 #endif
 // Keep an instance's original owner and material. The extra cut only
 // opens its local footprint, using the same test in all render passes.
 if(deckSlot>0.){
  vec4 deckLink=texelFetch(storeys,ivec2(int(deckSlot),0),0);
  if(deckLink.w>0.&&wp.y>deckLink.x&&holeDistance(int(texelFetch(storeys,ivec2(int(deckLink.y),2),0).y)-1,wp.xz)<.1&&
     sectionZone(deckLink.w,wp,true)!=2)discard;
 }
 bool selected=house>.5&&abs(owner-house)<.25;
 // Extra active sites (global cuts and nearby tracked buildings).
 vec4 slice=texelFetch(storeys,ivec2(int(owner+.5),0),0);
 bool linked=!selected&&slice.w>0.;
 vec4 building=texelFetch(storeys,ivec2(int(owner+.5),2),0);
 bool basement=building.z<0.;
 int zone=sectionZone(slice.w,wp);
 bool closed=zone==1;
 if(linked&&!closed){
  if(role>1.5|| (role>.5?wp.y>slice.x:(basement?originY>building.x+.001:partFloor>slice.y+.5)))discard;
 }
 vec3 face=normalize(cross(dFdx(wp),dFdy(wp)));
 // Walls use the spare slab-height sentinel plus a stable texture slot.
 float shellLimit=1e6;
 if(partFloor>100000.5)shellLimit=shellHeight(int(round(partFloor-1e5)),wp,abs(face.y)>.65);
 if(wp.y>shellLimit)discard;
 float ceiling=cutY;float exposure=0.;vec2 atFloor=wp.xz;
 // A neighbouring shell can supply the shared deck beneath an open
 // garage. Include the ramp and its below-grade retaining faces. The
 // shell's upper extent must meet this datum, never a higher roadway.
 if(!selected&&!linked&&shellLimit>=1e6){
  for(int j=apertureCount>0?0:-1;j<apertureCount;j++){
   if(j<0&&below<.5)break;
   int id=j<0?0:int(texelFetch(storeys,ivec2(j,2),0).w);
   vec4 hole=texelFetch(storeys,ivec2(id,0),0);
   float datum=j<0?baseY:hole.z;
   float roof=j<0?cutY:hole.x;
   if(j>=0&&wp.y<datum-.12)continue;
   // Large shared slabs can have no building owner. tag.w holds their
   // measured top only for structural floor, road and foundation geometry.
   bool deck=abs(role-1.)<.25&&abs(partFloor-datum)<.035
     &&wp.y<=datum+.035&&(wp.y>=datum-.12||holeDistance(j,wp.xz)<=5.);
   if(globalBelow>.5&&!deck)discard;
   if(!deck){
     // The aperture follows the sight line to the surveyed storey, not
     // a circular screen-space brush. Compare both ends in world metres.
     vec2 ray=(wp.xz-eye.xz)/max(eye.y-wp.y,.05);
     atFloor=wp.xz+ray*(wp.y-datum);
     // Evaluate all surfaces of the same camera ray against the same
     // corridor. Sampling the fragment position itself breaks steep cliffs
     // and makes the front and back of a shell fade at different distances.
     vec2 span=ray*max(0.,min(eye.y,roof)-datum);
     float clearance=min(holeDistance(j,atFloor),holeDistance(j,atFloor-span));
     clearance=min(clearance,holeDistance(j,atFloor-.5*span));
     // At grazing incidence the projected height interval may exceed
     // the width of a narrow stairwell. Refine long rays only.
     if(dot(span,span)>64.){
      for(int k=1;k<8;k++)if(k!=4)
       clearance=min(clearance,holeDistance(j,atFloor-span*(float(k)/8.)));
     }
     if(clearance<=5.){
      #if defined(GROUND) && !defined(DEPTH) && !defined(PICK)
       // Reuse the terrain pass as a far-depth backdrop for every hole.
       // No full-screen quad per basement, no extra picking or shadow surface.
       if(j>=0){
        gl_FragDepth=1.;
        gl_FragColor=vec4(fadeBoundary(soilTint(atFloor),vec3(atFloor.x,datum,atFloor.y),false),1.);
        #include <colorspace_fragment>
        return;
       }
      #endif
      discard;
     }
     exposure=max(exposure,1.-smoothstep(5.,10.,clearance));
   }
  }
 }
 #if !defined(GROUND) && !defined(VEGETATION)
  // An unrelated facade (including an unowned shell) can sit between
  // the eye and a selected room. Intersect the viewing ray with that
  // room's storey, preserving the supporting deck and the far scenery.
  if(house>.5&&!selected&&!linked&&shellLimit>=1e6&&below<.5&&wp.y>lowY&&eye.y>wp.y+.001&&
     (role>.5||originY>cutY)){
   // A slab just centimetres from the lens magnifies a room-sized
   // opening into a tunnel. Clear the near field above the whole
   // storey; the relief tapers to the measured silhouette at cutY.
   float nearEye=smoothstep(.0,.65,(wp.y-cutY)/max(.01,eye.y-cutY))
                *(1.-smoothstep(.35,.85,length(wp-eye)/max(1.,length(aim-eye))))
                *(1.-smoothstep(1.,5.,floorDistance(aim.xz)));
   if(nearEye>=1.)discard;
   float pad=mix(1.25,11.75,nearEye);
   vec2 slope=(wp.xz-eye.xz)/(eye.y-wp.y);
   vec2 hit=wp.xz+slope*(wp.y-baseY);
   vec2 span=slope*(min(cutY,wp.y)-baseY);
   if(min(floorDistance(hit),floorDistance(hit-.5*span))<pad||
      floorDistance(hit-span)<pad)discard;
  }
 #endif
 #ifdef GROUND
  vec4 base=texture2D(groundTex,st);
  if(base.a<.45)base=vec4(.054,.061,.062,1.);
 #else
  if(selected&&!closed){
   if(role>1.5)discard;
   // Underground survey steps can lie inside the height of a single truck.
   // Filter by the object base, never slice props at a survey step.
   if(role<.5){
    if(below>.5){
     if(originY>detailY+.001)discard;
    }else if(partFloor>viewFloor+.5)discard;
   }else{
    // Raised walkable slabs use the surveyed support band, not the
    // lowered wall rim. Shared by colour, shadow and ID passes.
    ceiling=cutHeight(wp.xz);
    if(pavement>4.5&&abs(originY-baseY)<.05)ceiling=max(ceiling,min(cutY,detailY));
    if(zone==2&&abs(face.y)>.65)ceiling=cutY;
    // Keep continuous ramp decks and their medians below the real cut plane.
    // The stepped survey rim is for walls, not load-bearing surfaces.
    if(below>.5&&partFloor<1e4&&abs(face.y)>.75)ceiling=cutY;
    if(wp.y>ceiling)discard;
   }
  }
 #endif
 float alpha=1.;
 #ifdef FACADE
  // Flat, shared across every triangle of the roof, glazing and shell.
  if(wp.y>tower.w)alpha=tower.x;
  #ifdef FADE_PASS
   if(alpha<=0.||alpha>=1.)discard;
  #elif defined(PICK)
   if(alpha<.5)discard;
  #else
   if(alpha<1.)discard;
  #endif
  #ifdef SHELL_DEPTH
   gl_FragColor=vec4(0.);
   return;
  #endif
 #endif
 #if defined(PICK)
  if(fogEnabled()&&offBoard(wp.xz)){gl_FragColor=vec4(0.);return;}
  float z=clamp(floor(4096.*log2(1.+1./gl_FragCoord.w)+.5),1.,65535.);
    gl_FragColor=vec4(mod(owner,256.),floor(owner/256.),mod(z,256.),floor(z/256.))/255.;
 #elif defined(DEPTH)
  gl_FragColor=vec4(1.);
 #else
  bool interior=false;
  if(owner>.5&&slice.w>0.&&!closed){
   vec4 paintMask=texelFetch(storeys,ivec2(int(owner+.5),1),0);
   int surface=pavement>3.5?0:int(pavement+.5);
   interior=paintMask[surface]>.5;
   if(interior&&surface==1)interior=basement&&holeDistance(int(building.y)-1,wp.xz)<.1;
  }
  vec3 n=face;
  if(length(wn)>.5)n=normalize(mix(face,faceforward(normalize(wn),-face,normalize(wn)),.12));
  #ifdef GROUND
   vec3 albedo=base.rgb;
   n=normalize(wn);
   float contour=abs(fract(wp.y*.5)-.5);
   albedo*=.94+.06*smoothstep(.0,.025+fwidth(wp.y),contour);
  #else
   vec3 albedo=shade;
   // A roof can double as the walkable slab of the next floor.
   if(interior&&selected&&abs(pavement-4.)<.25&&abs(wp.y-baseY)<.15&&abs(face.y)>.97)albedo=deckColor;
   if(winter>.5){
    #ifdef VEGETATION
    float snow=smoothstep(.72,.996,crown)*mix(.48,1.,smoothstep(.04,.65,n.y));
    albedo=mix(frost*clamp(length(shade)*4.8,.68,1.16),vec3(.55,.65,.69),snow*.66);
    #else
    float l=dot(shade,vec3(.24,.64,.12));
    albedo=mix(shade,vec3(.83,.97,1.14)*l,.59);
    bool indoorDeck=interior&&role>.5&&(abs(wp.y-(selected?baseY:slice.z))<.35||(pavement>4.5&&abs(originY-(selected?baseY:slice.z))<.05))&&abs(face.y)>.8;
    if(indoorDeck)albedo=mix(vec3(.069,.080,.098),vec3(.085,.091,.102),float(basement));
    else albedo=mix(albedo,vec3(.60,.69,.75),smoothstep(.74,.97,n.y)*.68);
    #endif
   }
  #endif
  float direct=max(0.,dot(n,sun));
  float light=.53+.18*n.y+.59*direct*visibility(n);
  vec3 lit=albedo*light*mix(vec3(1.055,1.,.935),vec3(.97,1.,1.04),winter);
  #ifndef GROUND
   // Coplanar road tiles have identical paint but can disagree on winding.
   // Their upward-facing side must not alternate between shell and cavity light.
   if(!gl_FrontFacing&&!(pavement==1.&&face.y>.85))lit*=.72;
   if(selected&&!closed&&role>.5){
    float edge=1.-smoothstep(.045,.066+min(.09,fwidth(wp.y)),abs(wp.y-ceiling));
    lit=mix(lit,albedo*.82,edge);
   }
  #endif
  // Preserve the outdoor palette until a floor is actually cut.
  if(house>.5||interior){
   if(interior){
    float rise=wp.y-(selected?baseY:slice.z);
    if(rise<-.7&&abs(face.y)>.8)lit*=.847;
    if(finish==.125)lit=vec3(.82,.504,.098)*(.68+.40*light);
    else if(finish==.375){
     float gray=dot(lit,vec3(.26,.62,.12));
     lit=mix(vec3(.338,.332,.308),vec3(gray),.42)*(.8+.2*light);
    }else if(role>.5){
     if(abs(wp.y-(selected?ceiling:slice.x))<.06&&abs(face.y)>.67)lit=${charcoal};
     else if(abs(face.y)>.8&&(abs(rise)<.28||(basement&&abs(pavement-1.)<.25&&rise>=-.28)))
      lit=mix(lit,vec3(.554,.536,.49)*(.86+.14*light),.87);
     else if(finish==.25||abs(face.y)<.5)lit=mix(lit,vec3(.204,.225,.237)*light,.65);
    }
   }else if((abs(face.y)>.57||pavement>.5)&&wp.y<cutY+1.)lit*=vec3(.55,.595,.65);
   if(interior&&lit.g>lit.r+.008&&lit.g>lit.b+.045)
    lit=mix(lit,vec3(.217,.229,.235)*light,.47);
  }
  if(closed)lit*=.58;
  // Unverified floor patches remain selectable and do not block the room.
  if(zone==3&&abs(face.y)>.65)lit=mix(lit,vec3(.025,.034,.039),.82);
  if(winter>.5&&abs(pavement-2.)<.25)lit=ice;
  #ifdef GROUND
   bool drape=true;
  #else
   bool drape=(abs(pavement-1.)<.25||abs(pavement-3.)<.25)&&abs(face.y)>.56;
  #endif
  if(boardCut<0.){
   // Dim scenery beyond the surveyed extent too. UV clamp must not extend the last valid texel.
   vec2 uv=(vec2(-wp.x,wp.z)-terrainBox.xy)/terrainBox.zw;
   float coverage=texture2D(extentMask,uv).r;
   if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))coverage=0.;
   float hatch=smoothstep(.38,.46,abs(fract((gl_FragCoord.x-gl_FragCoord.y)/13.)-.5));
   lit=mix(vec3(.006,.009,.012)+min(lit,vec3(.32))*(.013-.009*hatch),
           lit*mix(.72,1.,smoothstep(.77,.98,coverage)),smoothstep(.02,.23,coverage));
  }
  #ifndef VEGETATION
   if(zoneSize>0&&!closed){
    vec4 receiver=vec4(-4096.,-4096.,-4096.,-1.);
    bool eligible=true,floorContact=false;
    #ifndef GROUND
     float floorY=selected?baseY:slice.z;
     bool cut=selected||linked;
     bool level=cut&&wp.y>=floorY-.35;
     bool deck=face.y>.45&&(pavement>4.5||finish==.125||
       (role==1.&&pavement==0.&&finish==0.&&abs(wp.y-originY)<.42));
     // Give low relief the same ink as its support, including the sides
     // of ballast, sleepers, kerbs and sandbags. Exclude roofs and walls.
     bool relief=role<1.5&&pavement==0.&&finish!=.25&&
       (role<.5||partFloor<1e4)&&face.y>-.25;
     eligible=(!cut||level)&&(drape||deck||relief);
     if(eligible){
      vec2 uv=(vec2(-wp.x,wp.z)-terrainBox.xy)/terrainBox.zw;
      if(all(greaterThanEqual(uv,vec2(0.)))&&all(lessThanEqual(uv,vec2(1.))))
       receiver.xy=textureLod(zoneHeight,uv,0.).rg;
      if(level)receiver.z=floorY;
      else if(owner>.5&&pavement>4.5)receiver.z=originY;
      receiver.w=relief&&!deck?2.:1.;
      floorContact=deck&&level&&abs(wp.y-floorY)<.2;
     }
    #endif
    if(eligible)lit=zoneInk(lit,wp,receiver,floorContact);
   }
  #endif
  if(exposure>0.)lit=mix(lit,soilTint(atFloor),exposure);
  gl_FragColor=vec4(fadeBoundary(lit,wp,!drape&&role>.5),alpha);
  #include <colorspace_fragment>
 #endif
}`
// Increasing tiers suppress only the corresponding small prop casters.
export function shadowTier(range,previous=0){
 if(range>250||previous===2&&range>=232)return 2
 return range>198||previous>0&&range>=177?1:0
}
export function shaders(){
 const target=()=>new T.WebGLRenderTarget(2048,2048,{format:T.RedFormat,depthTexture:new T.DepthTexture(2048,2048),minFilter:T.NearestFilter,magFilter:T.NearestFilter})
 let shadow=target(),spare
 const u=Object.fromEntries(Object.entries({house:0,viewFloor:0,cutY:999,baseY:0,winter:0,globalBelow:0,below:0,peel:1,rear:new T.Vector4(0,1,0,0),lowY:.68,detailY:999,
  ice:new T.Color('#2C4454'),deckColor:new T.Color('#a09788'),frost:new T.Color('#384A4B'),eye:new T.Vector3(),aim:new T.Vector3(),sun:new T.Vector3(-.49,.84,.32).normalize(),region:new T.Vector4(),
  apertureCount:0,apertures:null,zoneData:null,zoneSize:0,objectData:null,extentMask:null,accessTable:null,storeys:null,zoneGrid:new T.Vector4(),zoneRim:new T.Vector4(),zoneScreen:null,zoneHeight:null,foot:null,groundTex:null,shadowTex:shadow.depthTexture,priorDepth:shadow.depthTexture,depthMix:1,sunVP:new T.Matrix4(),sunSpan:0,shadowWeight:0}).map(([k,value])=>[k,{value}]))
 // Only draw into untouched background pixels. The projected summer/winter
 // ground remains a muted reference, never a new floor, shadow or pick target.
 u.boardBox={value:new T.Vector4()}
 u.boardCut={value:-1}
 u.boardMist={value:new T.Vector2()}
 u.boardAir={value:new T.Vector2()}
 u.boardSky={value:new T.Color('#11171b')}
 u.boardField={value:null}
 u.terrainBox={value:new T.Vector4()}
 const context=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
  uniforms:u,side:T.DoubleSide,depthWrite:false,
  vertexShader:`
   varying vec3 ray;
   void main(){
    ray=(vec4(position.x/projectionMatrix[0][0],position.y/projectionMatrix[1][1],-1.,0.)*viewMatrix).xyz;
    gl_Position=vec4(position.xy,1.,1.);
   }`,
  fragmentShader:`
   ${boardClip}
   varying vec3 ray;
   uniform sampler2D groundTex;
   uniform float baseY;
   uniform float winter;
   uniform vec4 terrainBox;
vec3 soilTint(vec2 p){
 vec2 uv=(vec2(-p.x,p.y)-terrainBox.xy)/terrainBox.zw;
 vec4 soil=textureLod(groundTex,uv,1.);
 float l=dot(soil.rgb,vec3(.22,.68,.10));
 return vec3(.012,.016,.021)+soil.a*mix(vec3(l),soil.rgb,.38)*mix(.29,.16,winter);
}
   void main(){
    vec2 at=cameraPosition.xz+ray.xz*(cameraPosition.y-baseY)/max(.001,-ray.y);
    if(offBoard(at))discard;
    gl_FragColor=vec4(fadeBoundary(soilTint(at),vec3(at.x,baseY,at.y),false),1.);
    #include <colorspace_fragment>
   }`
 }))
 context.frustumCulled=false
 context.renderOrder=1000
 context.visible=false
 const make=(defines,opts={})=>new T.ShaderMaterial({uniforms:u,defines,side:T.DoubleSide,vertexShader,fragmentShader,...opts})
 const solid=make({}),ground=make({GROUND:1},{polygonOffset:true,polygonOffsetFactor:2,polygonOffsetUnits:4})
 const facadeBase=make({FACADE:1}),idFacade=make({FACADE:1,PICK:1})
 // Three sorts opaque groups by material ID within renderOrder 1001:
 // all solid bases, then all depth shells, then the transparent queue.
 // Consume stencil on the first colour hit so coplanar duplicates blend once.
 const shell={depthTest:true,stencilWrite:true,stencilRef:1,stencilFuncMask:1,stencilWriteMask:1}
 const facadeDepth=make({FACADE:1,FADE_PASS:1,SHELL_DEPTH:1},{
  ...shell,colorWrite:false,depthWrite:true,stencilFunc:T.AlwaysStencilFunc,stencilZPass:T.ReplaceStencilOp})
 const facade=make({FACADE:1,FADE_PASS:1},{
  ...shell,transparent:true,depthWrite:false,depthFunc:T.EqualDepth,forceSinglePass:true,
  stencilFunc:T.EqualStencilFunc,stencilZPass:T.ZeroStencilOp})
 const plants=make({VEGETATION:1},{side:T.FrontSide})
 const depth=make({DEPTH:1},{colorWrite:false}),camera=new T.OrthographicCamera(-360,360,360,-360,.1,1100.1)
 const depthGround=make({DEPTH:1,GROUND:1},{colorWrite:false})
 const depthPlants=make({DEPTH:1,VEGETATION:1},{colorWrite:false,side:T.FrontSide})
 const center=new T.Vector3()
 let radius=0,tier=0,transition=-Infinity
 function shadows(renderer,scene,aim,range,select,dirty=false,time=performance.now()/1000){
  u.shadowWeight.value=1-T.MathUtils.smoothstep(range,145,300)
  const next=shadowTier(range,tier)
  if(!u.shadowWeight.value){radius=0;tier=next;transition=-Infinity;return false}
  const span=Math.min(90,Math.max(38,range*.87))
  // Keep the same texel grid until the inner guard band is exhausted.
  // Reserve 8% around the usable footprint for translation and zoom.
  const shift=center.distanceTo(aim)
  const recenter=!radius||shift+span>radius||shift>radius*.07||span<radius*.81
  if(recenter||dirty||next!==tier){
   const blend=!dirty&&next!==tier&&radius>0&&shift<radius*.07&&Math.abs(span-radius/1.08)<radius*.16
   if(recenter&&!blend){
    center.copy(aim);radius=span*1.08
    camera.left=camera.bottom=-radius;camera.right=camera.top=radius
    camera.position.copy(center).addScaledVector(u.sun.value,550)
    camera.lookAt(center);camera.updateProjectionMatrix();camera.updateMatrixWorld()
    u.sunVP.value.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
    u.sunSpan.value=radius*2
   }
   transition=blend?time:-Infinity
   if(blend){
    const old=shadow
    shadow=spare??target()
    spare=old
   }
   tier=next
   select?.(camera,tier)
   renderer.setRenderTarget(shadow)
   try{renderer.render(scene,camera)}finally{renderer.setRenderTarget(null)}
   u.shadowTex.value=shadow.depthTexture
  }
  const mix=T.MathUtils.smoothstep(time-transition,0,.32)
  u.depthMix.value=mix
  u.priorDepth.value=mix<1?spare.depthTexture:shadow.depthTexture
  return mix<1
 }
 camera.layers.set(1)
 const pickTarget=new T.WebGLRenderTarget(1,1,{stencilBuffer:true}),pixel=new Uint8Array(4)
 const idMat=make({PICK:1}),idGround=make({PICK:1,GROUND:1})
 function pick(renderer,scene,cam,x,y){
  const {clientWidth:innerWidth,clientHeight:innerHeight}=renderer.domElement
  const other=cam.clone()
  other.setViewOffset(innerWidth,innerHeight,Math.floor(x),Math.floor(y),1,1)
  const restore=scene.children.map(o=>[o,o.material,o.visible])
  for(const [o,m] of restore){
   if(o.userData.sectionPass){if(o.userData.pick)o.material=o.userData.pick;continue}
   if(o===context||o.userData.vegetation||o.userData.plinth)o.visible=false
   else if(o.userData.facade)o.material=idFacade
   else o.material=m===ground?idGround:idMat
  }
  const background=scene.background;scene.background=null;const clear=renderer.getClearColor(new T.Color()),alpha=renderer.getClearAlpha();renderer.setClearColor(0,0)
  renderer.setRenderTarget(pickTarget);renderer.render(scene,other)
  renderer.readRenderTargetPixels(pickTarget,0,0,1,1,pixel)
  renderer.setRenderTarget(null);scene.background=background;renderer.setClearColor(clear,alpha)
  for(const [o,m,v] of restore){o.material=m;o.visible=v}
  return {id:pixel[0]+pixel[1]*256,depth:2**((pixel[2]+pixel[3]*256)/4096)-1}
 }
 function dispose(materials=new Set()){
  shadow.dispose();spare?.dispose();pickTarget.dispose()
  for(const m of [depth,depthGround,depthPlants,idMat,idGround,idFacade,facadeBase,facadeDepth,facade,plants,solid,ground])materials.add(m)
  for(const m of materials)m.dispose()
 }
 return {dispose,u,depth,depthGround,depthPlants,context,ground,solid,facade,facadeBase,facadeDepth,plants,shadows,pick}
}
// A ruled surface: along the facade the height is constant. Spend all
// subdivisions across the bend instead of sampling empty space on a square grid.
function capGrid(){
 const vertices=[],triangles=[]
 const steps=96
 for(let i=-1;i<=steps+1;i++){
  const n=vertices.length/3,t=i<0?-1:i>steps?2:i/steps
  vertices.push(-1,0,t,1,0,t)
  if(n)triangles.push(n-2,n-1,n,n,n-1,n+1)
 }
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
 return g.setIndex(triangles)
}
const sectionVS=`
 #ifdef SHARED_WALL
  uniform float house;
  uniform int wallSlot;
  uniform sampler2D storeys;
  ${accessShader}
 #endif

 varying vec3 wp;
 ${profile}
 #ifdef SHARED_WALL
  ${shellProfile}
 #endif
 void main(){
  #ifdef COUNT
   wp=(modelMatrix*vec4(position,1.)).xyz;
  #else
   vec2 c=modelMatrix[3].xz;
   vec2 across=vec2(-rear.y,rear.x);
   float span=length(modelMatrix[0].xyz);
   float line=rear.z+(position.z-1.)*roll;
   if(position.z<0.)line=min(line,dot(c,rear.xy)-span);
   if(position.z>1.)line=max(line,dot(c,rear.xy)+span);
   wp.xz=across*(dot(c,across)+span*position.x)+rear.xy*line;
   wp.y=cutHeight(wp.xz);
   #ifdef SHARED_WALL
    wp.y=min(1e5,shellHeight(wallSlot,wp,false));
   #endif
  #endif
  gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.);
 }`
const sectionFS=`
 ${boardClip}
 varying vec3 wp;
 uniform float house;
 uniform sampler2D storeys;
 ${accessShader}
 ${profile}
 #ifdef SHARED_WALL
  uniform int wallSlot;
  ${shellProfile}
 #endif
 void main(){
  #ifdef COUNT
   #ifdef SHARED_WALL
    vec3 face=normalize(cross(dFdx(wp),dFdy(wp)));
    if(wp.y>shellHeight(wallSlot,wp,abs(face.y)>.65))discard;
   #else
    if(wp.y>cutHeight(wp.xz))discard;
   #endif
   gl_FragColor=vec4(0.);
  #else
   if(!fogEnabled()&&offBoard(wp.xz))discard;
   #ifdef SHARED_WALL
    if(shellHeight(wallSlot,wp,false)>=1e6)discard;
   #else
    if(sectionZone(texelFetch(storeys,ivec2(int(house),0),0).w,wp)==1)discard;
   #endif
   #ifdef PICK
    if(fogEnabled()&&offBoard(wp.xz)){gl_FragColor=vec4(0.);return;}
    float z=clamp(floor(4096.*log2(1.+1./gl_FragCoord.w)+.5),1.,65535.);
    gl_FragColor=vec4(mod(house,256.),floor(house/256.),mod(z,256.),floor(z/256.))/255.;
   #else
    gl_FragColor=vec4(fadeBoundary(${charcoal},wp,true),1.);
    #include <colorspace_fragment>
   #endif
  #endif
 }`

export function sectionPass(uniforms,order=0,slot=0){
 if(slot)uniforms={...uniforms,wallSlot:{value:slot}}
 function material(defines,params){
  if(slot)defines.SHARED_WALL=1
  return new T.ShaderMaterial({vertexShader:sectionVS,fragmentShader:sectionFS,
   uniforms,defines,stencilWrite:true,...params})
 }
 const count=(side,op)=>material({COUNT:1},{
  colorWrite:false,depthTest:false,depthWrite:false,side,
  stencilFunc:T.AlwaysStencilFunc,stencilFail:op,stencilZFail:op,stencilZPass:op})
 const fill=pick=>material({...pick?{PICK:1}:{}},{
  side:T.DoubleSide,depthWrite:true,depthTest:true,polygonOffset:true,polygonOffsetUnits:-1,stencilFunc:T.NotEqualStencilFunc,stencilRef:0,
  stencilFail:T.ZeroStencilOp,stencilZFail:T.ZeroStencilOp,stencilZPass:T.ZeroStencilOp})
 const empty=new T.BufferGeometry()
 const back=new T.Mesh(empty,count(T.BackSide,T.IncrementWrapStencilOp))
 const front=new T.Mesh(empty,count(T.FrontSide,T.DecrementWrapStencilOp))
 const cap=new T.Mesh(capGrid(),fill(false))
 cap.userData.pick=fill(true)
 cap.onAfterRender=r=>r.clearStencil()
 const nodes=[back,front,cap]
 nodes.forEach((o,i)=>{
  o.userData.sectionPass=true;o.visible=false;o.frustumCulled=false
  o.renderOrder=10+order*3+i
 })
 return {nodes,update(g,y){
  const show=!!g
  for(const o of nodes)o.visible=show
  front.geometry=back.geometry=g??empty
  if(!show)return
  if(!g.boundingBox)g.computeBoundingBox()
  const {min:a,max:b}=g.boundingBox
  cap.scale.setScalar(Math.hypot(b.x-a.x,b.z-a.z)*.5+1)
  cap.position.set((a.x+b.x)*.5,y,(a.z+b.z)*.5)
 }}
}
