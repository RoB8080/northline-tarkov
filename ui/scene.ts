import {surveyDepth} from './depth.ts'
import {nativeScene,prepared,retire} from './v3/runtime.mjs'
import {snow,winterBuilding,frost} from './snow.ts'
import {vehicle} from './btr-vehicle'
import {uniqueEdges,anchoredRoads} from './btr'
import {cameraAim,planeTarget,settleY} from './camera-plane.ts'
import {pixelRatio} from './performance.ts'
import {cutRegion,clipGroundStoreys} from './sections.ts'
import {cutaway,cutGLSL} from './cutaway.ts'
import {fadeBand,towerBases,softenSills} from './elevation-style.ts'
import {bunkerMesh,entranceMesh} from './reserve-detail.ts'
import {terrainMesh,reliefFor,drapeShells} from './relief.ts'
import {capBasementWalls,terrainPasses,storeyBatches,clusterIndex} from './terrain-passes.ts'
import {LineSegments2} from 'three/addons/lines/LineSegments2.js'
import {LineSegmentsGeometry} from 'three/addons/lines/LineSegmentsGeometry.js'
import {LineMaterial} from 'three/addons/lines/LineMaterial.js'
import type {Layer} from './btr.ts'
import {visible,playerSymbol,type Match} from './loot.ts'
import * as T from 'three'
import {ribbonLayer,type Frame} from './ribbon.ts'
import {beacon,deck,box,model} from './model.ts'
import type {Goal,World} from './types.ts'
import {sitesOf,localLevel} from './sections.ts'
export function board(canvas:HTMLCanvasElement,input:World,marks:Goal[],binary:ArrayBuffer,invalidate:()=>void=()=>{},mini=false,reuse?:T.WebGLRenderer) {
  const isNative=!!prepared(binary)
  const data:World=isNative?{...input,terrain:undefined,sections:undefined,raster:undefined,relief:undefined}:input
  const renderer=reuse??new T.WebGLRenderer({canvas,stencil:true,antialias:true,powerPreference:'high-performance',alpha:true})
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(42,1,2,6000)
  const native=nativeScene(binary,renderer,scene,invalidate)
  const surfaceY=native?.surfaceY??model(data).height
  const truck=vehicle(scene,camera,invalidate)
  const patrol=new LineSegments2(new LineSegmentsGeometry(),new LineMaterial({
    color:0x74d9f3,linewidth:2.4,dashed:true,dashSize:10,gapSize:6,
    transparent:true,opacity:.92,depthTest:false,depthWrite:false
  }))
  patrol.renderOrder=3;patrol.frustumCulled=false;patrol.visible=false;scene.add(patrol)
  const outline=new LineSegments2(patrol.geometry,patrol.material.clone())
  outline.material.linewidth=4.4;outline.material.color.set('#121519')
  outline.renderOrder=2.99;outline.frustumCulled=false;outline.visible=false;scene.add(outline)
  let roads:Layer['roads']|undefined
  const pathOverlay=ribbonLayer(scene,surfaceY)
  const mask=document.createElement('canvas');mask.width=mask.height=256
  const maskTexture=new T.CanvasTexture(mask)
  maskTexture.flipY=false
  const openings=cutaway()
  let masked=''
  const relief=reliefFor(data.relief)
  const sites=native?.sites??sitesOf(data,relief?.m.building_sections,relief?.m.subsurface)
  const limits=new Float32Array(Math.max(1,...sites.map(b=>b.id),data.features.filter(f=>f.group.startsWith('Buildings/')).length)+1).fill(99)
  const ceilings=new T.DataTexture(limits,limits.length,1,T.RedFormat,T.FloatType)
  ceilings.needsUpdate=true
  let limitKey=''
  const footprints=data.features.filter(f=>f.group.startsWith('Buildings/'))
  const uniforms={winter:{value:false},...openings.uniforms,fadeHeight:{value:new T.Vector2()},localClip:{value:new T.Vector2(0,0)},ceilings:{value:ceilings},footprint:{value:maskTexture},rect:{value:new T.Vector4()},cut:{value:new T.Vector4()},actor:{value:new T.Vector2()}}
  const geo=new T.BufferGeometry()

  if(relief)binary=binary.slice(0)
  const n=native?0:binary.byteLength/32
  for(const [name,start,width] of [['position',0,3],['tint',3,3],['info',6,2]] as const)
    geo.setAttribute(name,new T.BufferAttribute(new Float32Array(binary,start*n*4,n*width),width))
  const ground=data.terrain?.groundVertices??0
  const landscape=relief&&terrainMesh(relief,geo,ground,uniforms,sites,data.features)
  // Ghosts share the terrain's culled buffers, never its depth or picking.
  const context=new T.Group()
  scene.add(context)
  for(const original of [landscape,landscape?.getObjectByName('street')]){
    if(!(original instanceof T.Mesh))continue
    const mat=original.material as T.ShaderMaterial
    const ghost=new T.Mesh(original.geometry,new T.ShaderMaterial({
      uniforms:mat.uniforms,vertexShader:mat.vertexShader,side:mat.side,transparent:true,
      forceSinglePass:true,depthWrite:false,depthTest:false,
      defines:{CUT_GHOST:1},fragmentShader:mat.fragmentShader
    }))
    ghost.renderOrder=-2.01
    context.add(ghost)
  }
  const bunker=relief?.m.subsurface&&bunkerMesh(relief.m.subsurface)
  const entrance=relief?.m.subsurface&&entranceMesh(relief.m.subsurface,relief.m.building_sections)
  if(entrance)scene.add(entrance)
  const threshold=landscape?.getObjectByName('threshold')
  const lowerStreet=landscape?.getObjectByName('street-B1')
  if(lowerStreet)scene.add(lowerStreet)
  if(bunker){bunker.userData.winter=uniforms.winter;scene.add(bunker)}
  if(landscape&&relief){
    scene.add(landscape)
    if(relief.rockData){
      const sun=new T.DirectionalLight(0xfff6e9,2.45)
      sun.position.set(-.48,.78,-.4)
      scene.add(new T.AmbientLight(0xe1ebff,1.65),sun)
    }
    const positions=geo.getAttribute('position'),tags=geo.getAttribute('info')
    // Draping is limited to inherited non-surveyed terrain decals and shells.
    const surveyed=new Set(data.features.filter(a=>a.tower&&a.level===1&&a.baseY!=null).map(a=>a.bid))
    const bases=new Map<number,number>()
    data.features.filter(f=>f.group.startsWith('Buildings/')).forEach((a,i)=>{
     const ring=a.rings[0],mid=ring.reduce(([x,z],[u,v])=>[x+u/ring.length,z+v/ring.length],[0,0])
     const y=relief.surface(mid[0],mid[1])
     if(y!=null)bases.set(i+1,y)
    })
    const end=data.terrain?.legacyEnd??ground
    drapeShells(positions,tags,ground,end,relief,surveyed,bases)
  }
  const towers=towerBases(sites)
  if(towers.size){
    const base=new Float32Array(n).fill(1e6),tags=geo.getAttribute('info')
    for(let i=ground;i<n;i+=3){
      if(tags.getX(i)%1!==.5)continue
      const y=towers.get(tags.getY(i))
      if(y!=null)base.fill(y,i,i+3)
    }
    geo.setAttribute('towerBase',new T.BufferAttribute(base,1))
  }
  if(relief&&data.terrain?.wallRanges)softenSills(data.features,data.terrain.wallRanges,
    geo.getAttribute('position').array as Float32Array,geo.getAttribute('tint').array as Float32Array)
  const coverage=new Uint8Array(n).fill(255)
  // Precompute the distance from a shaft's top to the cutaway wall cap.
  // Solid stairs are rendered once in the opaque pass.
  const trim=new Float32Array(n),positions=geo.getAttribute('position')
  for(const [start,,end,lower,upper] of data.terrain?.stairBodies??[]){

    if(upper===lower)continue
    for(let i=start;i<end;i++)if(positions.getY(i)>deck(lower)+.05)trim[i]=deck(upper)-deck(lower)-.95
  }
  for(const [start,end,base,amount] of data.terrain?.cuts??[]){
    for(let i=start;i<end;i++)trim[i]=positions.getY(i)>base+.05?amount:0
  }
  for(const span of data.terrain?.capTrims??[]){
    for(let j=1;j<span.length;j++)trim[span[0]+j-1]=span[j]/1000
  }
  if(relief?.m.street&&!relief.m.building_sections)capBasementWalls(positions,geo.getAttribute('info'),data.terrain?.wallRanges??[],data.terrain?.cuts??[],relief.support,trim)
  geo.setAttribute('trimHeight',new T.BufferAttribute(trim,1))
  for(const [start,end] of data.terrain?.landmarkRanges??[])coverage.fill(195,start,end)
  for(const [start,end] of data.terrain?.hazards??[])coverage.fill(128,start,end)
  geo.setAttribute('coverage',new T.BufferAttribute(coverage,1,true))
  const surface=(depth:boolean,solid=false,wall=false)=>new T.ShaderMaterial({
    defines:solid?{SOLID_STAIR:1}:wall?{OPAQUE_WALL:1}:{},
    depthWrite:depth,depthTest:depth,
    side:T.DoubleSide,uniforms,transparent:depth&&!solid&&!wall,forceSinglePass:true,
    vertexShader:`${winterBuilding}
 uniform highp sampler2D ceilings;varying float limitY;varying vec3 surfacePoint;attribute float coverage;varying float opacity;attribute vec3 tint;attribute vec2 info;${wall?'flat ':''}varying vec3 col;varying vec4 p;
    ${towers.size?'attribute float towerBase;varying float topBase;':''}
    attribute float trimHeight;uniform vec4 cut;uniform vec2 actor;
    void main(){
      ${towers.size?'topBase=towerBase;':''}
      opacity=coverage;col=coat(tint,info.x);p=vec4(position.xz,info);
      limitY=cut.x==3.?texelFetch(ceilings,ivec2(int(info.y+.5),0),0).r:99.;
      vec3 pos=position;
      if(trimHeight>0.){
        float upper=info.x<0.&&info.x>=-1.?1.:floor(info.x)+1.;
        bool sliced=cut.x<.5||(cut.x>1.5&&cut.z>0.&&abs(info.y-cut.z)<.1)
          ||(cut.x>.5&&cut.x<1.5&&distance(pos.xz,actor)<cut.w);
        if((sliced&&cut.x<3.&&upper>cut.y)||(cut.x==3.&&abs(info.x-limitY)<.1))pos.y-=trimHeight;
      }
      surfacePoint=pos;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(pos,1.);
      if(trimHeight>0.)gl_Position.z-=.000001*gl_Position.w;
    }`,
    fragmentShader:`${cutGLSL}
    uniform bool winter;
    ${towers.size?'uniform vec2 fadeHeight;varying float topBase;':''}
    uniform vec2 localClip;varying float limitY;varying vec3 surfacePoint;varying float opacity;uniform vec4 cut;uniform vec2 actor;uniform sampler2D footprint;uniform vec4 rect;${wall?'flat ':''}varying vec3 col;varying vec4 p;
    void main(){
      float dist=distance(p.xy,actor);
      // Interpolated floor IDs can differ from an integer by a few ulps.
      float level=floor(p.z*2.+.5)*.5;
      if(cut.x==3.&&level>limitY+.01)discard;
      // Adjacent roofs can overhang an independently surveyed annex.
      // Trim only their overlap above the selected deck, preserving the rest of the host.
      if(localClip.x>0. && p.w>.5 && abs(p.w-localClip.x)>.1 && surfacePoint.y>localClip.y){
        vec3 ray=surfacePoint-cameraPosition;
        vec2 deckXZ=surfacePoint.xz+ray.xz*((localClip.y-1.15-surfacePoint.y)/min(-.001,ray.y));
        vec2 uv=(vec2(-deckXZ.x,deckXZ.y)-rect.xy)/rect.zw;
        if(all(greaterThanEqual(uv,vec2(0.)))&&all(lessThanEqual(uv,vec2(1.)))&&texture2D(footprint,uv).a>.5)discard;
      }
      bool upper=level>cut.y;
      if(upper && (cut.x<0.5 || (cut.x==2. && cut.z>0. && abs(p.w-cut.z)<.1)))discard;
      if(cut.x>1.5 && cut.y<0. && cut.z>0. && upper && (p.w<.5||cut.x==3.)){
        if(opening(surfacePoint,false)>.5)discard;
      }
      float alpha=opacity;
      ${towers.size?`if(surfacePoint.y>topBase+fadeHeight.x){
        if(surfacePoint.y>=topBase+fadeHeight.y)discard;
        alpha*=1.-smoothstep(fadeHeight.x,fadeHeight.y,surfacePoint.y-topBase);
      }`:''}
      if(upper && cut.x>.5 && cut.x<1.5){
        if(dist<cut.w)discard;
        alpha*=smoothstep(cut.w,cut.w+3.,dist);
        if(alpha<=0.)discard;
      }
      if(level>1.&&fract(level)==0.)alpha*=.87;
      // A triangle may straddle the fade band. Only fully solid fragments own depth.
      #ifdef TOWER_SOLID
        // Varying opacity at a solid vertex can interpolate just below 1.0.
        if(alpha<.9999)discard;
      #endif
      #ifdef TOWER_FADE
        if(alpha>=.9999||alpha<.02)discard;
      #endif
      vec3 c=col;
      if(cut.x<3. && cut.z>0. && abs(p.w-cut.z)<.1 && !upper)c+=vec3(.024,.075,.081);
      #ifdef SOLID_STAIR
        vec3 normal=normalize(cross(dFdx(surfacePoint),dFdy(surfacePoint)));
        float slope=abs(normal.y);
        float light=max(dot(normal,normalize(vec3(-.42,.82,-.39))),0.);
        vec3 stone=level<0.?vec3(.123,.108,.088):level==1.?vec3(.186,.170,.137):vec3(.257,.250,.202);
        // Linear lighting and a narrow, distance-filtered tread edge on inclines only.
        float rise=surfacePoint.y/.17;
        float aa=max(.001,fwidth(rise));
        float edge=1.-smoothstep(.025,.025+aa,abs(fract(rise+.5)-.5));
        if(winter)stone=level<0.?${frost.below}:${frost.concrete};
        c=stone*(.78+.40*light);
        if(slope>.25&&slope<.999)c+=vec3(.034,.032,.028)*edge*(1.-smoothstep(.18,.5,aa));
        alpha=1.;
      #endif
      #ifdef OPAQUE_WALL
        alpha=1.;
      #endif
      gl_FragColor=vec4(c,alpha);
      #include <colorspace_fragment>
    }`
  })
  const info=geo.getAttribute('info').array as Float32Array
  const wallRanges=data.terrain?.wallRanges
  const groups:{level:number;body:T.Mesh;fade?:T.Mesh;cluster?:ReturnType<typeof clusterIndex>}[]=[]
  const frustum=new T.Frustum(),clipMatrix=new T.Matrix4()
  function partGeometry(){
    const part=new T.BufferGeometry()
    for(const [key,attr] of Object.entries(geo.attributes))part.setAttribute(key,attr)
    return part
  }
  function addTerrain(part:T.BufferGeometry,mat:T.ShaderMaterial,order:number){
    const obj=new T.Mesh(part,mat)
    obj.renderOrder=order
    obj.frustumCulled=false
    scene.add(obj)
    return obj
  }
  for(const pass of terrainPasses(info,ground)){
    if(landscape&&!pass.depth)continue
    if(wallRanges&&pass.depth)continue
    const part=partGeometry()
    part.setDrawRange(pass.start,pass.count)
    addTerrain(part,surface(pass.depth),pass.order)
  }
  if(wallRanges){
    const details=new Int32Array(n)
    for(const [start,end] of data.terrain?.landmarkRanges??[])details.fill(start+1,start,end)
    for(const {indices,order,level,wall,solid,tower} of storeyBatches(info,ground,wallRanges,data.terrain?.solidStairs,towers)){
      const part=partGeometry()
      const cluster=indices.length>=384?clusterIndex(indices,positions.array as Float32Array,{trim,details}):undefined
      part.setIndex(new T.BufferAttribute(cluster?.indices??indices,1).setUsage(T.DynamicDrawUsage))
      const paint=surface(true,solid,wall)
      // Street coverage is independent of the former wall blending pass.
      if(wall&&level<0&&relief?.m.street){
        paint.stencilWrite=true
        paint.stencilFunc=T.EqualStencilFunc
        paint.stencilFuncMask=0x80
        paint.stencilRef=0
        paint.stencilWriteMask=0
      }
      let fade:T.Mesh|undefined
      if(tower){
        paint.defines.TOWER_SOLID=1
        const veil=surface(true)
        veil.defines.TOWER_FADE=1
        veil.depthWrite=false
        // Reuse the same culled index buffer. Blend after all decks and roofs.
        fade=addTerrain(part,veil,1.5)
      }
      groups.push({level,body:addTerrain(part,paint,order),fade,cluster})
    }
  }
  const outdoors:{geometry:T.BufferGeometry;cluster:ReturnType<typeof clusterIndex>}[]=[]
  for(const root of [landscape,lowerStreet,bunker])root?.traverse(obj=>{
    if(!(obj instanceof T.Mesh))return
    const geometry:T.BufferGeometry=obj.geometry
    const pos=geometry.getAttribute('position')
    const old=geometry.getIndex()
    const count=old?.count??pos.count
    if(count<384)return
    const src=old?Uint32Array.from(old.array):Uint32Array.from({length:count},(_,i)=>i)
    const cluster=clusterIndex(src,pos.array as Float32Array,{parts:geometry.userData.parts,faces:true})
    geometry.userData.sourceFaces=cluster.faces
    geometry.setIndex(new T.BufferAttribute(cluster.indices,1).setUsage(T.DynamicDrawUsage))
    outdoors.push({geometry,cluster})
  })
  const previousClip=new T.Matrix4()
  let previousHeight=-1
  function cull(geometry:T.BufferGeometry,cluster:ReturnType<typeof clusterIndex>){
    const count=cluster.update(frustum.planes,{eye:camera.position,pixels:size.y*camera.projectionMatrix.elements[5]})
    if(count===null)return
    const index=geometry.getIndex()!
    index.clearUpdateRanges()
    if(count){index.addUpdateRange(0,count);index.needsUpdate=true}
    geometry.setDrawRange(0,count)
  }
  const sheets=new Map<number,T.Mesh<T.BufferGeometry,T.MeshBasicMaterial>>()
  let disposed=false
  if(data.raster){
    const {transform:[a,b,c,d],tileSize,floors}=data.raster
    const [[x,z],[u,v]]=data.bounds
    const corners=[[x,z],[u,z],[u,v],[x,v]]
    for(const level of floors){
      const quad=new T.BufferGeometry()
      quad.setAttribute('position',new T.Float32BufferAttribute(corners.flatMap(([xx,zz])=>[-xx,deck(level),zz]),3))
      quad.setAttribute('uv',new T.Float32BufferAttribute(corners.flatMap(([xx,zz])=>[(a*zz+b)/tileSize,1-(c*xx+d)/tileSize]),2))
      quad.setIndex([0,1,2,0,2,3])
      const map=new T.TextureLoader().load('./maps/'+data.key+'.'+level+'.webp',()=>{if(!disposed)invalidate()})
      map.colorSpace=T.SRGBColorSpace
      const sheet=new T.Mesh(quad,new T.MeshBasicMaterial({map,side:T.DoubleSide,depthWrite:false,transparent:true,forceSinglePass:true}))
      sheet.renderOrder=-1
      sheets.set(level,sheet);scene.add(sheet)
    }
  }
  const grid=new T.GridHelper(2400,120,0x453f33,0x262621)
  grid.position.y=data.sections?Math.min(...sites.flatMap(b=>b.levels.map(l=>l.floor_y)))-10:relief?Math.min(-24,relief.m.minY-10):-4.4
  if(!native)scene.add(grid)
  const winterGrid=new T.GridHelper(2400,120,snow.grid,snow.grid)
  winterGrid.position.copy(grid.position);winterGrid.visible=false;if(!native)scene.add(winterGrid)
  const rocks=landscape?.getObjectByName('rocks_lowpoly') as T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>|undefined
  function setWinter(on:boolean){
    if(on===uniforms.winter.value)return
    uniforms.winter.value=on
    if(native){native.setWinter(on);return}
    grid.visible=!on;winterGrid.visible=on
    scene.background=on?new T.Color(snow.void):null
    rocks?.material.color.set(on?snow.rock:0x53534f)
  }
  const group=new T.Group()
  group.renderOrder=8;scene.add(group)
  const flat=(g:T.BufferGeometry,color:string,opacity=1)=>new T.Mesh(g,new T.MeshBasicMaterial({color,opacity,transparent:true,side:T.DoubleSide,forceSinglePass:true,depthTest:false,depthWrite:false}))
  const triangle=new T.Shape()
  triangle.moveTo(0,1.65);triangle.lineTo(.88,-.92);triangle.lineTo(0,-.53);triangle.lineTo(-.88,-.92);triangle.closePath()
  const pointer=flat(new T.ShapeGeometry(triangle),'#fff1c0')
  pointer.rotation.x=-Math.PI/2;pointer.renderOrder=8;group.add(pointer)
  const ring=(color:string,opacity:number)=>{const m=flat(new T.RingGeometry(.92,1,60),color,opacity);m.rotation.x=-Math.PI/2;return m}
  const pulse=ring('#ffce60',.95),cutRing=ring('#c7b289',.39)
  cutRing.geometry.dispose();cutRing.geometry=new T.RingGeometry(.985,1,96)
  group.add(pulse,cutRing)
  const angle=playerSymbol(1).angle
  const fov=new T.Mesh(new T.CircleGeometry(1,48,(Math.PI-angle)/2,angle),new T.ShaderMaterial({
    transparent:true,depthTest:false,depthWrite:false,
    vertexShader:`varying vec2 local;void main(){local=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 local;void main(){
      float r=length(local);
      gl_FragColor=vec4(1.,.64,.14,.39*(1.-smoothstep(.1,1.,r))+.31*smoothstep(.975,.99,r));
      #include <colorspace_fragment>
    }`
  }))
  fov.rotation.x=-Math.PI/2;fov.renderOrder=3;group.add(fov)
  const tail=new T.Line(new T.BufferGeometry(),new T.LineDashedMaterial({color:0xbcd5d1,dashSize:2,gapSize:2,opacity:.95,transparent:true,depthTest:false}))
  tail.renderOrder=2;scene.add(tail)
  let previous:Frame['trail']|null=null
  const stamp=new T.Object3D()
  function batch(geometry:T.BufferGeometry,color:string,opacity:number,order:number,max=marks.length){
    const mesh=new T.InstancedMesh(geometry,new T.MeshBasicMaterial({color,opacity,transparent:true,side:T.DoubleSide,forceSinglePass:true,depthTest:false,depthWrite:false}),Math.max(1,max))
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.frustumCulled=false;mesh.renderOrder=order;scene.add(mesh)
    return mesh
  }
  // Composite each floor's beacons after its own solids, before higher translucent walls.
  function beaconBatch(goals:Goal[],order:number){
    const capacity=goals.length
    const rings=new T.InstancedMesh(new T.PlaneGeometry(2.5,2.5),new T.ShaderMaterial({
      transparent:true,depthTest:true,depthWrite:false,
      vertexShader:`varying vec2 local;
        void main(){local=position.xy;gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}`,
      fragmentShader:`varying vec2 local;
        void main(){
          float r=length(local),px=max(fwidth(r),.001);
          float rim=1.-smoothstep(.18*px,1.12*px,abs(r-1.));
          float inner=1.-smoothstep(.12*px,1.08*px,abs(r-.54));
          float dotAlpha=1.-smoothstep(.10,.17+px,r);
          float alpha=max(rim,max(inner*.58,dotAlpha*.88));
          float border=1.-smoothstep(1.02*px,2.05*px,abs(r-1.));
          vec3 ink=mix(vec3(.014,.017,.02),vec3(1.,.69,.22),max(rim,1.-border));
          gl_FragColor=vec4(ink,max(alpha,.88*border));
          #include <colorspace_fragment>
        }`
    }),capacity)
    rings.instanceMatrix.setUsage(T.DynamicDrawUsage)
    rings.frustumCulled=false;rings.renderOrder=order
    const stems=new T.BufferGeometry()
    const ends=new T.BufferAttribute(new Float32Array(capacity*6),3).setUsage(T.DynamicDrawUsage)
    const fade=new T.BufferAttribute(new Float32Array(capacity*8),4)
    for(let i=0;i<capacity*2;i++)fade.setXYZW(i,1,.69,.22,i%2?.90:.34)
    stems.setAttribute('position',ends);stems.setAttribute('color',fade)
    const lines=new T.LineSegments(stems,new T.LineBasicMaterial({vertexColors:true,transparent:true,depthTest:true,depthWrite:false,linewidth:1}))
    lines.frustumCulled=false;lines.renderOrder=order+.001;scene.add(rings,lines)
    return {goals,rings,lines,stems,ends}
  }
  let beacons:ReturnType<typeof beaconBatch>[]=[]
  function updateMarks(next:Goal[]){
   for(const {rings,lines} of beacons){
    scene.remove(rings,lines);rings.dispose()
    rings.geometry.dispose();rings.material.dispose();lines.geometry.dispose();lines.material.dispose()
   }
   const byOrder=new Map<number,Goal[]>()
   for(const m of next){
     let order=4
     if(wallRanges){
       order=m.floor<0?-3.95:-1.98
       for(const group of groups)if(group.level<=m.floor)order=group.body.renderOrder+.01
     }
     if(!byOrder.has(order))byOrder.set(order,[])
     byOrder.get(order)!.push(m)
   }
   beacons=Array.from(byOrder,([order,goals])=>beaconBatch(goals,order))
  }
  updateMarks(marks)
  const goods=batch(new T.BoxGeometry(.32,.2,.32),'white',.86,1,1024)
  const mint=new T.Color('#68ffce'),gold=new T.Color('#ffcd67'),silver=new T.Color('#d2dccd')
  const size=new T.Vector2()
  function resize(){
    const w=canvas.clientWidth,h=canvas.clientHeight
    if(!w||!h)return
    renderer.setPixelRatio(pixelRatio(devicePixelRatio,mini))
    renderer.setSize(w,h,false);size.set(w,h)
  }
  const observer=new ResizeObserver(resize);observer.observe(canvas);resize()
  const vec=new T.Vector3()
  function project(x:number,y:number,z:number){
    vec.set(-x,y,z).project(camera)
    if(vec.z>1||vec.z< -1)return [-1e5,-1e5]
    return [(vec.x+1)*size.x*.5,(1-vec.y)*size.y*.5]
  }
  function groundCut(x:number,z:number){
    if(native)return native.groundCut(x,z)
    const {cut}=uniforms
    return cut.value.x===3&&cut.value.y<0&&cut.value.z>0&&openings.removed(x,z)
  }
  const qa={
    limits,
    faded(id:number,level:number,y:number){
      return level%1===.5&&y>(towers.get(id)??Infinity)+uniforms.fadeHeight.value.y-1e-4
    },
    clippedAt(p:T.Vector3,rock:boolean,depth=0){
      return uniforms.cut.value.z>0&&uniforms.cut.value.y<0&&openings.removed(-p.x,p.z,p.y,camera.position,rock,depth)
    },
    target:new T.Vector3(),camera,geo,data:input,landscape,bunker,entrance,lowerStreet,footprints,groups,frame:null as Frame|null,
    capture:()=>native?native.paint(camera):renderer.render(scene,camera),onFrame:()=>{},restore:()=>{}
  }
  let pivotY:number|undefined,lastTime=0
  let held:{x:number;z:number;pivotY?:number;aim:number;floor:number;bid:number;mode:string}|undefined
  function retain(snapshot:typeof held){held=snapshot;pivotY=snapshot?.pivotY}
  function freeAim(v:Frame['view'],t:number){
    const fixed=held&&held.x===v.x&&held.z===v.z?held.pivotY:undefined
    const wanted=fixed??native?.height(v.x,v.z)??relief?.navigation(v.x,v.z)??(relief&&!relief.city&&pivotY!=null?pivotY:surfaceY(1,v.x,v.z))
    return {...cameraAim(v,settleY(pivotY,wanted,t-lastTime),camera.fov),wanted}
  }
  const direction=new T.Vector3()
  function draw(s:Frame,t:number,loot:Match[],btr?:Layer,flags:string[]=[]){
    patrol.visible=!!btr?.roads.length&&!(s.mode==='A'&&s.floor<1)
    patrol.material.depthTest=outline.material.depthTest=!!btr?.sight
    truck.draw(patrol.visible&&!([...s.cuts?.values()??[]].some(f=>f<0))?btr:undefined,t*1000,(x,z)=>surfaceY(1,x,z))
    if(btr?.roads.length&&btr.roads!==roads){
      roads=btr.roads
      const vertices:number[]=[]
      // Disconnected legs must not acquire straight connectors across the map.
      for(const edge of uniqueEdges(native&&!btr.data.native?anchoredRoads(roads,btr.data.stops):roads))for(const [x,z,,y] of edge){
        vertices.push(-x,y!=null?y+.22:native?native.height(x,z)+.55:surfaceY(1,x,z)+.28,z)
      }
      patrol.geometry.dispose()
      patrol.geometry=new LineSegmentsGeometry().setPositions(vertices)
      patrol.computeLineDistances()
      outline.geometry=patrol.geometry
    }
    if(btr)patrol.material.dashScale=12/Math.max(1,s.view.range/size.y*10)
    outline.visible=patrol.visible&&(!!native||uniforms.winter.value)
    outline.material.dashScale=patrol.material.dashScale
    const {player:pose,view:v,mode,floor,bid,radius}=s
    const underground=mode==='D'?[...s.cuts?.values()??[]].some(v=>v<0):floor<0
    if(bunker)bunker.visible=underground
    if(entrance)entrance.visible=!underground
    if(threshold)threshold.visible=!underground
    if(lowerStreet)lowerStreet.visible=underground
    const overview=mode==='A'&&floor<1
    if(landscape)landscape.visible=!overview
    group.visible=!!pose
    const p=pose||{x:10000,z:10000,yaw:0,h:0}
    const aspect=size.x/size.y
    const chosen=mode==='D'?sites.find(b=>b.id===bid)?.levels.find(l=>l.ordinal===floor&&l.sheet):undefined
    // Store the free camera in a stable ground frame, independent of the cut.
    // Reproject the optical centre, never translate the eye by the floor delta.
    const track=s.following&&pose
    if(held&&(track||held.x!==v.x||held.z!==v.z||held.bid!==bid||held.mode!==mode||held.floor!==floor))held=undefined
    const focusY=s.doorY??(native&&chosen&&floor<0?localLevel(chosen,v).floor_y:undefined)
    const {range,eye,y:targetY,wanted}=track?{...cameraAim(v,track.h,camera.fov),wanted:track.h}:focusY!=null?{...cameraAim(v,focusY,camera.fov),wanted:focusY}:freeAim(v,t)
    if(towers.size)uniforms.fadeHeight.value.fromArray(fadeBand(range,v.pitch,camera.fov,s.exterior))
    lastTime=t
    pivotY=targetY
    if(targetY!==wanted)invalidate()
    const clip=native?surveyDepth(range,v.x,v.z,data.bounds):null
    camera.near=clip?.near??Math.max(2,range*.1)
    camera.far=clip?.far??(range+3200)
    camera.position.set(-eye.x,eye.y,eye.z)
    const aimY=held?.aim??(chosen?localLevel(chosen,v).floor_y:floor===1?targetY:surfaceY(floor,v.x,v.z))
    direction.set(-v.x,targetY,v.z).sub(camera.position)
    const hit=planeTarget(camera.position,direction,aimY)
    if(hit)qa.target.copy(hit)
    else qa.target.set(-v.x,targetY,v.z)
    // Use the original direction to avoid tiny rounding changes between planes.
    camera.lookAt(-v.x,targetY,v.z)
    camera.aspect=aspect
    camera.updateProjectionMatrix();camera.updateMatrixWorld()
    // Only explicit cuts open the ground. Clipping a neighbouring facade
    // must never create a second excavation or feed back into focus.
    const below=mode==='D'?sites.filter(b=>(s.cuts?.get(b.id)??99)<(b.cut?.below??0)):[]
    const single=mode==='C'&&floor<0&&footprints[bid-1]
    context.visible=overview||below.length>0||!!single
    const local=!below.length&&chosen&&floor>0&&s.cuts?.size===1?chosen:undefined
    uniforms.localClip.value.set(local?bid:0,local?local.floor_y+1.15:0)
    const maskId=native?'':overview?'A'+floor:local?'L'+bid+'/'+floor:below.length?'D'+below.map(b=>b.id+'-'+s.cuts!.get(b.id)).join(','):single?'C'+bid+'/'+floor:''
    if(maskId&&masked!==maskId&&local){
      const polygons=local.footprint as number[][][][]
      const [x,z,right,bottom]=box(polygons.flat(2)),ctx=mask.getContext('2d')!
      uniforms.rect.value.set(x,z,right-x,bottom-z)
      ctx.setTransform(256/(right-x),0,0,256/(bottom-z),0,0)
      ctx.clearRect(0,0,right-x,bottom-z)
      for(const poly of polygons){
        ctx.beginPath()
        for(const ring of poly){
          ring.forEach((p,i)=>ctx[i?'lineTo':'moveTo'](p[0]-x,p[1]-z))
          ctx.closePath()
        }
        ctx.fill('evenodd')
      }
      maskTexture.needsUpdate=true;masked=maskId
    }else if(maskId&&masked!==maskId){
      const regions=overview?sites.flatMap(b=>b.levels.filter(l=>l.ordinal<0&&l.ordinal<=floor)
        .flatMap(l=>cutRegion(b,l.ordinal)??[])):below.map(b=>cutRegion(b,s.cuts!.get(b.id)!)!)
      if(single){
        const y=sites.find(b=>b.id===bid)?.levels.find(l=>l.ordinal===floor)?.floor_y??surfaceY(floor,v.x,v.z)
        regions.push({terrain:y,rocks:y,polygons:[single.rings]})
      }
      openings.build(regions)
      masked=maskId
    }
    frustum.setFromProjectionMatrix(clipMatrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    if(previousHeight!==size.y||!previousClip.equals(clipMatrix)){
      previousHeight=size.y;previousClip.copy(clipMatrix)
      for(const {geometry,cluster} of outdoors)cull(geometry,cluster)
      for(const {body,cluster} of groups)if(cluster)cull(body.geometry,cluster)
    }
    for(const {level,body,fade} of groups){
      body.visible=(mode!=='A'||level<=floor)&&body.geometry.drawRange.count!==0
      if(fade)fade.visible=body.visible&&(!s.exterior||mode==='B')
    }
    uniforms.cut.value.set('ABCD'.indexOf(mode),below.length?-1:floor,mode==='D'?Number(below.length>0):bid,radius)
    const nextKey=mode+Array.from(s.cuts??[]).join('|')
    if(nextKey!==limitKey){
      limitKey=nextKey;limits.fill(99)
      for(const [id,l] of s.cuts??[])limits[id]=l
      if(!native&&below.length)clipGroundStoreys(sites,limits,groundCut)
      ceilings.needsUpdate=true
    }
    uniforms.actor.value.set(-p.x,p.z)
    group.position.set(-p.x,(p.h)+.24,p.z)
    group.rotation.y=Math.PI-(p.yaw??0)
    const symbol=playerSymbol(v.range)
    fov.scale.setScalar(symbol.radius)
    pointer.scale.setScalar(symbol.scale)
    pulse.scale.setScalar(symbol.radius*.23)
    tail.material.dashSize=Math.max(.8,v.range*.011)
    tail.material.gapSize=Math.max(.5,v.range*.006)
    if(previous!==s.trail){
     previous=s.trail;tail.visible=previous.length>1
     tail.geometry.dispose()
     tail.geometry=new T.BufferGeometry().setFromPoints(previous.map(q=>new T.Vector3(-q.x,q.h+.23,q.z)))
     if(tail.visible)tail.computeLineDistances()
    }
    cutRing.visible=mode==='B';cutRing.scale.setScalar(radius)
    for(const {goals,rings,stems,lines,ends} of beacons){
      let n=0
      for(const m of goals){
        if(m.floor>0&&groundCut(m.x,m.z))continue
        if((mode==='D'&&(native?!native.visible(m,s.cuts):m.floor>limits[m.bid]))||((data.raster||((data.key==='the-lab'||data.key?.endsWith('factory'))&&s.override&&mode!=='D'))&&m.floor!==floor)||!s.active.has(m.uid)||(mode==='A'&&m.floor>floor))continue
        const {base,tip,radius}=beacon(m.floor,v.range,surfaceY(m.floor,m.x,m.z,m.y)+.04)
        stamp.position.set(-m.x,base,m.z)
        stamp.rotation.x=-Math.PI/2;stamp.scale.setScalar(radius);stamp.updateMatrix()
        rings.setMatrixAt(n,stamp.matrix)
        ends.setXYZ(2*n,-m.x,base,m.z);ends.setXYZ(2*n+1,-m.x,tip,m.z)
        n++
      }
      rings.count=n;stems.setDrawRange(0,n*2)
      lines.visible=rings.visible=n>0
      if(n){rings.instanceMatrix.needsUpdate=true;ends.needsUpdate=true}
    }
    goods.count=0
    if(v.range<80){
      stamp.rotation.x=0;stamp.scale.setScalar(1)
      for(const m of loot){
        if(m.floor>0&&groundCut(m.x,m.z))continue
        if(mode==='D'?!native&&m.floor>limits[m.bid??0]:!visible(m,mode,floor,pose,radius))continue
        const [x,y]=project(m.x,surfaceY(m.floor,m.x,m.z,m.y)+.22,m.z)
        if(x<0||y<0||x>size.x||y>size.y)continue
        stamp.position.set(-m.x,surfaceY(m.floor,m.x,m.z,m.y)+.22,m.z);stamp.updateMatrix()
        goods.setMatrixAt(goods.count,stamp.matrix)
        goods.setColorAt(goods.count++,m.pinned.length?mint:m.needed?gold:silver)
        if(goods.count===goods.instanceMatrix.count)break
      }
      goods.instanceMatrix.needsUpdate=true
      if(goods.instanceColor)goods.instanceColor.needsUpdate=true
    }
    pathOverlay(s,t,size)
    for(const [level,sheet] of sheets)sheet.visible=level===(sheets.has(floor)?floor:1)
    if(native)native.draw(camera,qa.target,s,t,flags)
    else renderer.render(scene,camera)
    qa.frame=s
    if(import.meta.env.DEV)qa.restore=()=>draw(s,t,loot,btr,flags)
    qa.onFrame()
  }
  function dispose(keep=false){
    truck.dispose()
    native?.dispose()
    disposed=true
    for(const sheet of sheets.values())sheet.material.map?.dispose()
    observer.disconnect()
    scene.traverse(o=>{
      if(o instanceof T.Mesh||o instanceof T.Line){
        if(o instanceof T.InstancedMesh)o.dispose()
        o.geometry.dispose()
        for(const m of [o.material].flat())m.dispose()
      }
    })
    openings.dispose();ceilings.dispose();maskTexture.dispose();renderer.renderLists.dispose()
    if(!keep)renderer.dispose()
    // Detach only a retired map. Hot updates reuse the same canvas and
    // React can replay effect cleanup on a still-mounted canvas.
    if(!canvas.isConnected){
      if(!keep)renderer.forceContextLoss()
      if(isNative)retire(binary)
    }
  }
  return {native,renderer,updateMarks,setWinter,retain,freeAim,pivot:()=>pivotY,sites,qa,project,surfaceY,groundCut,measured:!!native||!!relief,size,draw,dispose,stats:()=>renderer.info.render}
}
