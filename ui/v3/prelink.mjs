import * as T from 'three'

// The shadow scene is empty until the first light selection. Compile matching
// material/instancing variants without allocating its compacted draw streams.
export function prelinkDepth(renderer,camera,scene,plantDepth){
 const subset=new T.Scene(),seen=new Set()
 function include(material,instanced,geometry){
  const key=material.id*2+Number(instanced)
  if(seen.has(key))return
  seen.add(key)
  const proxy=instanced?new T.InstancedMesh(geometry,material,0):new T.Mesh(geometry,material)
  subset.add(proxy)
 }
 for(const o of scene.children){
  if(o.isMesh&&o.customDepthMaterial&&o.layers.isEnabled(1))
   include(o.customDepthMaterial,!!o.isInstancedMesh,o.geometry)
 }
 // Plants are created on demand. Their shader only needs the instanced variant.
 if(plantDepth)include(plantDepth,true,new T.BufferGeometry())
 if(!seen.size)return
 // Three keys programs by output colour space. Compiling to the canvas
 // would miss the linear offscreen variant when the light first draws.
 const prior=renderer.getRenderTarget()
 const linear=new T.WebGLRenderTarget(1,1,{format:T.RedFormat,depthBuffer:false})
 try{
  renderer.setRenderTarget(linear)
  renderer.compile(subset,camera,scene)
 }finally{
  renderer.setRenderTarget(prior)
  linear.dispose()
 }
}

// KHR only signals link completion. Three still reads the info log on
// first use. Resolve that reflection once during loading, never while
// a depth link is pending or after its program has been disposed.
export function pollLinks(programs,depthStart,deadline){
 const pending=programs.filter(p=>p.isReady&&!p.isReady())
 const depth=programs.slice(depthStart)
 function poll(){
  if(performance.now()>=deadline)return true
  if(!pending.every(p=>!p.program||p.isReady()))return false
  for(const p of depth)if(p.program&&p.isReady?.())p.getUniforms?.()
  return true
 }
 if(!poll())return poll
}
