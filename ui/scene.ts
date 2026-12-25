import {terrainPasses,storeyBatches,clusterIndex} from './terrain-passes.ts'
import {Line2} from 'three/addons/lines/Line2.js'
import {LineGeometry} from 'three/addons/lines/LineGeometry.js'
import {LineMaterial} from 'three/addons/lines/LineMaterial.js'
import type {Layer} from './btr.ts'
import {visible,playerSymbol,type Match} from './loot.ts'
import * as T from 'three'
import {ribbonLayer,type Frame} from './ribbon.ts'
import {beacon,deck,box,model} from './model.ts'
import type {Goal,World} from './types.ts'
export function board(canvas:HTMLCanvasElement,data:World,marks:Goal[],binary:ArrayBuffer,invalidate:()=>void=()=>{}) {
  const surfaceY=model(data).height
  const renderer=new T.WebGLRenderer({canvas,stencil:true,antialias:true,powerPreference:'low-power',alpha:true})
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(42,1,2,6000)
  const patrol=new Line2(new LineGeometry(),new LineMaterial({
    color:0x74d9f3,linewidth:2.4,dashed:true,dashSize:10,gapSize:6,
    transparent:true,opacity:.92,depthTest:false,depthWrite:false
  }))
  patrol.renderOrder=3;patrol.frustumCulled=false;patrol.visible=false;scene.add(patrol)
  let loop:Layer['route']|undefined
  const pathOverlay=ribbonLayer(scene)
  const mask=document.createElement('canvas');mask.width=mask.height=256
  const maskTexture=new T.CanvasTexture(mask)
  maskTexture.flipY=false
  let masked=0
  const footprints=data.features.filter(f=>f.group.startsWith('Buildings/'))
  const uniforms={footprint:{value:maskTexture},rect:{value:new T.Vector4()},cut:{value:new T.Vector4()},actor:{value:new T.Vector2()}}
  const geo=new T.BufferGeometry()
  const n=binary.byteLength/32
  for(const [name,start,width] of [['position',0,3],['tint',3,3],['info',6,2]] as const)
    geo.setAttribute(name,new T.BufferAttribute(new Float32Array(binary,start*n*4,n*width),width))
  const ground=data.terrain?.groundVertices??0
  const coverage=new Uint8Array(n).fill(255)
  // Precompute the distance from a shaft's top to the cutaway wall cap.
  for(const [start,end] of data.terrain?.flightRanges??[])coverage.fill(216,start,end)
  const trim=new Float32Array(n),positions=geo.getAttribute('position')
  for(const [start,edge,end,lower,upper] of data.terrain?.stairBodies??[]){
    coverage.fill(208,start,edge)
    if(upper===lower)continue
    for(let i=start;i<end;i++)if(positions.getY(i)>deck(lower)+.05)trim[i]=deck(upper)-deck(lower)-.95
  }
  for(const [start,end,base,amount] of data.terrain?.cuts??[]){
    for(let i=start;i<end;i++)trim[i]=positions.getY(i)>base+.05?amount:0
  }
  geo.setAttribute('trimHeight',new T.BufferAttribute(trim,1))
  for(const [start,end] of data.terrain?.landmarkRanges??[])coverage.fill(195,start,end)
  for(const [start,end] of data.terrain?.hazards??[])coverage.fill(128,start,end)
  geo.setAttribute('coverage',new T.BufferAttribute(coverage,1,true))
  const surface=(depth:boolean)=>new T.ShaderMaterial({
    depthWrite:depth,depthTest:depth,
    side:T.DoubleSide,uniforms,transparent:true,forceSinglePass:true,
    vertexShader:`attribute float coverage;varying float opacity;attribute vec3 tint;attribute vec2 info;varying vec3 col;varying vec4 p;
    attribute float trimHeight;uniform vec4 cut;uniform vec2 actor;
    void main(){
      opacity=coverage;col=tint;p=vec4(position.xz,info);
      vec3 pos=position;
      if(trimHeight>0.){
        float upper=info.x<0.?1.:floor(info.x)+1.;
        bool sliced=cut.x<.5||(cut.x>1.5&&cut.z>0.&&abs(info.y-cut.z)<.1)
          ||(cut.x>.5&&cut.x<1.5&&distance(pos.xz,actor)<cut.w);
        if(sliced&&upper>cut.y)pos.y-=trimHeight;
      }
      gl_Position=projectionMatrix*modelViewMatrix*vec4(pos,1.);
      if(trimHeight>0.)gl_Position.z-=.000001*gl_Position.w;
    }`,
    fragmentShader:`varying float opacity;uniform vec4 cut;uniform vec2 actor;uniform sampler2D footprint;uniform vec4 rect;varying vec3 col;varying vec4 p;
    void main(){
      float dist=distance(p.xy,actor);
      // Interpolated floor IDs can differ from an integer by a few ulps.
      float level=floor(p.z*2.+.5)*.5;
      bool upper=level>cut.y;
      if(upper && (cut.x<0.5 || (cut.x>1.5 && cut.z>0. && abs(p.w-cut.z)<.1)))discard;
      if(cut.x>1.5 && cut.y<0. && cut.z>0. && upper && p.w<.5){
        vec2 uv=(vec2(-p.x,p.y)-rect.xy)/rect.zw;
        if(all(greaterThanEqual(uv,vec2(0.)))&&all(lessThanEqual(uv,vec2(1.)))&&texture2D(footprint,uv).a>.5)discard;
      }
      float alpha=opacity;
      if(upper && cut.x>.5 && cut.x<1.5){
        if(dist<cut.w)discard;
        alpha*=smoothstep(cut.w,cut.w+3.,dist);
        if(alpha<=0.)discard;
      }
      if(level>1.)alpha*=.87;
      vec3 c=col;
      if(cut.z>0. && abs(p.w-cut.z)<.1 && !upper)c+=vec3(.024,.075,.081);
      gl_FragColor=vec4(c,alpha);
      #include <colorspace_fragment>
    }`
  })
  const info=geo.getAttribute('info').array as Float32Array
  const wallRanges=data.terrain?.wallRanges
  const groups:{level:number;body:T.Mesh;depth?:T.Mesh;cluster?:ReturnType<typeof clusterIndex>}[]=[]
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
    if(wallRanges&&pass.depth)continue
    const part=partGeometry()
    part.setDrawRange(pass.start,pass.count)
    addTerrain(part,surface(pass.depth),pass.order)
  }
  if(wallRanges){
    let ref=0
    for(const {indices,order,level,wall} of storeyBatches(info,ground,wallRanges)){
      const part=partGeometry()
      const cluster=indices.length>=4096?clusterIndex(indices,positions.array as Float32Array):undefined
      part.setIndex(new T.BufferAttribute(cluster?.indices??indices,1).setUsage(T.DynamicDrawUsage))
      const paint=surface(true)
      const body=addTerrain(part,paint,order)
      if(!wall){groups.push({level,body,cluster});continue}
      // Both passes share geometry, trim, cutaway discard and depth transform.
      // The per-storey stencil also resolves coplanar faces at exactly equal depth.
      const pre=surface(true)
      pre.colorWrite=false
      pre.depthWrite=true
      const depth=addTerrain(part,pre,order-.01)
      paint.depthFunc=T.LessEqualDepth
      paint.stencilRef=++ref
      paint.stencilFunc=T.NotEqualStencilFunc
      paint.stencilZPass=T.ReplaceStencilOp
      groups.push({level,body,depth,cluster})
    }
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
  grid.position.y=-4.4
  scene.add(grid)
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
          gl_FragColor=vec4(1.,.69,.22,alpha);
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
  const byOrder=new Map<number,Goal[]>()
  for(const m of marks){
    let order=4
    if(wallRanges){
      order=m.floor<0?-3.95:-1.98
      for(const group of groups)if(group.level<=m.floor)order=group.body.renderOrder+.01
    }
    if(!byOrder.has(order))byOrder.set(order,[])
    byOrder.get(order)!.push(m)
  }
  const beacons=Array.from(byOrder,([order,goals])=>beaconBatch(goals,order))
  const goods=batch(new T.BoxGeometry(.32,.2,.32),'white',.86,1,1024)
  const mint=new T.Color('#68ffce'),gold=new T.Color('#ffcd67'),silver=new T.Color('#d2dccd')
  const size=new T.Vector2()
  function resize(){
    const w=canvas.clientWidth,h=canvas.clientHeight
    if(!w||!h)return
    renderer.setPixelRatio(Math.min(devicePixelRatio,1.5))
    renderer.setSize(w,h,false);size.set(w,h)
  }
  const observer=new ResizeObserver(resize);observer.observe(canvas);resize()
  const vec=new T.Vector3()
  function project(x:number,y:number,z:number){
    vec.set(-x,y,z).project(camera)
    if(vec.z>1||vec.z< -1)return [-1e5,-1e5]
    return [(vec.x+1)*size.x*.5,(1-vec.y)*size.y*.5]
  }
  function draw(s:Frame,t:number,loot:Match[],btr?:Layer){
    patrol.visible=!!btr&&!(s.mode==='A'&&s.floor<1)
    if(btr&&btr.route!==loop){
      loop=btr.route
      const vertices:number[]=[]
      for(const key of loop.segments){
        const path=btr.data.legs[key].path
        for(let i=vertices.length?1:0;i<path.length;i++)vertices.push(-path[i][0],deck(1)+.28,path[i][1])
      }
      patrol.geometry.dispose()
      patrol.geometry=new LineGeometry().setPositions(vertices)
      patrol.computeLineDistances()
    }
    if(btr)patrol.material.dashScale=12/Math.max(1,s.view.range/size.y*10)
    const {player:pose,view:v,mode,floor,bid,radius}=s
    group.visible=!!pose
    const p=pose||{x:10000,z:10000,yaw:0,h:0}
    const aspect=size.x/size.y,H=v.range/2, tilt=v.pitch*Math.PI/180
    const range=H/Math.tan(camera.fov*Math.PI/360),offset=range*Math.cos(tilt)
    const targetY=!s.override&&pose?pose.h:surfaceY(floor,v.x,v.z)
    camera.near=Math.max(2,range*.1)
    camera.far=range+3200
    camera.position.set(-v.x+Math.sin(v.yaw)*offset,targetY+range*Math.sin(tilt),v.z-Math.cos(v.yaw)*offset)
    camera.lookAt(-v.x,targetY,v.z)
    camera.aspect=aspect
    camera.updateProjectionMatrix();camera.updateMatrixWorld()
    if(floor<0 && mode==='C' && bid && masked!==bid){
      const ring=footprints[bid-1].rings[0],bounds=box(ring)
      const [x,z,right,bottom]=bounds,ctx=mask.getContext('2d')!
      uniforms.rect.value.set(x,z,right-x,bottom-z)
      ctx.clearRect(0,0,256,256);ctx.beginPath()
      for(const p of ring)ctx.lineTo((p[0]-x)*256/(right-x),(p[1]-z)*256/(bottom-z))
      ctx.closePath();ctx.fill();maskTexture.needsUpdate=true;masked=bid
    }
    frustum.setFromProjectionMatrix(clipMatrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    for(const {level,body,depth,cluster} of groups){
      body.visible=mode!=='A'||level<=floor
      if(cluster&&body.visible){
        const n=cluster.update(frustum.planes)
        if(n!=null){
          const index=body.geometry.getIndex()!
          index.clearUpdateRanges()
          if(n){index.addUpdateRange(0,n);index.needsUpdate=true}
          body.geometry.setDrawRange(0,n)
        }
        body.visible=body.geometry.drawRange.count!==0
      }
      if(!depth)continue
      const blend=level>1||(mode==='B'&&level>floor)
      depth.visible=body.visible&&blend
      const mat=body.material as T.ShaderMaterial
      mat.depthWrite=!blend
      mat.stencilWrite=blend
    }
    uniforms.cut.value.set('ABC'.indexOf(mode),floor,bid,radius)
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
        if(((data.raster||((data.key==='the-lab'||data.key?.endsWith('factory'))&&s.override))&&m.floor!==floor)||!s.active.has(m.uid)||(mode==='A'&&m.floor>floor))continue
        const {base,tip,radius}=beacon(m.floor,v.range,surfaceY(m.floor,m.x,m.z)+.04)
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
        if(!visible(m,mode,floor,pose,radius))continue
        const [x,y]=project(m.x,surfaceY(m.floor,m.x,m.z)+.22,m.z)
        if(x<0||y<0||x>size.x||y>size.y)continue
        stamp.position.set(-m.x,surfaceY(m.floor,m.x,m.z)+.22,m.z);stamp.updateMatrix()
        goods.setMatrixAt(goods.count,stamp.matrix)
        goods.setColorAt(goods.count++,m.pinned.length?mint:m.needed?gold:silver)
        if(goods.count===goods.instanceMatrix.count)break
      }
      goods.instanceMatrix.needsUpdate=true
      if(goods.instanceColor)goods.instanceColor.needsUpdate=true
    }
    pathOverlay(s,t,size)
    for(const [level,sheet] of sheets)sheet.visible=level===(sheets.has(floor)?floor:1)
    renderer.render(scene,camera)
  }
  function dispose(){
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
    maskTexture.dispose();renderer.dispose()
  }
  return {project,surfaceY,size,draw,dispose,stats:()=>renderer.info.render}
}
