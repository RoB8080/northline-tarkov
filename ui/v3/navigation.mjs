import * as T from 'three'
import {supportGLSL} from './local-support.mjs'

// Never use the lowered wall rim as the walking limit. Include the small
// vertical tolerance between the surveyed slab and the agent's surface.
export function navBand(level){
 return [level.y-.35,level.detail??level.cut]
}

// Simultaneous cuts need a different vertical range in each building.
// Rasterize IDs once per selection, sampling the navigation height table.
// Nearest filtering keeps adjacent floors from interpolating into one another.
function owners(levels,region){
 const canvas=document.createElement('canvas')
 const size=2048
 canvas.width=canvas.height=size
 const ctx=canvas.getContext('2d')
 const values=new Float32Array(4*(levels.length+1))
 const shapes=levels.map(({b,l,shape,opening},i)=>{
  values.set([...navBand(l),l.supportRef??0,0],4*(i+1))
  return {id:i+1,size:b.size,shape:opening??shape??l.shape??b}
 })
 const bands=new T.DataTexture(values,levels.length+1,1,T.RGBAFormat,T.FloatType)
 bands.needsUpdate=true
 const [x,z,X,Z]=[0,1,2,3].map(i=>(i<2?Math.min:Math.max)(...shapes.map(s=>s.shape.box[i])))
 region.set(x,z,X-x,Z-z)
 ctx.setTransform(size/(X-x),0,0,size/(Z-z),-x*size/(X-x),-z*size/(Z-z))
 for(const {id,shape} of shapes.sort((a,b)=>b.size-a.size)){
  ctx.fillStyle='rgb('+(id&255)+','+(id>>8)+',0)'
  if(shape.paint){shape.paint(ctx);continue}
  for(const poly of shape.footprint){
   ctx.beginPath()
   for(const ring of poly){
    ring.forEach(([a,c],i)=>ctx[i?'lineTo':'moveTo'](a,c))
    ctx.closePath()
   }
   ctx.fill('evenodd')
  }
 }
 const map=new T.CanvasTexture(canvas)
 map.flipY=map.generateMipmaps=false
 map.magFilter=map.minFilter=T.NearestFilter
 return {map,bands}
}

export function navLayer(data,u){
 const geometry=new T.BufferGeometry()
 geometry.setAttribute('position',new T.BufferAttribute(data.xyz,3))
 const chunks=data.chunks??[]
 const stream=new T.BufferAttribute(data.index.slice(),1).setUsage(T.DynamicDrawUsage)
 geometry.setIndex(stream)
 const vp=new T.Matrix4(),frustum=new T.Frustum()
 for(const bin of chunks){
  const {min:a,max:b}=bin
  bin.bounds=new T.Box3(new T.Vector3(-b[0],a[1]+.065,a[2]),new T.Vector3(-a[0],b[1]+.065,b[2]))
  bin.active=true
 }
 let candidates=chunks
 function update(camera){
  if(!camera||!chunks.length)return
  frustum.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
  let changed=false
  for(const bin of candidates){
   const active=frustum.intersectsBox(bin.bounds)
   if(active!==bin.active){changed=true;bin.active=active}
  }
  if(!changed&&!dirty)return
  dirty=false
  let count=0
  for(const bin of candidates)if(bin.active){
   stream.array.set(data.index.subarray(bin.start,bin.start+bin.count),count)
   count+=bin.count
  }
  geometry.setDrawRange(0,count)
  stream.clearUpdateRanges()
  if(count){stream.addUpdateRange(0,count);stream.needsUpdate=true}
 }
 let dirty=true
 const uniforms={boardField:u.boardField,boardMist:u.boardMist,boardCut:u.boardCut,boardBox:u.boardBox,terrainBox:u.terrainBox,extentMask:u.extentMask,
  localSupport:u.localSupport??{value:null},winter:u.winter,foot:u.foot,storeys:{value:null},region:{value:new T.Vector4()},
  owners:{value:null},band:{value:new T.Vector2()},scope:{value:0}}
 const material=new T.ShaderMaterial({
  uniforms,transparent:true,forceSinglePass:true,side:T.DoubleSide,
  depthTest:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2,
  vertexShader:`
   varying vec3 survey;
   void main(){
    survey=position;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position+vec3(0.,.065,0.),1.);
   }`,
  fragmentShader:`
   ${supportGLSL}
   varying vec3 survey;
   uniform vec4 boardBox,region,terrainBox;
   uniform sampler2D boardField;
   uniform float boardCut;
   uniform vec2 boardMist;
   uniform vec2 band;
   uniform float winter;
   uniform int scope;
   uniform sampler2D foot,owners,storeys,extentMask;
   void main(){
    // survey is still in source XYZ. Test each fragment so long triangles
    // crossing a concave edge keep the part inside the playable area.
    vec2 mapUV=(survey.xz-terrainBox.xy)/terrainBox.zw;
    if(any(lessThan(mapUV,vec2(0.)))||any(greaterThan(mapUV,vec2(1.))))discard;
    if(textureLod(extentMask,mapUV,0.).g<.5)discard;
    float fog=0.;
    if(boardCut>=0.){
     float d=textureLod(boardField,(survey.xz-boardBox.xy)/boardBox.zw,0.).r*25.5;
     if(d>boardCut)discard;
     if(boardMist.y>boardMist.x)fog=smoothstep(boardMist.x,boardMist.y,d);
    }
    if(scope!=0){
     vec2 uv=(survey.xz-region.xy)/region.zw;
     if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))discard;
     vec2 limits=band;
     if(scope==1){
      if(texture2D(foot,uv).r>.52)discard;
     }else{
      vec4 cell=texture2D(owners,uv);
      int id=int(dot(round(cell.rg*255.),vec2(1.,256.)));
      if(cell.a<.5||id<1||id>=textureSize(storeys,0).x)discard;
      vec4 entry=texelFetch(storeys,ivec2(id,0),0),local;
      limits=entry.xy;
      if(supportAt(int(entry.z),survey,local))limits=vec2(local.x-.35,min(local.y,local.z));
     }
     if(survey.y<limits.x||survey.y>limits.y)discard;
    }
    vec3 mint=mix(vec3(.30,.94,.76),vec3(.08,.88,.73),winter);
    if(scope==0 && winter>.5){
     gl_FragColor=vec4(vec3(30.,126.,116.)/255.,.24);
    }else{
     gl_FragColor=vec4(mint,scope==0?.32:.42);
    }
    gl_FragColor.a*=1.-fog;
   }`
 })
 // The overlay scene is unreflected and excluded from shadow and ID passes.
 const mesh=new T.Mesh(geometry,material)
 mesh.scale.x=-1
 mesh.renderOrder=1
 mesh.frustumCulled=false
 let signature
 function releaseMasks(){
  for(const texture of [uniforms.owners,uniforms.storeys]){
   texture.value?.dispose()
   texture.value=null
  }
 }
 function select(key,levels){
  if(key===signature)return
  signature=key
  dirty=true
  const limits=levels.map(({b,l,shape,opening})=>({box:(opening??shape??l.shape??b)?.box,
   band:l.support?[l.support.bottom-.35,l.support.top]:navBand(l)}))
  candidates=!limits.length?chunks:chunks.filter(({min:a,max:c})=>limits.some(({box,band})=>
   a[1]<=band[1]&&c[1]>=band[0]&&(!box||a[0]<=box[2]&&c[0]>=box[0]&&a[2]<=box[3]&&c[2]>=box[1])))
  releaseMasks()
  // Underground apertures use the atlas, not the focus facade texture.
  const single=levels.length===1&&!levels[0].l.support&&(levels[0].ord??1)>0
  uniforms.scope.value=single?1:levels.length?2:0
  if(single){
   uniforms.region.value.copy(u.region.value)
   uniforms.band.value.fromArray(navBand(levels[0].l))
  }else if(levels.length){
   const {map,bands}=owners(levels,uniforms.region.value)
   uniforms.owners.value=map
   uniforms.storeys.value=bands
  }
 }
 function dispose(){
  mesh.removeFromParent()
  geometry.dispose()
  material.dispose()
  releaseMasks()
 }
 return {mesh,select,update,dispose}
}

function decodeWorker(){
 return new Worker(new URL('./nav-worker.mjs',import.meta.url),{type:'module'})
}

export function navigation(id,revision,overlay,u,invalidate,create=decodeWorker){
 let worker,layer,status='off',current,selection
 function stop(){
  worker?.terminate()
  worker=null
 }
 function load(){
  status='loading'
  const failed=()=>{stop();status='error';invalidate()}
  try{
   const pending=worker=create()
   pending.onerror=()=>{if(worker===pending)failed()}
   pending.onmessage=({data})=>{
    if(worker!==pending)return
    stop()
    if(data.error)return failed()
    layer=navLayer(data,u)
    layer.select(current,selection)
    overlay.add(layer.mesh)
    status='ready'
    invalidate()
   }
   pending.postMessage({id,revision,root:new URL('./maps/',document.baseURI).href})
  }catch{failed()}
 }
 function sync(enabled,key,levels,camera){
  if(!enabled){
   if(status!=='off')stop()
   if(layer)layer.mesh.visible=false
   status='off'
   return
  }
  current=key;selection=levels
  if(layer){
   layer.select(key,levels)
   layer.update(camera)
   layer.mesh.visible=true
   status='ready'
  }else if(status==='off')load()
 }
 return {sync,get status(){return status},dispose(){stop();layer?.dispose();layer=null;status='off'}}
}
