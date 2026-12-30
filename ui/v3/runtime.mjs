import {waterline} from './rim.mjs'
import {sandTable} from './diorama.mjs'
import {outerSection,writeWindows,writeOwnerLimits,writeStoreys,selectDecks,selectShells,writeShells} from './co-cut.mjs'
import {doorFrames} from './door-frames.mjs'
import {accessIndex} from './access.mjs'
import {zoneLayer} from './zones.mjs'
import {navigation} from './navigation.mjs'
import * as T from 'three'
import {LineSegments2} from 'three/addons/lines/LineSegments2.js'
import {LineSegmentsGeometry} from 'three/addons/lines/LineSegmentsGeometry.js'
import {LineMaterial} from 'three/addons/lines/LineMaterial.js'
import {meshJobs} from './jobs.mjs'
import {assemble,tileGround} from './model.mjs'
import {inOpening} from './aperture.mjs'
import {maskFor} from './terrain.mjs'
import {shaders} from './shader.mjs'
import {vegetation} from './vegetation.mjs'
import {screenRim} from './zone-rim.mjs'
import {drape,zoneSupport} from './support.mjs'
import {prepared} from './pack.mjs'
import {paintNavBounds} from './play.mjs'
import {supportTexture} from './local-support.mjs'
import {has,levelTarget,openingAt} from './focus.mjs'
export {prepared,loadScene,retire} from './pack.mjs'
export {clearMaps,warmMap} from './preload.mjs'
export {warmFieldWorker} from './fog-field.mjs'
export {sceneKey} from './play.mjs'

function extentLayer(extent,bounds,height){
 const {minX,minZ,maxX,maxZ}=bounds
 const canvas=document.createElement('canvas')
 const size=2048
 canvas.width=canvas.height=size
 const ctx=canvas.getContext('2d')
 ctx.fillStyle='black';ctx.fillRect(0,0,size,size)
 ctx.globalCompositeOperation='lighter'
 ctx.fillStyle='rgba(255,0,0,'+1/(1+extent.borders.length)+')'
 for(const rings of [...extent.clip,...extent.borders.map(r=>[r])]){
  ctx.beginPath()
  for(const ring of rings){
   ring.forEach(([x,z],i)=>ctx[i?'lineTo':'moveTo']((x-minX)*size/(maxX-minX),(z-minZ)*size/(maxZ-minZ)))
   ctx.closePath()
  }
  ctx.fill('evenodd')
 }
 const ring=extent.playable
 paintNavBounds(ctx,bounds,ring)
 const tex=new T.CanvasTexture(canvas);tex.flipY=false
 const points=[]
 if(ring.length){
  let a=ring.at(-1)
  for(const b of ring){
   const n=Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/2)
   for(let i=0;i<n;i++)for(const f of [i/n,(i+1)/n]){
    const x=T.MathUtils.lerp(a[0],b[0],f),z=T.MathUtils.lerp(a[1],b[1],f)
    points.push(-x,height(x,z)+.25,z)
   }
   a=b
  }
 }
 const lines=new T.Group()
 if(points.length){
  const g=new LineSegmentsGeometry().setPositions(points)
  for(const [width,color,opacity] of [[3.2,0x121519,.72],[1.35,0xead29a,.9]]){
   const line=new LineSegments2(g,new LineMaterial({linewidth:width,color,opacity,transparent:true,depthWrite:false,depthTest:false}))
   line.renderOrder=2+lines.children.length*.01
   lines.add(line)
  }
 }
 let survey=points,lastMin=-Infinity
 let projected=new Float32Array(points)
 return {tex,lines,ring,get points(){return projected},outline(minY,positions){
  if(positions)survey=positions
  if(minY===-Infinity)survey=points
  if(lastMin===minY&&!positions)return
  lastMin=minY
  // Never project the HUD line through a low inlet onto the wooden fascia.
  const visible=survey.map((v,i)=>i%3===1?Math.max(v,minY):v)
  if(!visible.length)return
  projected=new Float32Array(visible)
  lines.children[0]?.geometry.dispose()
  const g=new LineSegmentsGeometry().setPositions(visible)
  for(const line of lines.children)line.geometry=g
 }}
}

export function nativeScene(bin,renderer,overlay,invalidate){
 const pack=prepared(bin)
 if(!pack)return
 const {land,base,plants,play,buildings,byId,sites}=pack
 const scene=new T.Scene()
 scene.scale.x=-1
 const fx=shaders(renderer.getContext().getContextAttributes()?.antialias===true),{u}=fx
 const nav=navigation(base.map,pack.revision,overlay,u,invalidate)
 const doors=doorFrames(base.doors_v1,overlay)
 let patches=[],navLevels=[],visibleLevels=[],openings=[]
 const jobs=typeof Worker==='function'?meshJobs():null
 const world=assemble(base,bin,fx,buildings,pack.plan,jobs,invalidate)
 function restore(){world.restore();dirty=true;invalidate()}
 renderer.domElement?.addEventListener("webglcontextrestored",restore)
 if(world.faces!==base.stats.after)throw Error('Invalid scene triangle count')
 const {minX,minZ,maxX,maxZ,draw_terrain}=land.bounds
 const entries=buildings.flatMap(b=>b.levels.filter(l=>l.ord===1).map(l=>l.y)).sort((a,b)=>a-b)
 const datum=land.referenceY??entries[entries.length>>1]??0
 const solidStreet=draw_terrain===false&&!land.queryOnly
 const support=drape(base,bin,solidStreet?{height:()=>-Infinity}:land)
 const height=(x,z,ref=datum)=>{
  if(land.queryOnly)return land.surface(x,z,ref)??ref
  const y=support(x,z)
  return Number.isFinite(y)?y:datum
 }
 u.terrainBox.value.set(minX,minZ,maxX-minX,maxZ-minZ)
 if(!land.queryOnly&&draw_terrain!==false){
  const ground=new T.Mesh(land.g,fx.ground)
  ground.layers.enable(1)
  ground.customDepthMaterial=fx.depthGround
  land.spatial=tileGround(ground)
  attach(land.spatial)
  scene.add(ground)
 }
 // All light streams share the world's single Unity X reflection.
 function attach(spatial){
  spatial.casters.scale.x=1
  world.spatial.casters.add(spatial.casters)
 }
 scene.add(...world.nodes)
 const water=waterline(land.water.surfaces)
 const extent=extentLayer(play.extent,land.bounds,draw_terrain===false||land.queryOnly?()=>datum:(x,z)=>water(x,z,height(x,z)))
 overlay.add(extent.lines)
 u.extentMask.value=extent.tex
 const zones=zoneLayer(u,extent.ring)
 const rim=screenRim(u,extent.points)
 const receivers=zoneSupport(land,support,datum)
 u.zoneHeight.value=receivers.tex
 // Same instanced batches and draw passes. Rows 0/1 are the legacy owner
 // and paint records for the outer section, 2 holds owner limits,
 // 3/4 aperture bounds, 5 the actual underground cut and access offset.
 const width=pack.decks.size
 const records=new Float32Array(width*28)
 u.localSupport.value=supportTexture(buildings)
 const selected=records.subarray(0,width*8)
 const table=new T.DataTexture(records,width,7,T.RGBAFormat,T.FloatType)
 u.storeys.value=table
 const access=accessIndex(buildings)
 u.accessTable.value=access.texture
 let trees,signature,last=0,dirty=true,lastPlants=false,lastPeel,active
 let mounting=true
 const plinth=sandTable({field:pack.field,scene,u,land,water,buildings,datum,extent:play.extent,outline:extent.outline,
  change(filter,refresh){
   scene.background=u.boardSky.value
   if(refresh){
    for(const index of [world.spatial,land.spatial,trees?.spatial])index?.setBoundary(filter)
    dirty=true
   }
   if(!mounting)invalidate()
  }})
 mounting=false
 const allowed=new Map(sites.map(b=>[b.id,b]))
 function setWinter(value){
  u.winter.value=Number(value)
  u.groundTex.value=land.texture(value)
  if(plinth)plinth.season()
  else u.boardSky.value.set(value?'#121519':'#11171b')
  scene.background=u.boardSky.value
 }
 setWinter(false)
 function at(x,z,floor){
  return buildings.filter(b=>has(b,x,z)).sort((a,b)=>Number(a.below!==(floor<0))-Number(b.below!==(floor<0))||a.size-b.size)
 }
 function roomTarget(id,ordinal,x,z,range){
  const b=byId.get(id)
  const i=allowed.get(id)?.levels.findIndex(l=>l.ordinal===ordinal)
  if(!b||i==null||i<0)return
  const l=b.levels[i]
  const target=levelTarget(b,l,[x,l.y,z],range)
  target[1]=l.support?.at(target[0],target[2],l.y)?.floor_y??l.y
  return target
 }
 function surfaceY(floor,x,z,y){
  if(Number.isFinite(y))return y
  for(const b of at(x,z,floor)){
   const level=allowed.get(b.id).levels.find(l=>l.ordinal===floor)
   if(!level)continue
   const band=level.supportAt?.(x,z,level.floor_y)
   if(band)return band.floor_y
   if(!level.supportAt||has(b.levels.find(l=>l.ord===floor)?.shape??b,x,z))return level.floor_y
  }
  return height(x,z)
 }
 // POIs carry legacy building numbers. Resolve their membership in world space.
 function visible(point,cuts){
  if(!cuts||point.type==='site')return true
  const owner=byId.get(point.bid)
  const local=owner&&has(owner,point.x,point.z)&&cuts.has(owner.id)
  for(const [id,ord] of local?[[owner.id,cuts.get(owner.id)]]:cuts){
   const b=byId.get(id)
   if(!b||!has(b,point.x,point.z))continue
   const chosen=openings.find(a=>a.b===b&&a.ord===ord)
   const outer=chosen&&!inOpening(chosen,point.x,point.z)
   if(outer&&b.below){if(local)return false;continue}
   const floor=outer?outerSection({b,ord}).ord:ord
   const level=allowed.get(b.id).levels.find(l=>l.ordinal===floor)
   if(!level)continue
   if(Number.isFinite(point.y)){
    const band=level.supportAt?.(point.x,point.z,point.y)??level
    return point.y>=band.floor_y-.65&&point.y<=band.ceiling_y+.2
   }
   return !point.floor||point.floor===floor
  }
  return true
 }
 // Warm the largest busy ground floor after first paint. Other buildings
 // are prepared on focus. Limit speculation to one section per scene.
 let warmMask
 const warm=jobs&&setTimeout(()=>{
  if(u.house.value||world.pending)return
  let largest=0,wanted
  for(const b of buildings){
   const level=b.levels.find(l=>l.ord===1)
   if(!level)continue
   let n=0
   for(const {i,g} of world.structures(b.id))if(i.minY<level.cut&&i.maxY>level.low)n+=g.index.count
   if(n>largest){largest=n;wanted=[b.id,level.cut,level.low]}
  }
  if(largest>300000){
   world.prepare(...wanted)
   const b=byId.get(wanted[0]),l=b.levels.find(level=>level.ord===1)
   warmMask={l,texture:maskFor(b,l,world.structures(b.id))}
  }
 },1500)
 let shellCuts=new Map()
 // Cache the union of independent underground apertures across focus changes.
 // Each tile keeps its own datum, including for the shadow and picking passes.
 let apertureKey='',tiles=new Map()
 function apertures(rows){
  const key=rows.map(a=>a.b.id+'/'+a.i+'/'+(a.shape?.index??0)).join(',')
  if(key===apertureKey){
   for(const row of rows)row.opening=tiles.get(row.l).opening
   return
  }
  const previous=tiles
  tiles=new Map()
  apertureKey=key
  u.apertures.value?.dispose();u.apertures.value=null
  u.apertureCount.value=rows.length
  if(!rows.length)return
  const n=Math.ceil(Math.sqrt(rows.length)),side=Math.min(768,Math.floor(4096/n))
  const channels=rows.some(a=>(a.shape??a.b).footprint.some(p=>p.length>1))?2:1
  const size=side*n,pixels=new Uint8Array(size*size*channels).fill(255)
  rows.forEach((row,j)=>{
   const {b,l,shape,i}=row
   let tile=previous.get(l)
   if(!tile||tile.shape!==shape||tile.side!==side){
    const t=maskFor(b,shape?{...l,shape,index:i,extent:l.shape.box}:l,world.structures(b.id),side-2)
    tile={shape,side,image:t.image,...t.userData}
    t.dispose()
   }
   tiles.set(l,tile)
   row.opening=tile.opening
   const {width:w,height:h,data}=tile.image
   const x=(j%n)*side+1,y=Math.floor(j/n)*side+1
   for(let r=0;r<h;r++){
    const start=(y+r)*size+x
    if(channels===1)pixels.set(data.subarray(r*w,r*w+w),start)
    else for(let k=0;k<w;k++){
     pixels[(start+k)*2]=data[r*w+k]
     pixels[(start+k)*2+1]=tile.inner?.[r*w+k]??0
    }
   }
   records.set(tile.region,4*(3*width+j))
   records.set([x,y,w,h],4*(4*width+j))
  })
  const tex=new T.DataTexture(pixels,size,size,channels===2?T.RGFormat:T.RedFormat)
  tex.magFilter=tex.minFilter=T.LinearFilter;tex.needsUpdate=true
  u.apertures.value=tex
 }
 let pending=false,lastTable,lastOwner,lastX,lastZ
 const targets=new Map()
 function select(frame){
  const {bid,mode,view}=frame
  const cuts=mode==='D'?frame.cuts:new Map()
  // Independently selected tables are immutable until an edit or zoom transition.
  if(frame.independent&&!pending&&cuts===lastTable&&bid===lastOwner&&
     (view.x===lastX&&view.z===lastZ||!openings.some(({l,shape})=>l.components&&openingAt(l,view.x,view.z,shape)!==shape))){
   lastX=view.x;lastZ=view.z;return
  }
  lastX=view.x;lastZ=view.z
  lastTable=frame.independent?cuts:undefined;lastOwner=bid
  const levels=[]
  for(const site of sites){
   const ord=cuts?.get(site.id)
   if(ord==null)continue
   const b=byId.get(site.id)
   const i=site.levels.findIndex(l=>l.ordinal===ord)
   if(i>=0)levels.push({b,l:b.levels[i],i,ord:site.levels[i].ordinal})
  }
  const below=levels.filter(a=>a.ord<0)
  for(const a of below){
   const prev=targets.get(a.l)
   a.shape=openingAt(a.l,view.x,view.z,prev)
   if(a.shape)targets.set(a.l,a.shape)
  }
  const candidates=below.length?below:levels
  const rank=a=>Math.hypot(a.b.x-view.x,a.b.z-view.z)-(has(a.l.shape??a.b,view.x,view.z)?10000:0)
  active=levels.find(a=>a.b.id===bid)
  if(!active&&!frame.independent)active=candidates.sort((a,b)=>rank(a)-rank(b))[0]
  const key=[active?.b.id,frame.independent,...levels.map(a=>a.b.id+'/'+a.i+'/'+(a.shape?.index??0))].join(',')
  if(key===signature&&!pending)return
  // Keep trusses above an adjacent cut out of the occupied layer.
  for(const a of levels)a.rim=!frame.independent&&a!==active&&a.ord>0?Math.min(a.l.cut,a.l.y+1.45):a.l.cut
  // Prepare proxies for the highest visible section. Preparing only the
  // basement here loses the ground storey before the GPU can mask it.
  const outer=levels.map(outerSection)
  const surface=active&&outer[levels.indexOf(active)]
  const gates=selectShells(pack.decks.shells,outer,surface)
  const limits=surface?.l.support
  const high=limits?.top??surface?.l.cut,low=limits?.low??surface?.l.low
  pending=!world.prepare(surface?.b.id??0,high,low,gates)
  if(pending||key===signature)return
  signature=key;dirty=true
  navLevels=levels
  openings=below
  visibleLevels=[...outer.filter((a,i)=>a!==levels[i]),...levels]
  writeStoreys(selected,outer,access.offsets)
  apertures(below)
  writeOwnerLimits(records,width,levels,below)
  writeWindows(records,width,below,access.offsets)
  // Row 6 has sparse owner references and dense window references.
  // Both address geometry within the selected ordinal, never a sub-floor.
  const fields=records.subarray(24*width)
  fields.fill(0)
  for(const a of levels){
   fields[4*a.b.id]=a.l.supportRef??0
   fields[4*a.b.id+3]=a.l.verticalRef??0
  }
  for(const [j,a] of below.entries()){
   fields[4*j+1]=a.l.supportRef??0
   fields[4*j+2]=a.l.support?.bottom??a.l.y
  }
  shellCuts=gates
  writeShells(selected,gates)
  selectDecks(selected,pack.decks.groups,active?.b.id)
  table.needsUpdate=true
  const {b,l,i}=surface??{}
  u.house.value=b?.id??0
  u.baseY.value=l?.y??0
  u.lowY.value=low??999
  u.cutY.value=high??999
  u.detailY.value=limits?.top??l?.detail??999
  u.focusSupport.value=surface?.l.supportRef??0
  u.focusField.value=limits
  u.focusVertical.value=active?.l.vertical
  u.viewFloor.value=i??-1
  u.below.value=Number(surface?.ord<0)
  u.foot.value?.dispose();u.foot.value=null
  if(l&&surface.ord>0){
   if(warmMask?.l===l){
    u.foot.value=warmMask.texture
    warmMask=null
   }else u.foot.value=maskFor(b,l,world.structures(b.id))
   u.region.value.fromArray(u.foot.value.userData.region)
  }
 }
 function paint(camera,includeDepth=false){
  if(!includeDepth)renderer.info.reset()
  renderer.render(scene,camera)
  renderer.autoClear=false
  try{renderer.render(overlay,camera)}finally{renderer.autoClear=true}
 }
 renderer.info.autoReset=false
 function draw(camera,aim,frame,t,flags,submit){
  const dt=T.MathUtils.clamp(t-last,.001,.1);last=t
  const {range}=frame.view
  if(u.boardMist.value.y>u.boardMist.value.x)u.boardAir.value.x=T.MathUtils.smoothstep(range,70,850)
  u.eye.value.copy(camera.position);u.aim.value.copy(aim)

  u.peel.value=flags.includes('no-peel')?0:1
  const plantsOn=flags.includes('vegetation')&&plants.length>0
  if(plantsOn&&!trees){
   trees=vegetation(plants,fx.plants)
   for(const mesh of trees.nodes){
    mesh.layers.enable(1)
    mesh.customDepthMaterial=fx.depthPlants
   }
   attach(trees.spatial)
   plinth?.attach(trees.spatial)
   scene.add(...trees.nodes)
  }
  trees?.show(plantsOn)
  if(trees)trees.spatial.casters.visible=plantsOn
  select(frame)
  zones.sync(patches,signature,visibleLevels)
  if(u.zoneSize.value){
   receivers.sync(patches)
   rim.update(camera,renderer.domElement.width,renderer.domElement.height,extent.points)
  }
  doors.sync(!pending&&range<190&&!flags.includes('hide-doors'),signature,visibleLevels,openings)
  nav.sync(flags.includes('ai-nav'),signature,visibleLevels,camera)
  const focus=u.house.value
  const moving=world.reveal(focus,dt,camera,shellCuts)
  if(moving)invalidate()
  renderer.info.reset()
  const refresh=dirty||moving||lastPlants!==plantsOn||lastPeel!==u.peel.value
  const fading=fx.shadows(renderer,world.spatial.casters,aim,range,(light,lod)=>{
   world.spatial.update(light,camera.position,focus,true,lod)
   land.spatial?.update(light,camera.position,0,true)
   if(plantsOn)trees.spatial.update(light,camera.position,0,true)
  },refresh,t)
  if(fading)invalidate()
  dirty=moving;lastPeel=u.peel.value;lastPlants=plantsOn
  land.spatial?.update(camera,camera.position,0)
  world.fade(camera.position,aim,frame.mode==='D'?focus:0)
  // The detail budget is in CSS pixels, never the MSAA/DPR backing dimensions.
  const viewportHeight=renderer.domElement.height/renderer.getPixelRatio()
  const exterior=!pending&&!frame.bid
  world.spatial.update(camera,camera.position,focus,false,0,viewportHeight,frame.cuts,exterior)
  if(plantsOn)trees.spatial.update(camera,camera.position,0)
  submit?.()
  paint(camera,true)
 }
 function pick(cam,x,y){
  const {id,depth}=fx.pick(renderer,scene,cam,x*renderer.domElement.clientWidth,y*renderer.domElement.clientHeight)
  if(!depth)return
  const pos=new T.Vector3(2*x-1,1-2*y,.5).unproject(cam).sub(cam.position)
  pos.multiplyScalar(depth/pos.dot(cam.getWorldDirection(new T.Vector3()))).add(cam.position)
  const site=allowed.get(id)
  const chosen=navLevels.find(row=>row.b.id===id&&row.ord<0)
  const local=chosen&&inOpening(chosen,-pos.x,pos.z)
  const level=site?.levels[local?chosen.i:selected[4*id+3]?selected[4*id+1]:-1]
  const sealed=(level?[level]:site?.levels)?.some(l=>l.sealedAt?.(-pos.x,pos.z,pos.y))
  return {id,pos,sealed}
 }
 let released=false
 function dispose(){
  if(released)return
  released=true
  renderer.domElement?.removeEventListener("webglcontextrestored",restore)
  plinth?.dispose()
  zones.dispose()
  nav.dispose()
  access.texture?.dispose()
  const geometries=new Set(),materials=new Set()
  function collect(o){
   if(o.isInstancedMesh)o.dispose()
   if(o.geometry&&o.geometry!==land.g)geometries.add(o.geometry)
   for(const m of [o.material,o.userData.pick].flat())if(m?.dispose)materials.add(m)
  }
  clearTimeout(warm)
  warmMask?.texture.dispose()
  world.spatial.casters.traverse(collect)
  scene.traverse(collect)
  extent.lines.traverse(collect)
  overlay.remove(extent.lines)
  scene.clear()
  world.release(geometries)
  for(const g of geometries)g.dispose()
  u.localSupport.value?.dispose()
  u.apertures.value?.dispose();u.foot.value?.dispose();receivers.dispose();rim.dispose();table.dispose();extent.tex.dispose()
  fx.dispose(materials);land.dispose()
  world.spatial.casters.clear()
  renderer.renderLists.dispose()
  renderer.info.autoReset=true
 }
 // Poll links on the existing frame loop, so switching scenes also cancels
 // the wait. Do not reparent, render or upload any geometry during warm-up.
 function warmup(camera){
  if(!renderer.extensions?.has('KHR_parallel_shader_compile'))return
  const subset=new T.Scene(),seen=new Set()
  for(const o of scene.children){
   if(!o.isMesh||o.userData.sectionPass)continue
   const key=Number(!!o.isInstancedMesh)+':'+[o.material].flat().map(m=>m.id).join(',')
   if(seen.has(key))continue
   seen.add(key)
   subset.children.push(o)
  }
  renderer.compile(subset,camera,scene)
  const pending=renderer.info.programs.filter(p=>p.isReady&&!p.isReady())
  if(!pending.length)return
  const deadline=performance.now()+8000
  return ()=>performance.now()>=deadline||pending.every(p=>!p.program||p.isReady())
 }
 return {warmup,setZones(pieces){patches=pieces},get doors(){return doors.active},get sectionPending(){return pending},get navStatus(){return nav.status},sites,roomTarget,visible,surfaceY,height,pick,draw,paint,dispose,setWinter,
  groundCut:(x,z)=>openings.some(row=>inOpening(row,x,z)),
  includes:(id,x,z)=>{const b=byId.get(id);return b&&has(b,x,z)}}
}
