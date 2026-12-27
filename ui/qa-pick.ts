import * as T from 'three'
import {approachDepth,retainingDepth} from './cutaway'
import {geometry} from './geometry'
import {contains} from './model'
import type {board} from './scene'
export type Board=ReturnType<typeof board>
const point=(p:T.Vector3)=>({x:p.x,y:p.y,z:p.z})
type Span={index:number;start:number;count:number}
const spans=new WeakMap<object,Span[]>()
export function pick(engine:Board,u:number,v:number){
 const {camera,data,geo,landscape,bunker,entrance,lowerStreet,frame,footprints}=engine.qa!
 if(!frame)return
 const {floor,mode,override,bid,radius,player,view}=frame
 const raycaster=new T.Raycaster()
 raycaster.setFromCamera(new T.Vector2(u*2-1,1-v*2),camera)
 const ray=raycaster.ray
 const actor=player?{x:player.x,z:player.z}:null
 if(engine.native){
  const h=engine.native.pick(camera,u,v)
  if(!h)return
  const {pos,id}=h
  const site=engine.sites.find(b=>b.id===id)
  const kind=h.sealed?'sealed':site?'structure':'terrain'
  return {mapId:data.key,floor,cut:{mode,override,bid,radius,actor,sections:frame.cuts?[...frame.cuts]:undefined},scene:point(pos),
   world:{x:-pos.x,y:pos.y,z:pos.z},heightReference:'world',layer:site?.key??kind,kind,featureId:site?.key??kind,featureIndex:undefined,
   building:id||undefined,hitFloor:frame.cuts?.get(id)??floor,triangle:-1,paintTriangle:undefined,
   camera:{position:point(camera.position),target:point(engine.qa.target),zoom:camera.zoom,fov:camera.fov,near:camera.near,far:camera.far,
    aspect:camera.aspect,width:engine.size.x,height:engine.size.y,view:{x:view.x,z:view.z,pitch:view.pitch,yaw:view.yaw,range:view.range}},screen:{u,v}}
 }
 const distance=(x:number,z:number)=>Math.hypot(x+(actor?.x??10000),z-(actor?.z??10000))
 const hidden=(level:number,id:number,p:T.Vector3)=>{
  if(engine.qa.faded(id,level,p.y))return true
  if(mode==='D')return level>engine.qa.limits[id]||(level>=0&&engine.qa.clippedAt(p,false))
  if(level<=floor)return false
  if(mode==='A')return true
  if(mode==='B')return distance(p.x,p.z)<=radius
  if(!bid)return false
  return id===bid||(!id&&floor<0&&!!footprints[bid-1]&&contains([-p.x,p.z],footprints[bid-1].rings[0]))
 }
 const pos=geo.getAttribute('position'),info=geo.getAttribute('info'),trim=geo.getAttribute('trimHeight')
 const a=new T.Vector3(),b=a.clone(),c=a.clone(),p=a.clone(),hit=a.clone()
 let nearest=Infinity,index=-1,triangle=-1,attachment=0,attachedLevel=0
 function accept(level:number,id:number,i:number,face:number,owner=0,ownerLevel=0){
  if(hidden(level,id,p))return
  const d=p.distanceTo(camera.position)
  if(d>nearest+1e-6||Math.abs(p.clone().project(camera).z)>1)return
  nearest=d;hit.copy(p);index=i;triangle=face;attachment=owner;attachedLevel=ownerLevel
 }
 if(landscape?.visible)for(const h of raycaster.intersectObject(landscape,true)){
  if(!h.object.visible)continue
  const sections=(h.object as T.Mesh).geometry?.getAttribute('section')
  const owner=sections&&h.face?sections.getX(h.face.a):0
  const level=owner&&h.face?sections.getY(h.face.a):0
  if(owner&&hidden(level,owner,h.point))continue
  const native=h.object===landscape,rock=h.object.name==='rocks_lowpoly'
  const depth=native?approachDepth+(h.uv&&h.uv.x<0?retainingDepth*(1-h.uv.y):0):0
  if(mode==='D'&&(native||h.object.name==='street'||rock)&&engine.qa.clippedAt(h.point,rock,depth))continue
  if(h.object.userData.visibleAt&&!h.object.userData.visibleAt(h.point))continue
  p.copy(h.point);accept(1,0,h.object===landscape||h.object.name==='threshold'?-2:h.object.name==='props_lowpoly'?-6:h.object.name==='rocks_lowpoly'?-5:h.object===landscape.children[0]?-3:-4,originalFace(h),owner,level)
 }
 if(lowerStreet?.visible)for(const h of raycaster.intersectObject(lowerStreet)){
  p.copy(h.point);accept(-1,0,-4,originalFace(h))
 }
 if(entrance?.visible)for(const h of raycaster.intersectObject(entrance)){
  p.copy(h.point);accept(1,0,-8,originalFace(h))
 }
 if(bunker?.visible)for(const h of raycaster.intersectObject(bunker)){
  p.copy(h.point);accept(-1,0,-7,originalFace(h))
 }
 function originalFace(h:T.Intersection){
  const id=h.faceIndex??-1
  return (h.object as T.Mesh).geometry.userData.sourceFaces?.[id]??id
 }
 const start=landscape?data.terrain!.groundVertices:0
 function vertex(q:T.Vector3,j:number,level:number,id:number){
  q.fromBufferAttribute(pos,j)
  if(trim.getX(j)>0&&mode==='D'&&frame!.cuts?.get(id)===level)q.y-=trim.getX(j)
  else if(trim.getX(j)>0&&(level<0?1:Math.floor(level)+1)>floor&&
    (mode==='A'||(mode==='C'&&bid>0&&bid===id)||(mode==='B'&&distance(q.x,q.z)<radius)))q.y-=trim.getX(j)
  return q
 }
 function testTriangle(i:number){
  const l=info.getX(i),id=info.getY(i)
  if(mode==='A'&&l>floor)return
  if(ray.intersectTriangle(vertex(a,i,l,id),vertex(b,i+1,l,id),vertex(c,i+2,l,id),false,p))accept(l,id,i,i/3)
 }
 // Use the same compacted indices as the last visible frame. The vertex
 // offsets still refer to the original mesh, including compiler pick spans.
 if(engine.qa.groups.length){
  for(const {body} of engine.qa.groups){
   if(!body.visible)continue
   const g=body.geometry,ids=g.getIndex()!.array
   const count=Math.min(ids.length,g.drawRange.count)
   for(let i=0;i<count;i+=3)testTriangle(ids[i])
  }
 }else for(let i=start;i<pos.count;i+=3)testTriangle(i)
 if(index===-1){
  const h=engine.qa.target.y
  if(!ray.intersectPlane(new T.Plane(new T.Vector3(0,1,0),-h),hit))return
 }
 // Resolve the uppermost SVG material on a terrain or support hit.
 let paintIndex:number|undefined
 if(index===-4||(index===-2&&!data.key.startsWith('ground-zero'))){
  const tint=geo.getAttribute('tint'),col=new T.Color()
  for(let i=(data.terrain?.groundVertices??0)-3;i>=0;i-=3){
   a.fromBufferAttribute(pos,i);b.fromBufferAttribute(pos,i+1);c.fromBufferAttribute(pos,i+2)
   const side=(q:T.Vector3,t:T.Vector3)=>(t.x-q.x)*(hit.z-q.z)-(t.z-q.z)*(hit.x-q.x)
   const u=side(a,b),v=side(b,c),w=side(c,a)
   if(Math.abs(u+v+w)<1e-7||Math.min(u,v,w)<0&&Math.max(u,v,w)>0)continue
   const rgb=col.fromBufferAttribute(tint,i).getHex()
   if(rgb!==0x3e4041&&rgb!==0x292c29){paintIndex=i;break}
  }
 }
 const lookup=paintIndex??index
 let list=spans.get(data)
 if(!list&&lookup>=0){
  // Reconstruct the compiler's emission ranges once, without storing extra mesh IDs in production.
  const ranges:Span[]=[]
  geometry(data.features,row=>ranges.push(row)).dispose()
  spans.set(data,ranges);list=ranges
 }
 const featureIndex=list?.find(r=>lookup>=r.start&&lookup<r.start+r.count)?.index
 const item=featureIndex==null?undefined:data.features[featureIndex]
 const parts=(index===-8?entrance:index===-7?bunker:index===-6?landscape?.getObjectByName('props_lowpoly'):index===-5?landscape?.getObjectByName("rocks_lowpoly"):landscape?.children[0]) as T.Mesh|undefined
 const part=index===-3||index<=-5?(parts?.geometry.userData.parts as [number,string,string][]).filter(r=>r[0]<=triangle).at(-1):undefined
 const kind=item?.kind??part?.[1]??(index===-4?'support':index===-2?'terrain':'floor-plane')
 const floorRef=item?.altitude!=null?item:data.features.find(f=>f.level===(item?.level||floor)&&
   f.kind==='floor'&&f.altitude!=null&&f.baseY!=null&&contains([-hit.x,hit.z],f.rings[0]))
 const datum=floorRef?.altitude!=null&&floorRef.baseY!=null?floorRef.altitude-floorRef.baseY:undefined
 const target=engine.qa.target
 return {mapId:data.key,floor,cut:{mode,override,bid,radius,actor,sections:frame.cuts?[...frame.cuts]:undefined},scene:point(hit),
  world:{x:-hit.x,y:hit.y+(datum??0),z:hit.z},
  heightReference:datum!=null||landscape?'world':'relative',
  ...(item?.feature==='portal_leaf'?{state:item.state??'unknown',source:item.source}:
      part?.[1]==='portal_leaf'?parts?.geometry.userData.leaves?.get(part[2]):{}),
  layer:item?.group??kind,kind:item?.feature??kind,featureId:item?.source??item?.stairId??item?.tower??part?.[2]??featureIndex??kind,featureIndex,
  building:item?.tower??item?.bid??(attachment||undefined),hitFloor:index===-7?-1:item?.level||attachedLevel||floor,paintTriangle:paintIndex==null?undefined:paintIndex/3,triangle,
  camera:{position:point(camera.position),target:point(target),zoom:camera.zoom,fov:camera.fov,near:camera.near,far:camera.far,
   aspect:camera.aspect,width:engine.size.x,height:engine.size.y,view:{x:view.x,z:view.z,pitch:view.pitch,yaw:view.yaw,range:view.range}},
  screen:{u,v}}
}
export function screenshot(canvas:HTMLCanvasElement,u:number,v:number){
 const c=document.createElement('canvas')
 const k=Math.min(1,1120/Math.max(canvas.width,canvas.height))
 c.width=Math.round(canvas.width*k);c.height=Math.round(canvas.height*k)
 const ctx=c.getContext('2d')!
 ctx.fillStyle='#181915';ctx.fillRect(0,0,c.width,c.height)
 ctx.drawImage(canvas,0,0,c.width,c.height)
 ctx.translate(u*c.width,v*c.height)
 for(const w of [5,3]){
  ctx.lineWidth=w;ctx.strokeStyle=w===5?'#290a07':'#ff443b'
  ctx.beginPath();ctx.arc(0,0,17,0,Math.PI*2)
  for(let i=0;i<4;i++){ctx.moveTo(0,9);ctx.lineTo(0,26);ctx.rotate(Math.PI/2)}
  ctx.stroke()
 }
 return c.toDataURL('image/png').split(',')[1]
}
