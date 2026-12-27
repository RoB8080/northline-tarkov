import * as T from 'three'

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
 const values=new Float32Array(2*(levels.length+1))
 const shapes=levels.map(({b,l},i)=>{
  values.set(navBand(l),2*(i+1))
  return {id:i+1,size:b.size,shape:l.shape??b}
 })
 const bands=new T.DataTexture(values,levels.length+1,1,T.RGFormat,T.FloatType)
 bands.needsUpdate=true
 const [x,z,X,Z]=[0,1,2,3].map(i=>(i<2?Math.min:Math.max)(...shapes.map(s=>s.shape.box[i])))
 region.set(x,z,X-x,Z-z)
 ctx.setTransform(size/(X-x),0,0,size/(Z-z),-x*size/(X-x),-z*size/(Z-z))
 for(const {id,shape} of shapes.sort((a,b)=>b.size-a.size)){
  ctx.fillStyle='rgb('+(id&255)+','+(id>>8)+',0)'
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
 geometry.setIndex(new T.BufferAttribute(data.index,1))
 const uniforms={terrainBox:u.terrainBox,extentMask:u.extentMask,
  winter:u.winter,foot:u.foot,storeys:{value:null},region:{value:new T.Vector4()},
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
   varying vec3 survey;
   uniform vec4 region,terrainBox;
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
      limits=texelFetch(storeys,ivec2(id,0),0).rg;
     }
     if(survey.y<limits.x||survey.y>limits.y)discard;
    }
    vec3 mint=mix(vec3(.30,.94,.76),vec3(.08,.88,.73),winter);
    if(scope==0 && winter>.5){
     gl_FragColor=vec4(vec3(30.,126.,116.)/255.,.24);
    }else{
     gl_FragColor=vec4(mint,scope==0?.32:.42);
    }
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
  releaseMasks()
  uniforms.scope.value=Math.min(levels.length,2)
  if(levels.length===1){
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
 return {mesh,select,dispose}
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
 function sync(enabled,key,levels){
  if(!enabled){
   if(status!=='off')stop()
   if(layer)layer.mesh.visible=false
   status='off'
   return
  }
  current=key;selection=levels
  if(layer){
   layer.select(key,levels)
   layer.mesh.visible=true
   status='ready'
  }else if(status==='off')load()
 }
 return {sync,get status(){return status},dispose(){stop();layer?.dispose();layer=null;status='off'}}
}
