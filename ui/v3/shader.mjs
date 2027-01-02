import {supportGLSL} from './local-support.mjs'
import {zoneShader} from './zones.mjs'
import {accessShader} from './access.mjs'
import * as T from 'three'
// Linear RGB matching the neutral #2B2E31 cut edge in both passes.
const charcoal='vec3(.0242,.0273,.0307)'
const vertexShader=`
#ifdef FACADE
 flat out vec4 tower;
#endif
flat out float pavement;
varying vec3 wp,shade,wn;
varying vec2 st;
varying float owner,role,originY,partFloor;
flat out float finish,part;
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
 deckSlot=0.;finish=0.;part=0.;pavement=0.;vec4 p=vec4(position,1.);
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
   pavement=roadway;owner=tag.x;deckSlot=floor(tag.y*.25);role=floor(tag.y)-deckSlot*4.;finish=floor(fract(tag.y)*8.)*.125;part=fract(tag.y*8.)*8.;originY=tag.z;partFloor=tag.w;shade=paint;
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
float profileHeight(vec2 p,float bottom,float top){
 float t=clamp(1.+(dot(rear.xy,p)-rear.z)/roll,0.,1.);
 float s=t*t*t*(10.+t*(6.*t-15.));
 return mix(top,mix(bottom,top,rear.w*s),peel);
}
float cutHeight(vec2 p){
 return profileHeight(p,lowY,cutY);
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
// Metres outside the survey. Stay inside the existing 34 m distance field.
export const waterFog={start:10,end:28}
const boardClip=`
 uniform sampler2D boardField,boardBank;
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
 float coastalWeight(vec2 p){
  vec2 uv=(vec2(-p.x,p.y)-boardBox.xy)/boardBox.zw;
  return smoothstep(.08,.92,textureLod(boardBank,uv,0.).r);
 }
 vec3 fadeBoundary(vec3 lit,vec3 p,bool shell,bool water){
  if(!fogEnabled())return lit;
  float d=boardDistance(p.xz);
  if(d<=boardMist.x)return lit;
  // A rock above the water still writes opaque depth. Fade both at the
  // same world position so the sky cannot silhouette the nearer surface.
  float contact=d<${waterFog.end.toFixed(1)}?coastalWeight(p.xz):0.;
  float fade=smoothstep(${waterFog.start.toFixed(1)},${waterFog.end.toFixed(1)},d);
  vec3 shore=mix(lit,boardSky,fade);
  if(contact>=1.)return shore;
  if(water)return mix(mix(lit,boardSky,smoothstep(boardMist.x,boardMist.y,d)),shore,contact);
  float rise=shell?smoothstep(4.,23.,p.y-boardAir.y):0.;
  float end=min(33.,boardMist.y+rise*mix(16.,12.,boardAir.x));
  float t=smoothstep(boardMist.x,end,d);
  t+=t*(1.-t)*(.15+.40*boardAir.x);
  // Diffuse sky tint in linear light, exactly zero at both endpoints.
  vec3 light=vec3(.22,.27,.32)*(1.-boardSky);
  return mix(mix(lit,boardSky,t)+light*(t*(1.-t)),shore,contact);
 }
 bool offBoard(vec2 p){
  return boardCut>=0.&&boardDistance(p)>boardCut;
 }`
// Each aperture refers to exactly one selected storey. The signed field
// includes 13 m of padding; skip distant tiles before any filtered fetch.
const windowGLSL=`
${supportGLSL}
uniform int focusSupport;
uniform sampler2D apertures;
uniform int apertureCount;
vec2 apertureSample(int j,vec2 p,vec4 bounds){
 vec2 uv=(vec2(-p.x,p.y)-bounds.xy)/bounds.zw;
 if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))return vec2(12.,0.);
 vec4 tile=texelFetch(storeys,ivec2(j,4),0);
 vec2 sampleRG=textureLod(apertures,(tile.xy+uv*tile.zw)/vec2(textureSize(apertures,0)),0.).rg;
 float d=(sampleRG.r-.5)*2.55;
 // The green coverage channel marks protected courtyards. Intersect
 // with their edge rather than dilating the opening into an island.
 if(sampleRG.g>0.)d=max(d,(sampleRG.g-.5)*bounds.z/tile.z);
 return vec2(d,sampleRG.g);
}
float apertureDistance(int j,vec2 p,vec4 bounds){
 return apertureSample(j,p,bounds).x;
}
float holeDistance(int j,vec2 p){
 return apertureDistance(j,p,texelFetch(storeys,ivec2(j,3),0));
}
// Measure both the vertical opening and the sight line through the same
// projected outline. All passes use its zero crossing, including picking.
int windowAt(vec3 p,vec3 observer,bool terrain,out float edge,int exempt){
 edge=1.275;
 int opening=-1;
 for(int j=0;j<apertureCount;j++){
  if(j==exempt)continue;
  vec4 box=texelFetch(storeys,ivec2(j,3),0);
  vec2 lo=vec2(-box.x-box.z,box.y);
  if(any(lessThan(p.xz,lo))||any(greaterThan(p.xz,lo+box.zw)))continue;
  vec4 hole=texelFetch(storeys,ivec2(j,5),0);
  vec4 field=texelFetch(storeys,ivec2(j,6),0);
  if(field.y>0.){
   if(p.y<=field.z)continue;
   vec4 band;
   if(supportAt(int(field.y),vec3(-p.x,p.yz),band)){
    hole.x=min(band.y,band.z);
    hole.z=band.x;
   }
  }
  if(p.y<=hole.x)continue;
  vec2 hit=apertureSample(j,p.xz,box);
  float d=hit.x;
  if(hit.y>.5){edge=min(edge,d);continue;}
  if(d>-.2&&observer.y>p.y&&(terrain||hole.y>.5)){
   vec2 ray=(p.xz-observer.xz)/max(observer.y-p.y,.05);
   vec2 a=p.xz+ray*(p.y-hole.z);
   if(hole.y>.5){
    // Every intervening slab follows the same ray up to the 1F entry.
    int id=int(texelFetch(storeys,ivec2(j,2),0).w);
    float entry=texelFetch(storeys,ivec2(id,0),0).z;
    vec2 end=p.xz+ray*min(0.,p.y-entry);
    d=min(d,apertureDistance(j,a,box));
    if(p.y<entry)d=min(d,apertureDistance(j,end,box));
    if(dot(end-a,end-a)>4.)d=min(d,apertureDistance(j,(a+end)*.5,box));
   }else{
    vec2 span=ray*max(0.,hole.x-hole.z);
    vec2 start=apertureSample(j,a,box);
    if(start.y<=.5){
     d=min(d,start.x);
     d=min(d,apertureDistance(j,a-span,box));
     d=min(d,apertureDistance(j,a-.5*span,box));
     if(dot(span,span)>64.)for(int k=1;k<8;k++)if(k!=4)
      d=min(d,apertureDistance(j,a-span*(float(k)/8.),box));
    }
   }
  }
  if(d<edge){
   edge=d;
   if(d<=0.)opening=j;
   if(d<-.2)break;
  }
 }
 return opening;
}
int windowAt(vec3 p,vec3 observer,bool terrain,out float edge){
 return windowAt(p,observer,terrain,edge,-1);
}
`
const fragmentShader=`
${boardClip}
${zoneShader}
flat in float finish,part;
#ifdef FACADE
 flat in vec4 tower;
#endif
flat in float pavement;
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
uniform float house,viewFloor,detailY,baseY,winter,below;
uniform vec3 ice,deckColor;
uniform vec3 eye,aim,sun;
uniform vec4 region;
${windowGLSL}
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

bool inDeck(int id,vec2 p){
 int j=int(texelFetch(storeys,ivec2(id,2),0).y)-1;
 return (j<0?floorDistance(p):holeDistance(j,p))<.1;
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
  // Extend only visible coastal relief. Pick and shadow retain the dry cut.
  vec3 groundFace=cross(dFdx(wp),dFdy(wp));
  if(boardCut>=0.){
   float d=boardDistance(wp.xz);
   if(d>boardCut){
    #if defined(PICK) || defined(DEPTH)
     discard;
    #else
     if(!fogEnabled()||d>=${waterFog.end.toFixed(1)}||coastalWeight(wp.xz)<=0.)discard;
    #endif
   }
   if(!fogEnabled()&&d>.08&&abs(groundFace.y)<.5*length(groundFace))discard;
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
 vec3 face=normalize(cross(dFdx(wp),dFdy(wp)));
 int id=int(owner+.5);
 vec4 building=texelFetch(storeys,ivec2(id,2),0);
 vec4 fields=texelFetch(storeys,ivec2(id,6),0);
 bool raised=false;
 #if !defined(GROUND) && !defined(VEGETATION)
  // Only the selected owner's landing or open volume can relax a cut.
  // Never exempt a road, a ceiling, or the underside of a bridge.
  if(fields.w>0.&&part>0.){
   // A stair mesh can include a full-height stairwell wall. Its vertical
   // faces stay on the ordinary peel profile, just like any other wall.
   int allow=part==2.||(part<=3.&&face.y>.55)?1:
             (part>=3.&&abs(face.y)<.45?2:0);
   vec4 span;
   if(allow!=0&&fieldAt(int(fields.w),vec3(-wp.x,wp.yz),allow,span)){
    int j=int(building.y)-1;
    // The next flight's underside may dip below the landing by one
    // slab thickness. Keep the landing itself (part 2) independently.
    raised=(part!=1.||originY<span.z-.32)&&(j<0||holeDistance(j,wp.xz)<=0.);
    // A merged shaft can cross many local landings. Its endpoint is
    // an absolute bound, never permission to draw the roof or a higher
    // flight through this segment's measured headroom.
    if(raised&&allow==1&&fields.x>0.){
     vec4 deck;
     bool found=supportAt(int(fields.x),vec3(-wp.x,wp.yz),deck);
     raised=found&&wp.y<=deck.y;
    }
    // Foreground relief follows the viewer-facing side of the plan.
    // Keep the treads whole in plan view. At low pitch yield the near
    // end when its projection would cross the centre of the room.
    if(raised&&peel>0.&&abs(owner-house)<.25){
     vec2 dir=eye.xz-aim.xz;
     float d=length(dir);
     float front=dot(wp.xz-aim.xz,dir)/max(.001,d);
     if(allow==2){
      // In an off-centre atrium the near wall may be behind the camera
      // target. Test the volume behind the wall, in the same owner field.
      vec4 beyond;
      vec2 q=wp.xz-dir*(.45/max(.001,d));
      raised=front<=0.&&(part==4.||!fieldAt(int(fields.w),vec3(-q.x,wp.y,q.y),2,beyond));
     }
     else if(d>eye.y-aim.y&&front>.5)
      raised=wp.y<=aim.y+front*(eye.y-aim.y)/d;
    }
   }
  }
 #endif
 float edge;
 int opening=windowAt(wp,eye,owner<.5||pavement==1.,edge,raised?int(building.y)-1:-1);
 // Evaluate derivatives after the union, never in divergent ray branches.
 // Only a single screen pixel straddles the edge. Keep exact depth/ID cuts.
 #ifdef ALPHA_TO_COVERAGE
  float width=clamp(fwidth(edge),.0001,.4);
  float cutCoverage=clamp(.5+edge/width,0.,1.);
  if(opening>=0&&cutCoverage<=0.){
 #else
  if(opening>=0){
 #endif
  #if defined(GROUND) && !defined(DEPTH) && !defined(PICK)
   float datum=texelFetch(storeys,ivec2(opening,5),0).z;
   gl_FragDepth=1.;
   gl_FragColor=vec4(fadeBoundary(soilTint(wp.xz),vec3(wp.x,datum,wp.z),false,false),1.);
   #include <colorspace_fragment>
   return;
  #else
   discard;
  #endif
 }
 // Keep an instance's original owner and material. The extra cut only
 // opens its local footprint, using the same test in all render passes.
 if(deckSlot>0.){
  vec4 deckLink=texelFetch(storeys,ivec2(int(deckSlot),0),0);
  if(deckLink.w>0.&&wp.y>deckLink.x&&inDeck(int(deckLink.y),wp.xz)&&
     sectionZone(deckLink.w,wp,true)!=2)discard;
 }
 bool selected=house>.5&&abs(owner-house)<.25;
 // Extra active sites (remembered floors and nearby tracked buildings).
 vec4 slice=texelFetch(storeys,ivec2(int(owner+.5),0),0);
 bool basement=building.z<0.;
 if(building.y>0.){
  int j=int(building.y)-1;
  vec4 hole=texelFetch(storeys,ivec2(j,5),0);
  if(hole.y>.5){
   basement=holeDistance(j,wp.xz)<=0.;
   if(basement){
    // Flat interior cut in the opening. Only the 1F perimeter peels.
    selected=false;
    slice=hole;
   }
  }
 }
 vec4 band;
 int ref=int(fields.x);
 bool local=ref!=0&&supportAt(ref,vec3(-wp.x,role<.5?originY:wp.y,wp.z),band);
 if(local){
  slice.x=min(band.y,band.z);
  slice.z=band.x;
  building.x=slice.x;
 }
 bool linked=!selected&&slice.w>0.;
 int zone=sectionZone(slice.w,wp);
 bool closed=zone==1;
 if(linked&&!closed&&!raised){
  if(role>1.5|| (role>.5?wp.y>slice.x:(basement?originY>building.x+.001:partFloor>slice.y+.5)))discard;
 }
 // Walls use the spare slab-height sentinel plus a stable texture slot.
 float shellLimit=1e6;
 if(partFloor>100000.5)shellLimit=shellHeight(int(round(partFloor-1e5)),wp,abs(face.y)>.65);
 if(wp.y>shellLimit)discard;
 float ceiling=cutY;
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
  if(selected&&!closed&&!raised){
   if(role>1.5)discard;
   // Underground survey steps can lie inside the height of a single truck.
   // Filter by the object base, never slice props at a survey step.
   if(role<.5){
    if(below>.5){
     if(originY>(local?slice.x:detailY)+.001)discard;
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
    if(!local&&focusSupport!=0)ceiling=slice.x;
    if(local){
     ceiling=profileHeight(wp.xz,band.w,slice.x);
     if(abs(face.y)>.75||zone==2)ceiling=slice.x;
    }
    // Only verified tread pairs keep their deck above the foreground rim.
    // The selected storey and its actual ceiling still bound every pass.
    if(finish==.125&&abs(partFloor+2.+viewFloor)<.25&&abs(face.y)>.55)
     ceiling=local?slice.x:cutY;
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
   interior=paintMask[surface]>.5||basement&&surface==1;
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
   if(interior&&selected&&abs(pavement-4.)<.25&&abs(wp.y-slice.z)<.15&&abs(face.y)>.97)albedo=deckColor;
   if(winter>.5){
    #ifdef VEGETATION
    float snow=smoothstep(.72,.996,crown)*mix(.48,1.,smoothstep(.04,.65,n.y));
    albedo=mix(frost*clamp(length(shade)*4.8,.68,1.16),vec3(.55,.65,.69),snow*.66);
    #else
    float l=dot(shade,vec3(.24,.64,.12));
    albedo=mix(shade,vec3(.83,.97,1.14)*l,.59);
    bool indoorDeck=interior&&role>.5&&(abs(wp.y-(selected&&!local?baseY:slice.z))<.35||(pavement>4.5&&abs(originY-(selected&&!local?baseY:slice.z))<.05))&&abs(face.y)>.8;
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
  // Only surveyed interior surfaces receive section paint.
  if(interior){
   float rise=wp.y-(selected&&!local?baseY:slice.z);
   if(rise<-.7&&abs(face.y)>.8)lit*=.847;
   if(finish==.125)lit=vec3(.82,.504,.098)*(.68+.40*light);
   else if(finish==.375){
    float gray=dot(lit,vec3(.26,.62,.12));
    lit=mix(vec3(.338,.332,.308),vec3(gray),.42)*(.8+.2*light);
   }else if(role>.5){
    // A complete tread just below the cut is still a real floor. Keep
    // its finish even inside the six-centimetre section ink tolerance.
    float planeY=selected?ceiling:slice.x;
    bool tread=basement&&pavement>4.5&&partFloor<planeY&&abs(face.y)>.8;
    if(!tread&&abs(wp.y-planeY)<.06&&abs(face.y)>.67)lit=${charcoal};
    else if(abs(face.y)>.8&&(abs(rise)<.28||(basement&&abs(pavement-1.)<.25&&rise>=-.28)))
     lit=mix(lit,vec3(.554,.536,.49)*(.86+.14*light),.87);
    else if(finish==.25||abs(face.y)<.5)lit=mix(lit,vec3(.204,.225,.237)*light,.65);
   }
   if(lit.g>lit.r+.008&&lit.g>lit.b+.045)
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
     float floorY=selected&&!local?baseY:slice.z;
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
  #ifdef ALPHA_TO_COVERAGE
   alpha*=cutCoverage;
  #endif
  gl_FragColor=vec4(fadeBoundary(lit,wp,!drape&&role>.5,pavement==2.),alpha);
  #include <colorspace_fragment>
 #endif
}`
// Increasing tiers suppress only the corresponding small prop casters.
export function shadowTier(range,previous=0){
 if(range>250||previous===2&&range>=232)return 2
 return range>198||previous>0&&range>=177?1:0
}
export function shaders(msaa=false){
 const target=()=>new T.WebGLRenderTarget(2048,2048,{format:T.RedFormat,depthTexture:new T.DepthTexture(2048,2048),minFilter:T.NearestFilter,magFilter:T.NearestFilter})
 let shadow=target(),spare
 const u=Object.fromEntries(Object.entries({house:0,viewFloor:0,cutY:999,baseY:0,winter:0,below:0,peel:1,rear:new T.Vector4(0,1,0,0),lowY:.68,detailY:999,
  ice:new T.Color('#2C4454'),deckColor:new T.Color('#a09788'),frost:new T.Color('#384A4B'),eye:new T.Vector3(),aim:new T.Vector3(),sun:new T.Vector3(-.49,.84,.32).normalize(),region:new T.Vector4(),
  localSupport:null,focusSupport:0,focusField:null,focusVertical:null,apertureCount:0,apertures:null,zoneData:null,zoneSize:0,objectData:null,extentMask:null,accessTable:null,storeys:null,zoneGrid:new T.Vector4(),zoneRim:new T.Vector4(),zoneScreen:null,zoneHeight:null,foot:null,groundTex:null,shadowTex:shadow.depthTexture,priorDepth:shadow.depthTexture,depthMix:1,sunVP:new T.Matrix4(),sunSpan:0,shadowWeight:0}).map(([k,value])=>[k,{value}]))
 u.boardBox={value:new T.Vector4()}
 u.boardCut={value:-1}
 u.boardMist={value:new T.Vector2()}
 u.boardAir={value:new T.Vector2()}
 u.boardSky={value:new T.Color('#11171b')}
 u.boardField={value:null}
 u.boardBank={value:null}
 u.terrainBox={value:new T.Vector4()}
 const make=(defines,opts={})=>new T.ShaderMaterial({uniforms:u,defines,side:T.DoubleSide,vertexShader,fragmentShader,...opts})
 const edgeAA={alphaToCoverage:msaa}
 const solid=make({},edgeAA),ground=make({GROUND:1},{...edgeAA,polygonOffset:true,polygonOffsetFactor:2,polygonOffsetUnits:4})
 const facadeBase=make({FACADE:1},edgeAA),idFacade=make({FACADE:1,PICK:1})
 // Three sorts opaque groups by material ID within renderOrder 1001:
 // all solid bases, then all depth shells, then the transparent queue.
 // Consume stencil on the first colour hit so coplanar duplicates blend once.
 const shell={depthTest:true,stencilWrite:true,stencilRef:1,stencilFuncMask:1,stencilWriteMask:1}
 const facadeDepth=make({FACADE:1,FADE_PASS:1,SHELL_DEPTH:1},{
  ...shell,colorWrite:false,depthWrite:true,stencilFunc:T.AlwaysStencilFunc,stencilZPass:T.ReplaceStencilOp})
 const facade=make({FACADE:1,FADE_PASS:1},{
  ...shell,transparent:true,depthWrite:false,depthFunc:T.EqualDepth,forceSinglePass:true,
  stencilFunc:T.EqualStencilFunc,stencilZPass:T.ZeroStencilOp})
 const plants=make({VEGETATION:1},{...edgeAA,side:T.FrontSide})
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
   if(o.userData.vegetation||o.userData.plinth)o.visible=false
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
 return {dispose,u,depth,depthGround,depthPlants,ground,solid,facade,facadeBase,facadeDepth,plants,shadows,pick}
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
 uniform int focusSupport;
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
   #ifndef SHARED_WALL
    if(focusSupport!=0){
     wp.xz=vec2(-position.x,position.z);
     wp.y=profileHeight(wp.xz,uv.x,uv.y);
    }
   #endif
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
 ${windowGLSL}
 ${accessShader}
 ${profile}
 #ifdef SHARED_WALL
  uniform int wallSlot;
  ${shellProfile}
 #endif
 void main(){
  float edge;
  if(windowAt(wp,cameraPosition,false,edge)>=0)discard;
  #ifdef COUNT
   #ifdef SHARED_WALL
    vec3 face=normalize(cross(dFdx(wp),dFdy(wp)));
    if(wp.y>shellHeight(wallSlot,wp,abs(face.y)>.65))discard;
   #else
    vec4 band;
    float h=cutHeight(wp.xz);
    if(supportAt(focusSupport,vec3(-wp.x,wp.yz),band))h=profileHeight(wp.xz,band.w,min(band.y,band.z));
    if(wp.y>h)discard;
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
    gl_FragColor=vec4(fadeBoundary(${charcoal},wp,true,false),1.);
    #include <colorspace_fragment>
   #endif
  #endif
 }`

// Reuse the existing stencil fill draw. Its vertices now follow the
// measured support triangles, so a raised landing never gets a flat lid.
function supportCap(field){
 const vertices=[],heights=[]
 for(const {a,b,c,data:t} of field.planes)for(const q of [a,b,c]){
  const y=t[8]+(q.x-a.x)*t[2]+(q.y-a.y)*t[3]
  vertices.push(q.x,y,q.y)
  heights.push(y+t[11],y+Math.min(t[9],t[10]))
 }
 return new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(vertices,3))
  .setAttribute('uv',new T.Float32BufferAttribute(heights,2))
}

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
 const grid=capGrid()
 const cap=new T.Mesh(grid,fill(false))
 let localField
 cap.userData.pick=fill(true)
 cap.onAfterRender=r=>r.clearStencil()
 const nodes=[back,front,cap]
 nodes.forEach((o,i)=>{
  o.userData.sectionPass=true;o.visible=false;o.frustumCulled=false
  o.renderOrder=10+order*3+i
 })
 return {nodes,dispose(){if(localField)grid.dispose()},update(g,y){
  const show=!!g
  const field=slot?undefined:uniforms.focusField?.value
  if(localField!==field){
   if(localField)cap.geometry.dispose()
   cap.geometry=field?supportCap(field):grid
   localField=field
  }
  for(const o of nodes)o.visible=show
  front.geometry=back.geometry=g??empty
  if(!show)return
  if(!g.boundingBox)g.computeBoundingBox()
  const {min:a,max:b}=g.boundingBox
  cap.scale.setScalar(Math.hypot(b.x-a.x,b.z-a.z)*.5+1)
  cap.position.set((a.x+b.x)*.5,y,(a.z+b.z)*.5)
 }}
}
