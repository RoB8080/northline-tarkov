import {facadePlanes,rearFace,turnRear} from './focus.mjs'
import {sectionPass} from './shader.mjs'
import {markWalkovers,rampSupports,supportField,verticalPart} from './local-support.mjs'
import {coverMargin} from './indoor.mjs'
import * as T from 'three'

export function prototype(p,bin,mirror=false){
 const Index=p.index_type==='uint32'?Uint32Array:Uint16Array
 if(!['uint32','uint16'].includes(p.index_type)||p.index_count%3||p.vertex_count<3)throw Error('无效原型 '+p.prototype_id)
 for(const v of [p.position_offset,p.normal_offset,p.index_offset])if(!Number.isInteger(v)||v%4)throw Error('未对齐的数据')
 let pos=new Float32Array(bin,p.position_offset,p.vertex_count*3)
 let n=new Int16Array(bin,p.normal_offset,p.vertex_count*3)
 let ix=new Index(bin,p.index_offset,p.index_count)
 for(let i=0;i<ix.length;i++)if(ix[i]>=p.vertex_count)throw Error('索引超界')
 if(mirror){
  pos=pos.slice();n=n.slice();ix=ix.slice()
  for(let i=0;i<pos.length;i+=3){pos[i]=-pos[i];n[i]=Math.min(32767,-n[i])}
  for(let i=0;i<ix.length;i+=3){const a=ix[i];ix[i]=ix[i+1];ix[i+1]=a}
 }
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.BufferAttribute(pos,3))
 g.setAttribute('normal',new T.BufferAttribute(n,3,true))
 g.setIndex(new T.BufferAttribute(ix,1))
 return g
}
const reflect=new T.Matrix4().makeScale(-1,1,1)
// Tag: owner, cut behaviour, local support Y, prop storey or structural top. Keep roles independent
// of repeated prototype geometry, even when the same object has both uses.
// An open flight has no solid cross-section. Its treads can remain
// visible above the ordinary cut, so never close their gaps with wall ink.
export function needsSectionCap(i){
 return i.category!=='stairs'&&!i.walkover
}
export function cutRole(i){
 if(i.cut_role==='structure')return 1
 if(i.cut_role==='overhead')return 2
 if(i.cut_role==='interior_prop')return 0
 if(i.category==='roof')return 2
 if(/^(wall|window|door|structure|fence|floor|column|pillar)$/.test(i.category))return 1
 return Number(i.category==='prop'&&i.maxY-i.minY>2.4)
}
function tag(i){
 const role=cutRole(i)
 // Structures never change visibility by ordinal. Their spare component
 // identifies the top of a neighbouring slab without a fifth attribute.
 // Negative values below -1 identify a same-level walkover in the spare structural slot.
 const upper=i.walkover?-2-i.cut_floor:role===1&&['floor','structure','road'].includes(i.category)?i.maxY:1e5
 // Keep the integer role. The first three fractional bits encode the
 // finish and the next three the kind of vertical passage geometry.
 // The same source classification must reach CPU culling and both batches.
 const finish=role===1&&i.category==='stairs'?0.125:
  role===1&&i.category==='wall'?0.25:role===0&&i.category==='prop'?0.375:0
 const part=verticalPart(i)
 const origin=part===1?i.minY:(i.cut_floor_y??i.minY)
 return [i.building_id,4*(i.deckSlot??0)+role+finish+part/64,origin,
  role===1?upper+(i.shellSlot??0):(Number.isInteger(i.cut_floor)?i.cut_floor:-1)]
}
function group(map,key,item){
 if(!map.has(key))map.set(key,[])
 map.get(key).push(item)
}
// Non-repeating geometry uses spatial batches instead of a draw per unique mesh.
// One immutable typed packet per spatial batch. Never transfer the map buffer
// itself: picking, floor queries and other windows still need those prototypes.
function bake(rows,record=false){
 const parts=[]
 let nv=0,ni=0
 for(const {g} of rows){nv+=g.attributes.position.count;ni+=g.index.count}
 const positions=new Float32Array(nv*3),normals=new Int16Array(record?0:nv*3)
 const slot=record?null:new (rows.at(-1)?.slot>65535?Float32Array:Uint16Array)(nv)
 const index=nv<=65535?new Uint16Array(ni):new Uint32Array(ni)
 const road=record?null:new Uint8Array(nv)
 const n=new T.Vector3(),m=new T.Matrix3()
 let first=0,offset=0
 for(const {g,mt,i,slot:id,lane=roadSurface(i)} of rows){
  const {position,normal}=g.attributes
  const p=position.array,raw=normal?.array
  if(record)parts.push({start:offset,end:offset+g.index.count,minY:i.minY,maxY:i.maxY,source:g})
  m.getNormalMatrix(mt)
  if(!record){slot.fill(id,first,first+position.count);road.fill(lane,first,first+position.count)}
  for(let j=0;j<position.count;j++){
   const a=j*3,b=(first+j)*3
   n.fromArray(p,a).applyMatrix4(mt).toArray(positions,b)
   if(record)continue
   n.set(Math.max(raw[a]/32767,-1),Math.max(raw[a+1]/32767,-1),Math.max(raw[a+2]/32767,-1))
    .applyMatrix3(m).normalize().multiplyScalar(32767).toArray(normals,b)
  }
  const ix=g.index.array
  for(let j=0;j<ix.length;j++)index[offset++]=first+ix[j]
  first+=position.count
 }
 return {index,slot,positions,normals,road,parts}
}
function geometry({index,slot,positions,normals,road,parts,sphere}){
 const out=new T.BufferGeometry()
 out.setIndex(new T.BufferAttribute(index.slice(),1))
 out.setAttribute('position',new T.BufferAttribute(positions,3))
 if(slot){
  out.setAttribute('normal',new T.BufferAttribute(normals,3,true))
  out.setAttribute('roadway',new T.BufferAttribute(road,1))
  out.setAttribute('materialSlot',new T.BufferAttribute(slot,1))
 }
 if(sphere)out.boundingSphere=new T.Sphere(new T.Vector3().fromArray(sphere),sphere[3])
 if(parts.length)out.userData.parts=parts
 return out
}
// Use a per-fragment upper limit even if the source floor spans several storeys.
export function roadSurface(i){
 if(i.category==='floor'&&i.building_id&&cutRole(i)===1&&Number.isFinite(i.cut_floor_y))return 5
 if(i.category==='roof'&&i.building_id&&cutRole(i)===1)return 4
 if(i.category==='water')return 2
 if(['road','bridge','street','pavement'].includes(i.category))return 1
 // Thin outdoor skins can sit just above a road without being tagged as
 // pavement. Only the fragments directly supported by a deck receive ink.
 if(!i.building_id&&['floor','prop','structure'].includes(i.category)&&i.maxY-i.minY<=.30)return 3
 return 0
}
// Derive one view-space fade factor per building, never per window or
// per fragment. Ownership for picking and storey selection stays unchanged.
export function upperGroups(items,sites){
 const limits=new Map(sites.filter(b=>!b.below).map(b=>{
  const l=b.levels.at(-1)
  return [b.id,Math.max(l.cut,b.ceiling_y?.at(-1)??l.cut)]
 }))
 const owners=new Map(),shells=new Map(),result=new Map()
 const surveyed=items.some(i=>Number.isFinite(i.upper_shell_y))
 const envelope=i=>({id:i.building_id,a:i.aabb_min.slice(),b:i.aabb_max.slice()})
 const eligible=i=>!['water','road','street','bridge','pavement'].includes(i.category)
 for(const i of items){
  if(!eligible(i))continue
  if(i.building_id){
   if(!limits.has(i.building_id))continue
   let g=owners.get(i.building_id)
   if(!g){g=envelope(i);owners.set(i.building_id,g)}
   for(let k=0;k<3;k++){
    g.a[k]=Math.min(g.a[k],i.aabb_min[k]);g.b[k]=Math.max(g.b[k],i.aabb_max[k])
   }
   if(Number.isFinite(i.upper_shell_y)){
    g.measured=true
    g.podium=Math.max(g.podium??-Infinity,i.upper_shell_y)
   }
  }else if(!i.shellRoot&&(Number.isFinite(i.upper_shell_y)||!surveyed&&i.maxY-i.minY>=26&&cutRole(i)!==0)){
   shells.set(i,{...envelope(i),measured:Number.isFinite(i.upper_shell_y),start:i.upper_shell_y})
  }
 }
 const towers=[]
 for(const g of [...owners.values(),...shells.values()]){
  const {a,b}=g
  const bottom=limits.get(g.id)??g.start??a[1]+Math.max(8,(b[1]-a[1])*.28)
  if((!g.measured&&b[1]-a[1]<26)||b[1]<=bottom)continue
  g.anchor=[-(a[0]+b[0])*.5,b[1],(a[2]+b[2])*.5,bottom]
  towers.push(g)
 }
 // A site may include several mid-rise wings. Only footprints occupied
 // 45 m above the playable podium qualify, then admit attached trim below.
 const rise=45
 const crowns=new Map()
 for(const i of items){
  const owner=owners.get(i.building_id)
  if(!owner?.anchor||!eligible(i)||i.maxY-owner.anchor[3]<rise)continue
  group(crowns,owner,i)
 }
 const touches=(a,b,pad)=>a.aabb_min[0]<=b.aabb_max[0]+pad&&a.aabb_max[0]>=b.aabb_min[0]-pad&&
  a.aabb_min[2]<=b.aabb_max[2]+pad&&a.aabb_max[2]>=b.aabb_min[2]-pad
 // Detached LOD and curtain-wall sections may start at the surveyed
 // podium. Bind only when they overlap the actual crown at that height.
 for(const [i,g] of shells){
  if(g.measured||!g.anchor||i.maxY-i.minY<rise)continue
  let best=0
  for(const [owner,parts] of crowns){
   if(Math.abs(i.minY-owner.anchor[3])>3)continue
   for(const part of parts){
    const overlap=k=>Math.min(i.aabb_max[k],part.aabb_max[k])-Math.max(i.aabb_min[k],part.aabb_min[k])
    const score=overlap(0)>2&&overlap(2)>2?overlap(0)*overlap(2):0
    if(score>best){best=score;g.parent=owner}
   }
  }
 }
 for(const i of items){
  if(!eligible(i))continue
  const root=i.shellRoot??i
  let g=owners.get(i.building_id||root.building_id)??shells.get(root)
  // Exporters may leave roof and trim meshes unowned. Match them to a
  // vertical shell by horizontal contact and height, without binding
  // unrelated neighbours to a new floor or changing any source IDs.
  if(!g&&!i.building_id&&(!surveyed||i.cut_role==='structure'&&i.category!=='floor')){
   let score=Infinity
   const a=i.aabb_min,b=i.aabb_max
   for(const s of towers){
    if(b[1]<=Math.max(s.anchor[3],s.a[1]+8)||a[1]>s.b[1]+5)continue
    const dx=Math.max(a[0]-s.b[0],s.a[0]-b[0],0),dz=Math.max(a[2]-s.b[2],s.a[2]-b[2],0)
    if(dx>1.5||dz>1.5)continue
    const distance=Math.hypot((a[0]+b[0])*.5+s.anchor[0],(a[2]+b[2])*.5-s.anchor[2])
    const cost=distance+8*(dx+dz)+Math.abs(b[1]-s.b[1])*.25
    if(cost<score){g=s;score=cost}
   }
  }
  g=g?.parent??g
  if(g?.anchor&&i.maxY>g.anchor[3]){
   if(g.anchor[1]-g.anchor[3]<rise)continue
   if(g.id&&!crowns.get(g)?.some(part=>touches(i,part,2)))continue
   // A detached mesh may include road tiles or the podium as well as the roof.
   // A site's only surveyed storey can be a basement. Keep the street
   // above it through the highest measured landing on its tower.
   const keep=Math.max(g.anchor[3],g.podium??-Infinity)
   const floor=Math.max(g.anchor[3],i.upper_shell_y??(i.building_id?keep:Math.max(keep,g.a[1]+8)))
   if(i.maxY>floor)result.set(i,floor===g.anchor[3]?g.anchor:[...g.anchor.slice(0,3),floor])
  }
 }
 return result
}
function instances(rows,material){
 const source=rows[0].g,g=new T.BufferGeometry()
 g.setIndex(source.index)
 for(const [name,a] of Object.entries(source.attributes))g.setAttribute(name,a)
 const out=new T.InstancedMesh(g,material,rows.length)
 const tags=new Float32Array(rows.length*4),colors=new Uint16Array(rows.length*3)
 rows.forEach(({mt,i,rgb},j)=>{
  out.setMatrixAt(j,mt);tags.set(tag(i),j*4);colors.set(rgb,j*3)
 })
 g.setAttribute('roadway',new T.InstancedBufferAttribute(Uint8Array.from(rows,r=>roadSurface(r.i)),1))
 g.setAttribute('tag',new T.InstancedBufferAttribute(tags,4))
 g.setAttribute('paint',new T.InstancedBufferAttribute(colors,3,true))
 out.computeBoundingSphere()
 return out
}
// Estimate the underside of a broad slab on the native mesh. A shelf or a
// narrow beam must not set the ceiling for the whole storey.
export function slabLimits(b,rows){
 if(b.below)return
 const area=b.footprint.reduce((sum,[ring])=>sum+Math.abs(T.ShapeUtils.area(ring.map(([x,z])=>new T.Vector2(x,z)))),0)
 const evidence=b.levels.map(()=>new Map())
 const roof=b.levels.map(()=>0),deck=b.levels.map(()=>0)
 for(const {g,mt,i} of rows){
  if(i.cut_role==='interior_prop'||!/^(floor|structure|roof|wall|prop)$/.test(i.category))continue
  const [x,,z]=i.aabb_min,[X,,Z]=i.aabb_max
  if((X-x)*(Z-z)<2)continue
  const p=g.attributes.position,ix=g.index.array,a=new T.Vector3(),c=a.clone(),d=a.clone()
  for(let j=0;j<ix.length;j+=3){
   a.fromBufferAttribute(p,ix[j]).applyMatrix4(mt)
   c.fromBufferAttribute(p,ix[j+1]).applyMatrix4(mt)
   if(Math.abs(a.y-c.y)>.025)continue
   d.fromBufferAttribute(p,ix[j+2]).applyMatrix4(mt)
   if(Math.abs(a.y-d.y)>.025)continue
   const size=Math.abs((c.x-a.x)*(d.z-a.z)-(c.z-a.z)*(d.x-a.x))*.5
   if(size<.12)continue
   for(let k=0;k<b.levels.length;k++){
    const l=b.levels[k],h=a.y-l.y
    if(Math.abs(h)<.25)deck[k]+=size
    if(h>=2.15&&a.y<=(b.levels[k+1]?.y??l.y+12))roof[k]+=size
    if(h<2.15||a.y>l.cut+.16)continue
    const bin=Math.round(h*20),spans=evidence[k]
    spans.set(bin,(spans.get(bin)??0)+size)
   }
  }
 }
 b.levels.forEach((l,k)=>{
  // Broad surveyed pavement without a ceiling is not a neighbouring
  // interior. Keep it independently selectable, but never whiten it by proximity.
  l.openApron=deck[k]>Math.max(20,area*.25)&&roof[k]<Math.max(4,area*.05)&&
   !rows.some(({i})=>(i.category==='roof'||i.cut_role==='overhead')&&i.maxY>l.y+1)
  // A local panel just grazing the cut needs the same clearance as a
  // broad ceiling. Ignore small props and surfaces well below the cut.
  const hits=[...evidence[k]].filter(([bin,size])=>size>6&&(
   size>.19*area||Math.abs(l.y+bin/20-l.cut)<.07
  )).map(([bin])=>bin/20)
  if(hits.length){
   l.cut=Math.min(l.cut,l.y+Math.min(...hits)-.055)
   l.low=Math.min(l.cut,l.low)
   l.detail=Math.min(l.cut,l.detail??l.cut)
  }
 })
}
// A combined bunker mesh may include painted stripe quads extending through
// the perimeter. Do not count these as slab edges: reject only thin detached
// horizontal islands just above, and straddling, a broad floor of the same mesh.
export function trimPaint(g,mt){
 const planes=[],marks=[],ix=g.index.array
 const pos=g.attributes.position
 const v=j=>new T.Vector3().fromBufferAttribute(pos,ix[j]).applyMatrix4(mt)
 for(let j=0;j<ix.length;j+=3){
  const a=v(j),b=v(j+1)
  if(Math.abs(a.y-b.y)>.00025)continue
  const c=v(j+2)
  if(Math.abs(a.y-c.y)>.00025)continue
  const y=(a.y+b.y+c.y)/3
  a.y=b.y=c.y=0
  const t=new T.Triangle(a,b,c),area=t.getArea()
  if(area>=12)planes.push({y,t})
  else if(area>.002){
   const len=Math.max(a.distanceTo(b),b.distanceTo(c),c.distanceTo(a))
   if(2*area/len<.36)marks.push({j,y,t})
  }
 }
 if(!planes.length||!marks.length)return g
 const repeat=new Map()
 for(const {y} of marks)group(repeat,Math.round(y*500),y)
 const reject=new Set(),tmp=new T.Vector3()
 for(const {j,y,t} of marks){
  // Raised painted hatching can sit on a thin pavement overlay.
  const tolerance=repeat.get(Math.round(y*500)).length>=8 ? .04 : .008
  const supports=planes.filter(p=>y-p.y>.0005&&y-p.y<tolerance)
  if(!supports.length)continue
  const inside=v=>supports.some(({t:s})=>s.closestPointToPoint(v,tmp).distanceToSquared(v)<.0004)
  const points=[t.a,t.b,t.c]
  if(points.every(inside))continue
  const near=v=>supports.some(({t:s})=>s.closestPointToPoint(v,tmp).distanceToSquared(v)<1)
  if(points.some(near)||inside(t.getMidpoint(new T.Vector3())))reject.add(j)
 }
 if(!reject.size)return g
 const out=new T.BufferGeometry()
 for(const [name,a] of Object.entries(g.attributes))out.setAttribute(name,a)
 return out.setIndex(new T.BufferAttribute(ix.filter((_,j)=>!reject.has(j-j%3)),1))
}


// Group by world XZ independently from GPU batches. A long bridge may have
// its centre outside the frustum, so cells always include whole object bounds.
// Only detached details can disappear. Never remove shell, deck or load-bearing surfaces.
export function detailPixels(i,extent){
 if(i.tower||i.deck||extent>3.25)return 0
 if(i.category==='prop'&&i.cut_role==='interior_prop')return extent<=1.5?9:6
 if(i.category==='fence')return 3
 if(i.category==='window'||i.category==='door')return 2.5
 return 0
}
// Detail distances use the reference viewport, independent of the backing
// buffer. Leave projection, MSAA, silhouettes and the focused building alone.
export const detailHeight=height=>Math.min(height,844)

function insideFrustum(f,box){
 for(const p of f.planes){
  const {x,y,z}=p.normal,{min,max}=box
  if(x*(x<0?max.x:min.x)+y*(y<0?max.y:min.y)+z*(z<0?max.z:min.z)+p.constant<0)return false
 }
 return true
}
// Bound the change in view-space depth at ANY point of the cell since its
// last scan. Using the last frame instead would accumulate drift on slow pans.
function depthShift(cell,x,y,z,d){
 const a=x-cell.x,b=y-cell.y,c=z-cell.z,t=d-cell.d
 const {min,max}=cell.box
 const mid=t+.5*(a*(min.x+max.x)+b*(min.y+max.y)+c*(min.z+max.z))
 return Math.abs(mid)+.5*(Math.abs(a)*(max.x-min.x)+Math.abs(b)*(max.y-min.y)+Math.abs(c)*(max.z-min.z))
}
function cellKey(x,z,size=160){return Math.floor(x/size)+','+Math.floor(z/size)}
// Hold a conservative subset over small pans. A prop may be omitted only
// if the slab covers every viewpoint within this radius of the sample.
const eyeBuffer=8
// A mall may have thousands of separate outlines. The broad phase
// depends on immutable scene geometry, never on the moving camera.
function touchesPassage(r,field){
 if(!r.part||!field)return false
 if(r.lastField!==field){
  const {min,max}=r.box
  r.lastField=field
  r.inField=field.bounds.some(t=>
   (t.kind===1?r.part<=3:r.part>=3)&&min.y<=t.max&&max.y>=t.min&&
   max.x>=-t.X&&min.x<=-t.x&&max.z>=t.z&&min.z<=t.Z)
 }
 return r.inField
}
export function spatialIndex(uniforms,solid){
 const cells=new Map(),batches=[]
 let buckets
 // Light and eye can select different subsets even when neither moves.
 // Share immutable vertices, never the compacted indices or instance streams.
 const casters=new T.Scene()
 casters.scale.x=-1
 function lightBatch(batch){
  const {mesh,inst,records}=batch,g=new T.BufferGeometry()
  const copy=(attr,source)=>{
   const next=attr.clone()
   next.array.set(source)
   return next.setUsage(T.DynamicDrawUsage)
  }
  const streams=batch.streams.map(({attr,source})=>({attr:copy(attr,source),source}))
  let cursor=1
  for(const [name,a] of Object.entries(mesh.geometry.attributes)){
   if(a.isInstancedBufferAttribute){
    const v=streams[cursor++]
    g.setAttribute(name,v.attr)
   }else g.setAttribute(name,a)
  }
  // The light stream can be created after the eye has released its CPU arrays.
  if(!inst)g.boundingSphere=mesh.geometry.boundingSphere
  g.setIndex(inst?mesh.geometry.index:streams[0].attr)
  const material=mesh.customDepthMaterial??mesh.material
  const node=inst?new T.InstancedMesh(g,material,records.length):new T.Mesh(g,material)
  if(inst)node.instanceMatrix=streams[0].attr
  node.layers.set(1)
  node.frustumCulled=false
  node.matrixAutoUpdate=false
  casters.add(node)
  return {mesh:node,records,streams,inst,prev:new Uint8Array(records.length).fill(1)}
 }
 function markChanged(r,shown){
  r.shown=shown
  r.batch.dirty=true
  if(r.block)r.block.dirty=true
 }
 const frustum=new T.Frustum(),matrix=new T.Matrix4()
 const lastMatrix=new T.Matrix4(),owners=new Set()
 let stamp=0,generation=0,lastFocus,lastFocal,lastSection,lastCover
 function add(mesh,items,originalIndex){
  buckets=null
  const inst=mesh.isInstancedMesh
  const g=mesh.geometry
  const attrs=inst?[mesh.instanceMatrix,...Object.values(g.attributes).filter(v=>v.isInstancedBufferAttribute)]:[g.index]
  const streams=attrs.map(attr=>{
   attr.setUsage(T.DynamicDrawUsage)
   return {attr,source:!inst&&originalIndex?originalIndex:attr.array.slice()}
  })
  const bounds=solid&&mesh.material===solid&&mesh.renderOrder===0?new T.Box3():null
  const batch={mesh,streams,inst,dirty:true,bounds}
  let first=0
  const records=items.map(i=>{
   const [x,y,z]=i.aabb_min,[X,Y,Z]=i.aabb_max
   const key=cellKey((x+X)*.5,(z+Z)*.5,48)
   let cell=cells.get(key)
   if(!cell)cells.set(key,cell={box:new T.Box3(),entries:[]})
   const box=new T.Box3(new T.Vector3(-X,y,z),new T.Vector3(-x,Y,Z))
   const extent=Math.max(X-x,Y-y,Z-z)
   const pixels=detailPixels(i,extent)
   // Shadow eligibility is independent of camera culling and building focus.
   const tier=i.cut_role==='interior_prop'&&i.category!=='vehicle'?(extent<=1.5?1:extent<=3.5?2:0):0
   const entry={box,tier,first,tower:i.tower,cover:i.cover,count:inst?1:i.indices,stamp:0,owner:i.building_id,
    water:i.category==='water',part:i.part,deck:i.deck,role:i.role,wall:i.category==='wall'||i.category==='structure',storey:i.cut_floor??-1,origin:i.cut_floor_y??y,
    batch,shown:false,ratio:pixels?extent/pixels:0,far:false}
   first+=entry.count
   cell.box.union(box);cell.entries.push(entry);cell.generation=-1;cell.outside=false
   return entry
  })
  if(first!==(inst?mesh.count:g.index.count))throw Error('区块几何范围不一致')
  mesh.frustumCulled=false
  batch.records=records
  // Bound the dirty prefix scan to small groups. The light has an
  // independent ordering and never consumes the camera's block cache.
  if(bounds&&records.length>=96){
   batch.blocks=[]
   for(let i=0;i<records.length;i+=48){
    const block={begin:i,end:Math.min(i+48,records.length),dirty:true,box:new T.Box3(),count:0,offset:-1}
    batch.blocks.push(block)
    for(let j=i;j<block.end;j++)records[j].block=block
   }
  }
  if(mesh.userData.facade){
   batch.towers=[...new Set(records.map(r=>r.tower).filter(Boolean))]
   batch.blending=new Uint8Array(batch.towers.length)
  }
  batch.prev=new Uint8Array(records.length).fill(1)
  batches.push(batch)
 }
 // Subdivide only congested cells. A single large shell must not pin the
 // whole bucket to the frustum edge. This changes neither draw order nor
 // ownership: small records keep their exact bounds and LOD thresholds.
 function split(){
  const result=[]
  for(const cell of cells.values()){
   if(cell.entries.length<48){result.push(cell);continue}
   const parts=new Map()
   for(const r of cell.entries){
    const {min,max}=r.box
    const key=max.x-min.x>16||max.z-min.z>16?'large':
     cellKey((min.x+max.x)*.5,(min.z+max.z)*.5,12)
    let part=parts.get(key)
    if(!part)parts.set(key,part={box:new T.Box3(),entries:[],generation:-1})
    part.box.union(r.box);part.entries.push(r)
   }
   result.push(...parts.values())
  }
  return result
 }
 function update(cam,eye,focus,shadow=false,lod=0,height=900,linked,exterior=true){
  const focal=cam.isPerspectiveCamera?detailHeight(height)*cam.projectionMatrix.elements[5]*.5:0
  const m=cam.matrixWorldInverse.elements,ax=-m[2],ay=-m[6],az=-m[10]
  const depth=b=>ax*(ax<0?b.max.x:b.min.x)+ay*(ay<0?b.max.y:b.min.y)+az*(az<0?b.max.z:b.min.z)-m[14]
  let scanned=0
  stamp++
  frustum.setFromProjectionMatrix(matrix.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse))
  let active=0,visible=0,culledSmall=0,culledLevel=0,culledIndoor=0
  // Any section can also pierce a neighbouring lid via foreground relief.
  // Keep the light pass independent. The near plane must precede the lid.
  const proj=cam.projectionMatrix.elements
  const cover=!shadow&&focal&&exterior&&!focus&&!linked?.size&&!proj[8]&&!proj[9]?
   Math.max(85,cam.near*Math.hypot(1,1/proj[0],1/proj[5])+1):0
  const cut=focus&&uniforms?.house.value===focus?uniforms:null
  const vertical=cut?.focusVertical?.value
  const zones=cut?.accessTable?.value?.userData.bounds.get(cut.storeys.value.image.data[4*focus+3])
  let stationary=false
  if(!shadow){
   // A cuts Map may be edited in place. Membership exempts linked owners
   // from distance culling, while the active section also affects whole parts.
   const section=cut?[cut.cutY.value,cut.lowY.value,cut.peel.value,cut.baseY.value,cut.detailY.value,
    cut.viewFloor.value,cut.below.value,vertical?.ref,...cut.rear.value.toArray()].join('/'):null
   let changed=owners.size!==(linked?.size??0)
   if(!changed&&linked)for(const id of owners)if(!linked.has(id)){changed=true;break}
   if(changed){
    owners.clear()
    if(linked)for(const id of linked.keys())owners.add(id)
   }
   // A varying near plane introduces a few ULPs in the projection scale.
   // Compare against the generation's baseline, never round the LOD threshold.
   const refocused=lastFocal===undefined||Math.abs(focal-lastFocal)>8*Number.EPSILON*focal
   if(changed||focus!==lastFocus||refocused||section!==lastSection||cover!==lastCover){
    generation++
    lastFocal=focal
   }
   lastCover=cover
   lastFocus=focus;lastSection=section
   stationary=lastMatrix.equals(matrix)
   lastMatrix.copy(matrix)
  }
  buckets??=split()
  for(const cell of buckets){
   const {box,entries}=cell
   if(!frustum.intersectsBox(box)){
    if(!shadow&&!cell.outside){
     for(const r of entries)if(r.shown)markChanged(r,false)
     cell.outside=true;cell.generation=-1
    }
    continue
   }
   active++
   const full=!shadow&&insideFrustum(frustum,box)
   if(!shadow&&cell.generation===generation&&cell.zones===zones&&
      (stationary||full&&cell.full&&depthShift(cell,ax,ay,az,-m[14])<cell.margin&&
       (cell.travel===Infinity||cell.eye.distanceToSquared(eye)<cell.travel**2))){
    visible+=cell.visible;culledSmall+=cell.small;culledLevel+=cell.level;culledIndoor+=cell.indoor;continue
   }
   let margin=Infinity,travel=Infinity
   // Depth/edge tests may rescan a cell between cover samples. Keep using
   // the same witness to avoid repacking an entire index tail per small move.
   const reuse=cover&&cell.generation===generation&&cell.eye&&cell.eye.distanceToSquared(eye)<eyeBuffer**2
   const witness=reuse?cell.eye:eye
   scanned+=entries.length
   const before=visible,small=culledSmall,level=culledLevel,indoor=culledIndoor
   for(const r of entries){
    if((r.outside&&(shadow||!r.waterOnly))||(!full&&!frustum.intersectsBox(r.box)))continue
    // Mirror only definite whole-object discards, in both shadow and colour passes.
    // Lower storeys remain visible through atria. Never clip a prop on its top Y.
    if(cut&&r.owner===focus&&(
     r.role===2||
     r.role===1&&r.box.min.y>cutRange(r.box,cut,true)+.01&&
      !(r.deck&&Math.abs(r.origin-cut.baseY.value)<.05&&r.box.min.y<=cut.detailY.value+.01)||
     r.role===0&&(cut.below.value?r.origin>cut.detailY.value+.002:r.storey>cut.viewFloor.value+.5)
    )&&!touchesPassage(r,vertical)&&!zones?.some(({box:[x,z,X,Z],min,max})=>
      r.box.max.x>=-X&&r.box.min.x<=-x&&r.box.max.z>=z&&r.box.min.z<=Z&&r.box.max.y>=min&&r.box.min.y<=max
    )){culledLevel++;continue}
    if(shadow&&r.tier&&r.tier<=lod){culledSmall++;continue}
    if(!shadow&&focal&&r.ratio&&!(r.owner&&(focus===r.owner||linked?.has(r.owner)))){
     const threshold=Math.max(100,focal*r.ratio)
     const distance=depth(r.box)
     r.far=distance>threshold*(r.far ? .9 : 1.1)
     margin=Math.min(margin,r.far?distance-threshold*.9:threshold*1.1-distance)
     if(r.far){culledSmall++;continue}
    }
    if(cover&&r.cover){
     const gap=coverMargin(r.cover,witness,cover)
     travel=Math.min(travel,Math.max(eyeBuffer,Math.abs(gap)))
     if(gap>eyeBuffer){culledIndoor++;continue}
    }
    r.stamp=stamp;visible++
   }
   if(!shadow){
    cell.outside=false;cell.generation=generation;cell.zones=zones;cell.full=full
    cell.x=ax;cell.y=ay;cell.z=az;cell.d=-m[14];cell.margin=margin
    cell.visible=visible-before;cell.small=culledSmall-small;cell.level=culledLevel-level
    cell.indoor=culledIndoor-indoor;cell.travel=travel
    if(travel!==Infinity&&!reuse)(cell.eye??=new T.Vector3()).copy(eye)
    for(const r of entries)if(r.shown!==(r.stamp===stamp))markChanged(r,!r.shown)
   }
  }
  const changed=compact(shadow,depth)
  return {active,scanned,total:buckets.length,visible,culledSmall,culledLevel,culledIndoor,changed}
 }
 function compact(shadow,depth){
  let changed=false
  for(const batch of batches){
   if(shadow&&!batch.mesh.layers.isEnabled(1))continue
   const bounds=!shadow&&batch.bounds
   if(!shadow){
    // Do not repack the facade unless a tower entered or left its blend span.
    if(batch.towers)for(let i=0;i<batch.towers.length;i++){
     const a=batch.towers[i].alpha,blend=Number(a>0&&a<1)
     if(batch.blending[i]!==blend){batch.dirty=true;batch.blending[i]=blend}
    }
    if(!batch.dirty){
     if(depth&&bounds&&batch.mesh.visible)orderOpaque(batch.mesh,depth(bounds))
     continue
    }
    if(bounds)bounds.makeEmpty()
    batch.dirty=false
   }
   const {records,inst}=batch
   let count=0,firstFade=Infinity,lastFade=0
   const blocks=!shadow&&batch.blocks
   if(blocks)for(const b of blocks){
    if(b.dirty){
     b.count=0;b.box.makeEmpty()
     for(let j=b.begin;j<b.end;j++){
      const r=records[j]
      if(r.shown){b.count+=r.count;b.box.union(r.box)}
     }
    }
    if(b.count)bounds.union(b.box)
    count+=b.count
   }
   else for(const r of records)if(shadow?r.stamp===stamp:r.shown){
    if(bounds)bounds.union(r.box)
    if(r.tower&&r.tower.alpha>0&&r.tower.alpha<1){
     firstFade=Math.min(firstFade,count)
     lastFade=count+r.count
    }
    count+=r.count
   }
   if(batch.mesh.userData.facade){
    // Restrict both extra passes to the same visible span. Other cells
    // keep only the opaque group, even while a nearby tower is fading.
    const g=batch.mesh.geometry
    if(lastFade){
     if(g.groups.length===1)for(const pass of [1,2])g.addGroup(0,0,pass)
     for(let j=1;j<=2;j++){
      g.groups[j].start=firstFade;g.groups[j].count=lastFade-firstFade
     }
    }else g.groups.length=1
   }
   if(shadow&&!count&&!batch.light)continue
   if(shadow&&!batch.light)changed=true
   const {mesh,streams,prev}=shadow?(batch.light??=lightBatch(batch)):batch
   if(mesh.visible!==!!count)changed=true
   mesh.visible=count>0
   if(!count)continue
   if(depth&&bounds)orderOpaque(mesh,depth(bounds))
   let offset=0,start=Infinity,end=0,old=0,blockIndex=0
   for(let j=0;j<records.length;j++){
    if(blocks&&blockIndex<blocks.length&&j===blocks[blockIndex].begin){
     const b=blocks[blockIndex++]
     if(!b.dirty&&b.offset===offset){
      j=b.end-1;old+=b.count;offset+=b.count
      continue
     }
     b.dirty=false;b.offset=offset
    }
    const r=records[j],hit=shadow?r.stamp===stamp:r.shown,was=prev[j]
    if(hit){
     if(!was||old!==offset){
      start=Math.min(start,offset);end=offset+r.count
      for(const {attr,source} of streams){
       const n=attr.itemSize
       attr.array.set(source.subarray(r.first*n,(r.first+r.count)*n),offset*n)
      }
     }
     offset+=r.count
    }
    if(was)old+=r.count
    prev[j]=Number(hit)
   }
   if(start===Infinity&&count===old)continue
   changed=true
   if(inst)mesh.count=count
   else mesh.geometry.setDrawRange(0,count)
   if(end>start)for(const {attr} of streams){
    // More than one update can precede the next actual GL draw.
    attr.addUpdateRange(start*attr.itemSize,(end-start)*attr.itemSize)
    attr.needsUpdate=true
   }
  }
  return changed
 }
 // Only detached water patches newly admitted for colour need removal
 // for the one-pixel ID pass. Keep the original order even in mixed pages.
 const fringe=[]
 function withPick(draw){
  if(!fringe.length)return draw()
  const shown=fringe.filter(r=>r.waterOnly&&r.shown)
  if(!shown.length)return draw()
  try{
   for(const r of shown)markChanged(r,false)
   compact(false)
   return draw()
  }finally{
   for(const r of shown)markChanged(r,true)
   compact(false)
  }
 }
 function setBoundary(reject,rejectWater){
  const mist=uniforms?.boardMist?.value
  const fog=reject&&mist&&mist.y>mist.x
  fringe.length=0
  const shells=new Set(),outer=[],walls=new Map()
  for(const {entries} of cells.values())for(const r of entries){
   r.outside=reject?.(r.box)
   if(r.water){
    r.waterOnly=false
    if(fog&&r.outside&&rejectWater&&!rejectWater(r.box))fringe.push(r)
   }
   if(!fog||!r.role)continue
   // Never use a component's AABB alone to remove the far wall of a
   // crossing shell. Keep related parts together in eye and light streams.
   if(r.outside){outer.push(r);continue}
   if(r.tower)shells.add(r.tower)
   if(r.owner)shells.add(r.owner)
   else if(r.wall&&r.box.max.y-r.box.min.y>6){
    const wall=r.box.clone().expandByScalar(.3)
    visit(wall,key=>{
     if(!walls.has(key))walls.set(key,[])
     walls.get(key).push(wall)
    })
   }
  }
  // Unregistered scenery often arrives as separate wall and roof meshes.
  // Use direct contact only; never grow a chain through the entire district.
  function visit({min,max},fn){
   for(let x=Math.floor(min.x/48);x<=Math.floor(max.x/48);x++)
    for(let z=Math.floor(min.z/48);z<=Math.floor(max.z/48);z++)
     if(fn(x+','+z))return true
   return false
  }
  for(const r of outer){
   if(shells.has(r.tower)||shells.has(r.owner)||
      (!r.owner&&visit(r.box,key=>walls.get(key)?.some(box=>box.intersectsBox(r.box)))))r.outside=false
  }
  // Run after shell preservation: extra water must never rescue an
  // unrelated facade, nor participate in shadow or picking streams.
  for(const r of fringe)r.waterOnly=r.outside
  generation++
 }
 return {add,update,casters,setBoundary,withPick}
}

// Three's default sort uses the centre of the entire (often map-wide) batch.
// Bucket by its nearest visible bound. Only solid colour meshes participate;
// leave the shadow scene, terrain bias, stencil sequence and glass untouched.
function orderOpaque(mesh,near){
 mesh.renderOrder=-1/(1+Math.floor(Math.max(0,near)/32))
}

// Preserve row order and split at whole-object boundaries. Each page has
// an independent compacted index, so toggling an early detail cannot move
// the rest of a large cell. Pages fitting 16 bits also halve index traffic.
export function indexPages(chunks){
 const pages=[]
 for(const rows of chunks.values()){
  let start=0,vertices=0
  for(let i=0;i<rows.length;i++){
   const size=rows[i].g.attributes.position.count
   if(i>start&&vertices+size>65535){
    pages.push(rows.slice(start,i))
    start=i;vertices=0
   }
   vertices+=size
  }
  pages.push(start?rows.slice(start):rows)
 }
 return pages
}

// Some props contain an entire room, including both deck and lid. Only
// reclassify the draw row when both planes agree with the surveyed storey.
export function roomShell({i,g,mt},site){
 if(i.cut_role!=='interior_prop'||i.category!=='prop'||!site||site.below||i.maxY-i.minY<2.4)return false
 const l=site.levels[i.cut_floor]
 if(!l||l.ord<1||Math.abs(i.minY-l.y)>.07||Math.abs(i.maxY-l.cut)>.07)return false
 const [x,,z]=i.aabb_min,[X,,Z]=i.aabb_max
 const area=(X-x)*(Z-z)
 if(area<6||Math.min(X-x,Z-z)<1.8)return false
 const p=g.attributes.position,ix=g.index.array,a=new T.Vector3(),b=a.clone(),c=a.clone()
 let bottom=0,top=0,side=0
 for(let j=0;j<ix.length;j+=3){
  a.fromBufferAttribute(p,ix[j]).applyMatrix4(mt)
  b.fromBufferAttribute(p,ix[j+1]).applyMatrix4(mt)
  c.fromBufferAttribute(p,ix[j+2]).applyMatrix4(mt)
  const lo=Math.min(a.y,b.y,c.y),hi=Math.max(a.y,b.y,c.y)
  const n=b.sub(a).cross(c.sub(a))
  if(hi<i.minY+.025)bottom+=Math.abs(n.y)*.5
  else if(lo>i.maxY-.025)top+=Math.abs(n.y)*.5
  else if(hi-lo>2)side+=Math.hypot(n.x,n.z)*.5
 }
 return Math.min(bottom,top)>Math.max(6,area*.4)&&side>6
}

export function planModel(meta,bin,sites=[]){
 const groups=new Map(),chunks=new Map(),geo=new Map(),walls=new Map(),facades=new Map(),landings=new Map()
 let faces=0,mirrored=0,instanced=0,paintFaces=0
 const underground=new Set(sites.filter(s=>s.below).map(s=>s.id))
 const byId=new Map(sites.map(s=>[s.id,s]))
 const color=new T.Color(),owned=new Map(),all=[]
 for(const i of meta.instances){
  const mt=new T.Matrix4().fromArray(i.matrix),p=meta.prototypes[i.prototype_id]
  if(p?.prototype_id!==i.prototype_id||i.matrix.length!==16||!i.matrix.every(Number.isFinite))throw Error('实例引用无效')
  const negative=mt.determinant()<0
  if(negative){mt.multiply(reflect);mirrored++}
  const key=i.prototype_id*2+Number(negative)
  if(!geo.has(key))geo.set(key,prototype(p,bin,negative))
  faces+=p.index_count/3
  const row={g:geo.get(key),mt,i,rgb:color.set(i.color).toArray().map(c=>Math.round(65535*c))}
  if(roomShell(row,byId.get(i.building_id)))row.i={...i,cut_role:'structure'}
  if(underground.has(i.building_id)&&i.category==='structure'&&cutRole(i)===1&&p.index_count>=300){
   row.g=trimPaint(row.g,mt)
   paintFaces+=(p.index_count-row.g.index.count)/3
  }
  row.key=row.g===geo.get(key)?key:row.g
  all.push(row)
  if(i.building_id&&sites.length)group(owned,i.building_id,row)
  if(i.building_id&&cutRole(row.i)===1)group(walls,i.building_id,row)
  else if(verticalPart(i))group(landings,i.building_id,row)
 }
 for(const b of sites){
  slabLimits(b,owned.get(b.id)??[])
  markWalkovers(b.levels,owned.get(b.id)??[])
  for(const [index,l] of b.levels.entries())if(l.support){
   const extra=rampSupports(l,index,walls.get(b.id)??[])
   if(extra.length)l.support=supportField([...b.local_cuts.filter(p=>p.ordinal===l.ord),...extra])
  }
 }
 for(const b of sites)if(landings.has(b.id)){
  for(const l of b.levels)if(l.ord<0&&l.vertical)l.landings=landings.get(b.id)
 }
 const upper=upperGroups(meta.instances,sites)
 for(const row of all){
  const i=row.i
  row.anchor=upper.get(i)
  if(row.anchor)group(facades,cellKey((i.aabb_min[0]+i.aabb_max[0])*.5,(i.aabb_min[2]+i.aabb_max[2])*.5),row)
  else group(groups,row.key,row)
 }
 // Reserve a draw budget for terrain tiles, stencil and the shadow pass.
 // Batch lower savings into their cell instead of splitting by prototype.
 const savings=rows=>(rows.length-1)*rows[0].g.attributes.position.count
 const repeated=new Set([...groups.values()].filter(rows=>
   (rows.length>=24||rows.length>5&&rows[0].g.index.count>3600)&&
   (groups.size<128||rows.length*rows[0].g.attributes.position.count>4700))
   .sort((a,b)=>savings(b)-savings(a)).slice(0,140))
 // A local basement window keeps the ground floor resident. Pack sparse
 // repetitions up through that floor into existing spatial batches rather than
 // submitting another draw for each chair, door or pipe prototype.
 const ground=new Map()
 for(const b of sites)if(!b.below&&b.levels.some(l=>l.ord<0)){
  const l=b.levels.find(f=>f.ord===1)
  if(l)ground.set(b.id,l)
 }
 const candidates=new Map()
 for(const rows of repeated)for(const row of rows){
  const l=ground.get(row.i.building_id)
  if(l&&row.i.minY<=l.cut)group(candidates,rows,row)
 }
 const weight=rows=>rows.length*(23*rows[0].g.attributes.position.count+4*rows[0].g.index.count)
 // Cap additional vertex and index payload per scene, even for dense sites.
 let budget=8*1024*1024
 const packed=new Set()
 for(const part of [...candidates.values()].sort((a,b)=>weight(a)-weight(b))){
  budget-=weight(part)
  if(budget<0)break
  for(const row of part)packed.add(row)
 }
 const batches=[]
 for(const rows of groups.values()){
  const inst=repeated.has(rows)
  if(inst){
   const batch=candidates.has(rows)?rows.filter(row=>!packed.has(row)):rows
   if(batch.length)batches.push(batch)
   instanced+=batch.length
  }
  for(const row of rows){
   if(inst&&!packed.has(row))continue
   const {aabb_min:a,aabb_max:b}=row.i
   row.detail=detailPixels(row.i,Math.max(b[0]-a[0],b[1]-a[1],b[2]-a[2]))
   group(chunks,cellKey((a[0]+b[0])*.5,(a[2]+b[2])*.5,128),row)
  }
 }
 // Keep the frequently culled tail behind stable structural indices so a
 // detail transition cannot force an upload of the whole building.
 for(const rows of chunks.values())rows.sort((a,b)=>a.detail-b.detail)
 const pages=indexPages(chunks)
 let slot=0
 for(const groups of [pages,facades])for(const rows of groups.values())for(const row of rows)row.slot=slot++
 return {walls,repeated:batches,chunks:pages,facades:[...facades.values()],faces,mirrored,instanced,paintFaces}
}

// Copy only the prototype slices used by this job, once per prototype.
// Workers never receive live GPU objects, callbacks or the full backing pack.
export function meshInput(rows,cut){
 const originals=new Map(),transfer=[]
 const copy=a=>{const b=a.slice();transfer.push(b.buffer);return b}
 const entries=rows.map(({g,mt,i,slot})=>{
  let source=originals.get(g)
  if(!source){
   source={position:copy(g.attributes.position.array),index:copy(g.index.array),
    normal:cut?null:copy(g.attributes.normal.array)}
   originals.set(g,source)
  }
  return {source,matrix:mt.elements,slot,lane:cut?0:roadSurface(i),
   minY:i.minY,maxY:i.maxY}
 })
 return {entries,transfer}
}
export function meshTask({entries,cut}){
 const geometries=new Map()
 const rows=entries.map(({matrix,source,slot,lane,minY,maxY})=>{
  let g=geometries.get(source)
  if(!g){
   g=new T.BufferGeometry().setIndex(new T.BufferAttribute(source.index,1))
   g.setAttribute('position',new T.BufferAttribute(source.position,3))
   if(source.normal)g.setAttribute('normal',new T.BufferAttribute(source.normal,3,true))
   geometries.set(source,g)
  }
  return {g,mt:new T.Matrix4().fromArray(matrix),slot,lane,i:{minY,maxY}}
 })
 if(!cut){
  const packet=bake(rows)
  const geom=new T.BufferGeometry().setAttribute('position',new T.BufferAttribute(packet.positions,3))
  geom.computeBoundingSphere()
  const {center,radius}=geom.boundingSphere
  packet.sphere=[center.x,center.y,center.z,radius]
  return packet
 }
 return sectionPacket(rows,cut)
}
function sectionPacket(rows,{low,top}){
 const body=geometry(bake(rows,true))
 const lines=slices(body,low,0,body.index.count)
 const edges=new Float64Array(lines.length*7)
 lines.forEach(({x,z,X,Z,d,u,v},j)=>edges.set([x,z,X,Z,d,u,v],7*j))
 const g=sectionVolume(body,top,low)
 const {source,rows:tiles}=g.userData.section??{}
 if(source)g.computeBoundingBox()
 return {edges,position:g.attributes.position.array,source,tiles,bounds:g.boundingBox}
}
// Seal each material independently so edges from unrelated skins cannot
// join. The closed volumes all share one neutral cap and profile; batch
// their winding counts, but keep separately gated shell profiles isolated.
function capPackets(packets){
 const ordinary=[],isolated=[]
 for(const [key,p] of packets){
  if(!p.source?.length)continue
  if(typeof key==='number')isolated.push([key,p])
  else ordinary.push(p)
 }
 if(ordinary.length===1)isolated.push(['body',ordinary[0]])
 if(ordinary.length>1){
  const position=new Float32Array(ordinary.reduce((n,p)=>n+p.position.length,0))
  const source=new Uint32Array(ordinary.reduce((n,p)=>n+p.source.length,0))
  const tiles=[],bounds=new T.Box3()
  let v=0,k=0
  for(const p of ordinary){
   bounds.union(p.bounds)
   position.set(p.position,v)
   for(const tile of p.tiles)tiles.push({...tile,start:tile.start+k})
   for(const i of p.source)source[k++]=i+v/3
   v+=p.position.length
  }
  isolated.push(['body',{position,source,tiles,bounds}])
 }
 return isolated
}
function completeSection(packets){
 const proxy=new Map(),lines=[]
 let bytes=0
 for(const [color,{edges}] of packets){
  if(typeof color==='string')for(let j=0;j<edges.length;j+=7)lines.push({x:edges[j],z:edges[j+1],X:edges[j+2],Z:edges[j+3],d:edges[j+4],u:edges[j+5],v:edges[j+6]})
 }
 for(const [color,{position,source,tiles,bounds}] of capPackets(packets)){
  // Reserve the worst-case size of the dynamic page as well as the source.
  bytes+=2*(source.byteLength+position.byteLength)+position.length/3*4+tiles.length*192
  const g=new T.BufferGeometry()
  g.boundingBox=new T.Box3().copy(bounds)
  g.boundingSphere=g.boundingBox.getBoundingSphere(new T.Sphere())
  for(const t of tiles)t.box=new T.Box3().copy(t.box)
  g.userData.cull=residentCut(g,position,source,tiles)
  proxy.set(color,g)
 }
 return {planes:facadePlanes(lines),proxy,bytes}
}
export function bakeChunks(plan,jobs,complete){
 const batches=[...plan.chunks,...plan.facades]
 const cost=rows=>rows.reduce((n,r)=>n+r.g.attributes.position.count,0)
 for(const rows of batches)rows.size=cost(rows)
 return Promise.all(batches.sort((a,b)=>b.size-a.size).map(async rows=>{
  rows.packet=await jobs.run(rows)
  complete?.()
 }))
}

// Only baked vertex streams are immutable. Keep the CPU index, instance
// streams and source prototypes for culling, floor reconstruction and picks.
function dropVertexCopy(){
 const buffer=this.array.buffer
 this.array=null
 buffer.transfer?.(0)
}
// All vertices of a source object share the same tag, paint and shell.
// Keep them at full precision once per object, indexed by the baked batch.
// The six separating axes of a segment and a box give the minimum
// axis-aligned padding needed to touch the finite eye-to-target segment.
// Work in camera space conventions (the map's world X is reflected).
function corridor(box,aim,dx,dy,dz){
 const {x,y,z,w,h,d}=box
 const px=x-aim.x,pz=z-aim.z,py=y-aim.y
 const ax=Math.abs(dx),ay=Math.abs(dy),az=Math.abs(dz)
 const outside=Math.max(Math.abs(px)-w,Math.abs(pz)-d)
 const overhead=1-T.MathUtils.smoothstep(outside,2,10)
 if(overhead===1)return 1
 // Project onto the horizontal ray first: altitude cannot pull a
 // background tower into the foreground, even for very tall towers.
 const front=T.MathUtils.smoothstep((px*dx+pz*dz+w*ax+d*az)/Math.max(1,Math.hypot(dx,dz)),0,14)
 if(!front)return overhead
 const gap=Math.max(
  Math.abs(px-dx*.5)-ax*.5-w,Math.abs(py-dy*.5)-ay*.5-h,Math.abs(pz-dz*.5)-az*.5-d,
  (Math.abs(px*dz-pz*dx)-w*az-d*ax)/Math.max(az+ax,1e-8),
  (Math.abs(px*dy-py*dx)-w*ay-h*ax)/Math.max(ay+ax,1e-8),
  (Math.abs(py*dz-pz*dy)-h*az-d*ay)/Math.max(az+ay,1e-8))
 return Math.max(overhead,front*(1-T.MathUtils.smoothstep(gap,6,24)))
}

// Never treat the entire bounding rectangle of a multi-wing complex
// as a tower. Keep the separate upper parts, excluding the playable base.
function shellBox(row){
 const [x,top,z,base]=row.anchor
 const {aabb_min:a,aabb_max:b}=row.i
 if(!a||!b)return {x,y:(top+base)/2,z,w:0,h:(top-base)/2,d:0}
 const low=Math.max(base,a[1])
 return {x:-(a[0]+b[0])/2,y:(low+b[1])/2,z:(a[2]+b[2])/2,
  w:(b[0]-a[0])/2,h:(b[1]-low)/2,d:(b[2]-a[2])/2}
}

export function fadeAlpha(anchor,eye,aim,boxes,selected=false){
 const dx=eye.x-aim.x,dy=eye.y-aim.y,dz=eye.z-aim.z
 const range=Math.hypot(dx,dy,dz)
 const amount=T.MathUtils.smoothstep(anchor[1]-aim.y,7,18)*(1-T.MathUtils.smoothstep(range,245,530))
 if(!amount)return 1
 let cover=selected?1:0
 if(!selected)for(const box of boxes??[shellBox({anchor,i:{}})]){
  cover=Math.max(cover,corridor(box,aim,dx,dy,dz))
  if(cover===1)break
 }
 return Math.fround(1-cover*amount)
}

// Two texels per object plus one per distinct shell band, replacing
// the old three texels per object. Only the compact tail changes on zoom.
export function materialTable(groups){
 const count=groups.reduce((n,rows)=>n+rows.length,0)
 const bands=new Map(),towers=new Map()
 for(const rows of groups)for(const row of rows)if(row.anchor){
  const key=row.anchor.slice(0,3).join(),band=row.anchor.join()
  if(!towers.has(key))towers.set(key,{anchor:row.anchor,slots:[],boxes:[],owner:0,alpha:1})
  const tower=towers.get(key)
  if(!bands.has(band)){
   const slot=count*2+bands.size
   bands.set(band,slot)
   tower.slots.push(slot)
  }
  tower.owner ||= row.i.building_id||row.i.shellRoot?.building_id||0
  tower.boxes.push(shellBox(row))
  row.tower=tower
 }
 const height=Math.max(1,Math.ceil((count*2+bands.size)/1024))
 const data=new Float32Array(1024*4*height)
 for(const rows of groups)for(const {i,slot,rgb,anchor} of rows){
  const at=slot*8
  data.set(tag(i),at)
  for(let j=0;j<3;j++)data[at+4+j]=rgb[j]/65535
  if(anchor){
   const band=bands.get(anchor.join())
   data[at+7]=band
   data[4*band]=1
   data[4*band+3]=anchor[3]
  }
 }
 const table=new T.DataTexture(data,1024,height,T.RGBAFormat,T.FloatType)
 table.needsUpdate=true
 let uploaded=false
 table.onUpdate=()=>{uploaded=true}
 function fade(eye,aim,focus=0){
  let start=Infinity,end=0
  for(const tower of towers.values()){
   const a=fadeAlpha(tower.anchor,eye,aim,tower.boxes,focus!==0&&tower.owner===focus)
   if(a===tower.alpha)continue
   tower.alpha=a
   for(const slot of tower.slots){
    data[slot*4]=a
    start=Math.min(start,slot);end=Math.max(end,slot+1)
   }
  }
  if(start>=end)return
  if(uploaded)while(start<end){
   const length=Math.min(1024-start%1024,end-start)
   table.addUpdateRange(start*4,length*4)
   start+=length
  }
  table.needsUpdate=true
 }
 function restore(){
  uploaded=false
  table.clearUpdateRanges()
  table.needsUpdate=true
 }
 return {table,fade,restore}
}
export function assemble(meta,bin,shaders,sites=[],plan=planModel(meta,bin,sites),jobs,invalidate){
 const {walls,repeated,chunks,facades,faces,mirrored,instanced,paintFaces}=plan
 const {table,fade,restore}=materialTable([...chunks,...facades])
 shaders.u.objectData.value=table
 const spatial=spatialIndex(shaders.u,shaders.solid),nodes=[],recover=[]
 function add(mesh,rows){
  if(!mesh.isInstancedMesh){
   const g=mesh.geometry
   if(!g.boundingSphere)g.computeBoundingSphere()
   for(const attr of Object.values(g.attributes))attr.onUpload(dropVertexCopy)
   // A restored WebGL context needs a fresh upload. Rebuild from the same
   // compact prototypes instead of retaining a second copy of every vertex.
   recover.push(()=>{
    if(g.attributes.position.array)return
    const {positions,normals,road,slot}=bake(rows)
    const arrays={position:positions,normal:normals,roadway:road,materialSlot:slot}
    for(const [key,attr] of Object.entries(g.attributes))attr.array=arrays[key]
   })
  }
  spatial.add(mesh,rows.map(({i,g,tower,cover})=>({tower,cover,aabb_min:i.aabb_min,aabb_max:i.aabb_max,indices:g.index.count,
   building_id:i.building_id,category:i.category,part:verticalPart(i),deck:roadSurface(i)===5,role:cutRole(i),cut_role:i.cut_role,cut_floor:i.cut_floor,cut_floor_y:i.cut_floor_y})),rows.packet?.index)
  rows.packet=undefined
  mesh.customDepthMaterial=shaders.depth
  mesh.layers.enable(1)
  mesh.matrixAutoUpdate=false
  nodes.push(mesh)
 }
 for(const rows of repeated)add(instances(rows,shaders.solid),rows)
 for(const rows of chunks)add(new T.Mesh(geometry(rows.packet??bake(rows)),shaders.solid),rows)
 for(const rows of facades){
  const mesh=new T.Mesh(geometry(rows.packet??bake(rows)),[shaders.facadeBase,shaders.facadeDepth,shaders.facade])
  mesh.userData.facade=true
  mesh.geometry.addGroup(0,mesh.geometry.index.count,0)
  add(mesh,rows)
  mesh.renderOrder=1001
  mesh.layers.disable(1)
 }
 const draws=nodes.length,u=shaders.u
 const passes=new Map([['body',sectionPass(u)]])
 // Numeric keys identify isolated shell volumes.
 const shellRows=new Map()
 for(const rows of walls.values())for(const row of rows)if(row.i.shellSlot){
  const slot=row.i.shellSlot
  shellRows.set(slot,row)
  passes.set(slot,sectionPass(u,passes.size,slot))
 }
 for(const p of passes.values())nodes.push(...p.nodes)
 const dispose=layers=>{for(const layer of layers.values())layer.dispose()}
 let proxyKey,proxy,planes,turn
 const sections=new Map()
 function release(geometries){
  released=true
  table.dispose()
  for(const pass of passes.values())pass.dispose()
  jobs?.close()
  for(const item of sections.values())for(const g of item.proxy.values())geometries?geometries.add(g):g.dispose()
  sections.clear();proxy=null;proxyKey=''
 }
 let released=false,waiting='',serial=0
 function cache(key,item){
  sections.delete(key)
  sections.set(key,item)
  trim(key)
 }
 function trim(key){
  // Never evict the visible proxy during a pending handoff. Trim again on
  // activation so oversized floors keep no previous layer behind them.
  while(sections.size>2||[...sections.values()].reduce((n,v)=>n+v.bytes,0)>64*1024**2){
   const oldest=[...sections.keys()].find(k=>k!==key&&sections.get(k).proxy!==proxy)
   if(!oldest)break
   dispose(sections.get(oldest).proxy);sections.delete(oldest)
  }
 }
 function sectionKey(id,top,low,gates){
  let key=[id,top,low].join(':')
  gates?.forEach((g,slot)=>{key+=':'+slot+':'+g.top+':'+g.low})
  return key
 }
 function prepare(id,top,low,gates){
  const key=sectionKey(id,top,low,gates)
  if((!walls.has(id)&&!gates?.size)||sections.has(key)){
   if(waiting){waiting='';serial++;jobs?.cancel()}
   return true
  }
  if(waiting===key)return false
  const version=++serial
  if(waiting)jobs?.cancel()
  const parts=new Map()
  for(const row of walls.get(id)??[])if(needsSectionCap(row.i)&&!gates?.has(row.i.shellSlot)&&row.i.minY<top&&row.i.maxY>low)group(parts,row.i.color,row)
  const cuts=new Map()
  gates?.forEach(({top,low},slot)=>{
   const row=shellRows.get(slot)
   if(row&&row.i.minY<top&&row.i.maxY>low){
    parts.set(slot,[row])
    cuts.set(slot,{top,low})
   }
  })
  const cut={top,low}
  const sync=()=>completeSection([...parts].map(([color,rows])=>[color,sectionPacket(rows,cuts.get(color)??cut)]))
  if(!jobs||!parts.size){
   cache(key,sync());return true
  }
  waiting=key
  // Keep the last completed cut intact until every material has arrived.
  // A superseded request must never repaint a different floor or scene.
  Promise.all([...parts].map(async ([color,rows])=>[color,await jobs.run(rows,cuts.get(color)??cut)])).then(packets=>{
   if(released||version!==serial)return
   cache(key,completeSection(packets))
   waiting='';invalidate?.()
  }).catch(()=>{
   if(released||version!==serial)return
   jobs.cancel()
   cache(key,sync());waiting='';invalidate?.()
  })
  return false
 }
 return {structures:id=>walls.get(id)??[],spatial,nodes,faces,paintFaces,mirrored,instanced,draws,release,prepare,
  fade,restore(){restore();for(const rebuild of recover)rebuild()},
  get pending(){return !!waiting},
  reveal(id,dt=1,camera,gates){
   if(!walls.has(id)&&!gates?.size){
    for(const p of passes.values())p.update(null)
    if(proxy){proxy=null;proxyKey='';trim()}
    return false
   }
   const top=u.cutY.value,low=u.lowY.value
   const key=sectionKey(id,top,low,gates)
   if(proxyKey!==key){
    let item=sections.get(key)
    if(!item){
     if(!prepare(id,top,low,gates))return false
     item=sections.get(key)
    }
    planes=item.planes;proxy=item.proxy;turn={}
    cache(key,item)
    proxyKey=key
   }
   const {eye,aim}=u
   // Camera is reflected in X, whereas the source geometry stays in Unity XZ.
   const desired=rearFace(planes,eye.value.x-aim.value.x,aim.value.z-eye.value.z,turn.face)
   const moving=turnRear(turn,desired,dt)
   const {x,z,edge,valid}=turn.face
   const gain=turn.gain*turn.gain*(3-2*turn.gain)
   u.rear.value.set(-x,z,edge-.54,valid?gain:0)
   for(const [color,p]of passes){
    const geo=proxy.get(color)
    if(camera&&geo)geo.userData.cull?.(camera,u,gates?.get(color))
    p.update(geo?.drawRange.count?geo:null,gates?.get(color)?.top??top)
   }
   return moving
  }}
}
// A game LOD can have open backs, shared floors and one-sided decals. Winding
// counts on these meshes leak outside the cut. Reconstruct closed volumes only
// where the horizontal slice has matching parallel skins or a small closed loop.
// Keep real closed meshes in the stencil pass. Match coincident positions
// across normal/UV seams, and require every directed edge to cancel.
const closure=new WeakMap()
export function isClosed(g){
 if(closure.has(g))return closure.get(g)
 const pos=g.attributes.position,ix=g.index.array,points=new Map(),edges=new Map()
 const refs=new Uint32Array(pos.count)
 for(let i=0;i<pos.count;i++){
  const key=pos.getX(i)+','+pos.getY(i)+','+pos.getZ(i)
  if(!points.has(key))points.set(key,points.size)
  refs[i]=points.get(key)
 }
 function edge(a,b){
  if(a===b)return
  const k=a<b?a*pos.count+b:b*pos.count+a
  const balance=(edges.get(k)||0)+(a<b?1:-1)
  if(balance)edges.set(k,balance)
  else edges.delete(k)
 }
 for(let i=0;i<ix.length;i+=3){
  const a=refs[ix[i]],b=refs[ix[i+1]],c=refs[ix[i+2]]
  edge(a,b);edge(b,c);edge(c,a)
 }
 const ok=points.size>=4&&!edges.size
 closure.set(g,ok)
 return ok
}
function slices(g,y,start,end){
 const a=g.attributes.position.array,ix=g.index.array,lines=[]
 for(let j=start;j<end;j+=3){
  const A=ix[j]*3,B=ix[j+1]*3,C=ix[j+2]*3
  const e=a[A+1]>y,f=a[B+1]>y,h=a[C+1]>y
  if(e===f&&f===h)continue
  const pts=[]
  for(const [i,k] of [[A,B],[B,C],[C,A]]){
   if((a[i+1]>y)===(a[k+1]>y))continue
   const t=(y-a[i+1])/(a[k+1]-a[i+1])
   const x=a[i]+t*(a[k]-a[i]),z=a[i+2]+t*(a[k+2]-a[i+2])
   pts.push([x,z])
  }
  const [[x,z],[X,Z]]=pts,d=Math.hypot(X-x,Z-z)
  if(d<.0001)continue
  const nx=(a[B+1]-a[A+1])*(a[C+2]-a[A+2])-(a[B+2]-a[A+2])*(a[C+1]-a[A+1])
  const nz=(a[B]-a[A])*(a[C+1]-a[A+1])-(a[B+1]-a[A+1])*(a[C]-a[A])
  lines.push({x,z,X,Z,d,u:(X-x)/d,v:(Z-z)/d,nx,nz})
 }
 return lines
}
function volume(vertices,indices,q,bottom,top,seen){
 let area=0
 for(let i=0;i<q.length;i++){
  const a=q[i],b=q[(i+1)%q.length]
  area+=a[0]*b[1]-a[1]*b[0]
 }
 if(Math.abs(area)<1e-6)return
 if(area<0)q.reverse()
 // Only eliminate an entire repeated extrusion in the same colour and
 // vertical slice. Compare the actual Float32 ring up to cyclic rotation.
 // No rounding tolerance, partial face cancellation or cross-storey merges.
 let first=0
 const ring=q.map(([x,z])=>Math.fround(x)+','+Math.fround(z))
 for(let j=1;j<ring.length;j++)if(ring[j]<ring[first])first=j
 const key=ring.slice(first).concat(ring.slice(0,first)).join('|')
 if(seen.has(key))return
 seen.add(key)
 const start=vertices.length/3,n=q.length
 const triangles=n===4?[[0,1,2],[0,2,3]]:T.ShapeUtils.triangulateShape(q.map(([x,z])=>new T.Vector2(x,z)),[])
 for(const h of [bottom,top])for(const [x,z] of q)vertices.push(x,h,z)
 for(const [a,b,c] of triangles)indices.push(start+a,start+b,start+c,start+a+n,start+c+n,start+b+n)
 for(let i=0;i<n;i++){
  const a=start+i,b=start+(i+1)%n
  indices.push(a,a+n,b,b,a+n,b+n)
 }
}
function smallLoops(lines,emit){
 const edges=new Map(),points=new Map()
 const key=(a,b)=>Math.round(a*500)+':'+Math.round(b*500)
 for(const {x,z,X,Z} of lines){
  const a=key(x,z),b=key(X,Z)
  if(a===b)continue
  points.set(a,[x,z]);points.set(b,[X,Z])
  if(!edges.has(a))edges.set(a,new Set())
  if(!edges.has(b))edges.set(b,new Set())
  edges.get(a).add(b);edges.get(b).add(a)
 }
 const done=new Set()
 for(const start of edges.keys()){
  if(done.has(start))continue
  const path=[]
  let prev,cur=start
  while(!done.has(cur)&&edges.get(cur).size===2){
   path.push(points.get(cur));done.add(cur)
   const [a,b]=edges.get(cur)
   const next=a===prev?b:a
   prev=cur;cur=next
  }
  if(cur!==start||path.length<3)continue
  const x=path.map(p=>p[0]),z=path.map(p=>p[1])
  // An enclosed courtyard or room is not a solid post.
  if(Math.hypot(Math.max(...x)-Math.min(...x),Math.max(...z)-Math.min(...z))<1.12)emit(path)
 }
}
// Bound the shader's monotone profile over a reflected world AABB.
// Keep the whole curved transition band, including both ends during animation.
function cutRange(box,u,upper){
 const h=u.cutY.value,l=u.lowY.value,peel=u.peel.value,r=u.rear.value
 // Curved global bounds cannot reject geometry on a locally raised ramp.
 if(u.focusSupport?.value)return upper?h:l
 const dot=(r.x*((r.x>=0)===upper?box.max.x:box.min.x)
          +r.y*((r.y>=0)===upper?box.max.z:box.min.z))
 const back=upper?dot>=r.z-.86:dot>=r.z+.01
 return h-(h-l)*peel*(back?1-r.w:1)
}
// Bucket complete closed volumes, not individual faces. A partial winding
// count would leave a stencil leak at the frustum or at a subcell boundary.
function sectionTiles(vertices,indices){
 const tiles=new Map()
 let first=0,offset=0
 function finish(){
  if(offset===indices.length)return
  let x=Infinity,y=Infinity,z=Infinity,X=-Infinity,Y=-Infinity,Z=-Infinity
  for(let j=first;j<vertices.length;j+=3){
   const a=-vertices[j],b=vertices[j+1],c=vertices[j+2]
   x=Math.min(x,a);X=Math.max(X,a);y=Math.min(y,b);Y=Math.max(Y,b);z=Math.min(z,c);Z=Math.max(Z,c)
  }
  const key=[Math.floor((x+X)/24),Math.floor((z+Z)/24),Math.round(1000*y),Math.round(1000*Y)].join(',')
  let t=tiles.get(key)
  if(!t){
   t={box:new T.Box3(),runs:[],count:0,visible:true}
   tiles.set(key,t)
  }
  const {min,max}=t.box
  min.set(Math.min(x,min.x),Math.min(y,min.y),Math.min(z,min.z))
  max.set(Math.max(X,max.x),Math.max(Y,max.y),Math.max(Z,max.z))
  if(t.runs.at(-1)===offset)t.runs[t.runs.length-1]=indices.length
  else t.runs.push(offset,indices.length)
  t.count+=indices.length-offset
  first=vertices.length;offset=indices.length
 }
 function attach(g){
  if(!indices.length)return
  const index=g.index.setUsage(T.DynamicDrawUsage)
  const source=new index.array.constructor(indices.length)
  const rows=[...tiles.values()]
  let cursor=0
  for(const t of rows){
   t.start=cursor
   for(let j=0;j<t.runs.length;j+=2){
    const run=index.array.subarray(t.runs[j],t.runs[j+1])
    source.set(run,cursor);cursor+=run.length
   }
   delete t.runs
  }
  if(cursor!==source.length)throw Error('剖面分块不完整')
  g.userData.section={source,rows}
  g.userData.cull=sectionCuller(g,index,source,rows)
 }
 return {finish,attach}
}
// Complete proxies live in the CPU cache. Page in vertices by source index
// on first use and keep their slots stable as the eye crosses tile edges.
// Repacking affects only storage, never triangle order or winding counts.
export function residentCut(g,position,source,tiles){
 const lookup=new Uint32Array(position.length/3)
 let slots=0,capacity=0,ix,attr
 function write(count){
  if(!count)return
  if(count>capacity){
   if(capacity)g.dispose()
   capacity=Math.min(source.length,Math.max(256,Math.ceil(count*1.5)))
   ix=new T.BufferAttribute(new source.constructor(capacity),1).setUsage(T.DynamicDrawUsage)
   attr=new T.BufferAttribute(new Float32Array(Math.min(position.length,3*capacity)),3).setUsage(T.DynamicDrawUsage)
   g.setIndex(ix);g.setAttribute('position',attr)
   lookup.fill(0);slots=0
  }
  let cursor=0,first=slots
  for(const t of tiles)if(t.visible){
   for(let j=t.start,end=j+t.count;j<end;j++){
    const v=source[j]
    let slot=lookup[v]
    if(!slot){
     if(slots===attr.count){
      // Empty the arena once. Even unindexed triangles fit in count slots.
      lookup.fill(0);slots=0
      return write(count)
     }
     const dst=slots*3,src=v*3
     attr.array[dst]=position[src]
     attr.array[dst+1]=position[src+1]
     attr.array[dst+2]=position[src+2]
     slot=lookup[v]=++slots
    }
    ix.array[cursor++]=slot-1
   }
  }
  if(slots>first){
   attr.clearUpdateRanges();attr.addUpdateRange(first*3,(slots-first)*3);attr.needsUpdate=true
  }
  ix.clearUpdateRanges();ix.addUpdateRange(0,count);ix.needsUpdate=true
 }
 for(const t of tiles)t.visible=false
 g.setDrawRange(0,0)
 return sectionCuller(g,null,null,tiles,write)
}
// Keep only typed streams and bucket bounds alive in the storey cache.
function sectionCuller(g,index,source,rows,upload){
 const frustum=new T.Frustum(),matrix=new T.Matrix4()
 return (camera,u,gate)=>{
   frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
   let changed=false
   for(const t of rows){
    const b=t.box,hit=frustum.intersectsBox(b)&&b.min.y<=(gate?.top??cutRange(b,u,true))+.01&&b.max.y>=(gate?.low??cutRange(b,u,false))-.01
    if(hit!==t.visible){changed=true;t.visible=hit}
   }
   if(!changed)return
   let count=0
   for(const t of rows)if(t.visible){
    if(!upload)index.array.set(source.subarray(t.start,t.start+t.count),count)
    count+=t.count
   }
   g.setDrawRange(0,count)
   if(upload)upload(count)
   else if(count){index.clearUpdateRanges();index.addUpdateRange(0,count);index.needsUpdate=true}
 }
}
export function sectionVolume(g,y,low=y){
 const vertices=[],indices=[],open=[]
 const tiles=sectionTiles(vertices,indices)
 const parts=g.userData.parts??[{start:0,end:g.index.count,source:g}]
 for(const {start,end,source,minY,maxY} of parts){
  if(y<minY||low>maxY)continue
  if(isClosed(source)){
   const remap=new Map()
   for(let j=start;j<end;j++){
    const v=g.index.array[j],p=g.attributes.position
    if(!remap.has(v)){
     remap.set(v,vertices.length/3)
     vertices.push(p.getX(v),p.getY(v),p.getZ(v))
    }
    indices.push(remap.get(v))
   }
   tiles.finish()
  }else open.push({start,end,minY,maxY})
 }
 // Sample open skins at both plateaux and along the short curved join.
 // Keep their proxy slabs disjoint in height so window and door voids survive.
 const count=Math.max(1,Math.ceil((y-low)/.48)+1)
 const dy=(y-low)/Math.max(1,count-1)
 for(let j=0;j<count;j++){
  const at=low+j*dy,lines=[]
  for(const {start,end,minY,maxY} of open){
   if(at<minY||at>maxY)continue
   for(const line of slices(g,at,start,end))lines.push(line)
  }
  const bottom=j?at-dy*.5:low-.13,top=j===count-1?y+.13:at+dy*.5
  const seen=new Set()
  sealSkins(lines,q=>{volume(vertices,indices,q,bottom,top,seen);tiles.finish()})
 }
 const out=new T.BufferGeometry()
 out.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
 out.setIndex(indices)
 tiles.attach(out)
 return out
}
// A wall skin is typically split into triangles. Follow exactly touching
// collinear edges so T-junctions can span a triangle seam, never a doorway.
function wallRuns(lines){
 const at=new Map(),done=new Set(),runs=[]
 const key=(x,z)=>Math.round(x*500)+':'+Math.round(z*500)
 for(const l of lines){
  group(at,key(l.x,l.z),l)
  group(at,key(l.X,l.Z),l)
 }
 for(const l of lines){
  if(done.has(l))continue
  done.add(l)
  const extend=(x,z,dir)=>{
   let dist=0
   for(;;){
    let next=0,chosen
    for(const b of at.get(key(x,z))??[]){
     if(done.has(b)||l.nx*b.nx+l.nz*b.nz<=0||Math.abs(l.u*b.v-l.v*b.u)>.004)continue
     for(const [X,Z] of [[b.x,b.z],[b.X,b.Z]]){
      const t=((X-l.x)*l.u+(Z-l.z)*l.v)*dir
      if(t>dist+.0001&&Math.abs((X-l.x)*l.v-(Z-l.z)*l.u)<.003){next=t;chosen=b;x=X;z=Z}
     }
    }
    if(!chosen)return dist
    done.add(chosen);dist=next
   }
  }
  const back=extend(l.x,l.z,-1),end=Math.max(l.d,extend(l.X,l.Z,1))
  runs.push({...l,x:l.x-back*l.u,z:l.z-back*l.v,X:l.x+end*l.u,Z:l.z+end*l.v,d:back+end})
 }
 return runs
}
function sealSkins(lines,emit){

 smallLoops(lines,emit)
 pairSkins(lines,emit,false)
 pairSkins(wallRuns(lines),emit,true)
}
function pairSkins(lines,emit,onlyGaps){
 // Project neighbours onto each edge and pair only its nearest overlapping
 // skin over each sub-interval. Unpaired edges at doors stay open.
 const cells=new Map()
 function visit(a,pad,fn){
  const x0=Math.floor((Math.min(a.x,a.X)-pad)/2),x1=Math.floor((Math.max(a.x,a.X)+pad)/2)
  const z0=Math.floor((Math.min(a.z,a.Z)-pad)/2),z1=Math.floor((Math.max(a.z,a.Z)+pad)/2)
  for(let i=x0;i<=x1;i++)for(let j=z0;j<=z1;j++)fn(i*65536+j)
 }
 for(const a of lines){a.visited=null;visit(a,0,k=>group(cells,k,a))}
 for(const a of lines){
  const seen=[],hits=[],splits=new Set()
  visit(a,.82,k=>{
   for(const b of cells.get(k)??[]){
    if(b===a||b.visited===a)continue
    b.visited=a
    seen.push(b)
    if(Math.abs(a.u*b.u+a.v*b.v)<.996)continue
    const p=(b.x-a.x)*a.u+(b.z-a.z)*a.v,q=(b.X-a.x)*a.u+(b.Z-a.z)*a.v
    const l=Math.max(0,Math.min(p,q)),r=Math.min(a.d,Math.max(p,q))
    if(r-l<.001)continue
    const dist=(b.z-a.z)*a.u-(b.x-a.x)*a.v
    const slope=(b.v*a.u-b.u*a.v)/(b.u*a.u+b.v*a.v)
    const d=dist-slope*p,dl=d+slope*l,dr=d+slope*r
    if(dl*dr<=0||Math.min(Math.abs(dl),Math.abs(dr))<.012||Math.max(Math.abs(dl),Math.abs(dr))>.82)continue
    // Two faces looking into an opening bound air, not the wall core.
    if(Math.abs(dl)>.32&&(a.nz*a.u-a.nx*a.v)*dl>0&&(b.nz*a.u-b.nx*a.v)*dl<0)continue
    // Broad reveals can span many short triangles. Require normals pointing
    // out of the core on both skins before admitting a short thick pairing.
    const outward=(a.nz*a.u-a.nx*a.v)*dl<0&&(b.nz*a.u-b.nx*a.v)*dl>0
    if(Math.abs(d+slope*(l+r)*.5)>.52&&Math.max(a.d,b.d)<1.5&&!outward)continue
    hits.push({l,r,d,slope});splits.add(l);splits.add(r)
   }
  })
  const ts=[...splits].sort((v,w)=>v-w)
  const point=(t,h=0)=>[a.x+a.u*t-a.v*h,a.z+a.v*t+a.u*h]
  let prev
  for(let i=1;i<ts.length;i++){
   const l=ts[i-1],r=ts[i],m=(l+r)*.5
   let best,dist=Infinity
   for(const h of hits){
    if(m<h.l||m>h.r)continue
    const gap=Math.abs(h.d+m*h.slope)
    if(gap<dist){best=h;dist=gap}
   }
   if(!best)continue
   const start=best.d+l*best.slope,end=best.d+r*best.slope
   // Only continue a paired skin at an L corner if the unbroken outer
   // face ends at a perpendicular return looking into the same wall core.
   const closeEnd=(t,depth,dir)=>{
    const tip=dir<0?0:a.d,span=(tip-t)*dir
    if(span<=.001||span>.56||span>Math.abs(depth)*2+.04)return
    const [x,z]=point(tip)
    for(const b of seen){
     if(Math.abs(a.u*b.u+a.v*b.v)>.035)continue
     const s=(x-b.x)*b.u+(z-b.z)*b.v
     if(s<-.012||s>b.d+.012||Math.abs((z-b.z)*b.u-(x-b.x)*b.v)>.012)continue
     const toward=Math.sign(depth)*(a.u*b.v-a.v*b.u)
     if((toward>0?b.d-s:s)<Math.abs(depth)-.025)continue
     emit([point(t),point(tip),point(tip,depth),point(t,depth)])
     break
    }
   }
   if(onlyGaps&&!prev)closeEnd(l,start,-1)
   if(onlyGaps&&i===ts.length-1)closeEnd(r,end,1)
   // A T junction interrupts the inner skin, while its outer face continues.
   // Bridge only short gaps backed by this same uninterrupted source edge.
   if(prev&&l-prev.t>.001&&l-prev.t<.48&&Math.abs(start-prev.depth)<.055&&start*prev.depth>0)
    emit([point(prev.t),point(l),point(l,start),point(prev.t,prev.depth)])
   if(!onlyGaps)emit([point(l),point(r),point(r,end),point(l,start)])
   prev={t:r,depth:end}
  }
 }
 for(const a of lines)a.visited=null
}

// Keep one terrain mesh. Reorder its triangle indices by tile without
// re-tessellating or changing holes, and submit only intersecting ranges.
export function tileGround(mesh){
 const g=mesh.geometry,p=g.attributes.position.array,ix=g.index.array
 const groups=new Map(),spatial=spatialIndex()
 for(let j=0;j<ix.length;j+=3){
  const a=3*ix[j],b=3*ix[j+1],c=3*ix[j+2]
  const key=cellKey((p[a]+p[b]+p[c])/3,(p[a+2]+p[b+2]+p[c+2])/3)
  let tile=groups.get(key)
  if(!tile){
   tile={aabb_min:[Infinity,Infinity,Infinity],aabb_max:[-Infinity,-Infinity,-Infinity],indices:0}
   groups.set(key,tile)
  }
  tile.indices+=3
  for(let k=0;k<3;k++){
   tile.aabb_min[k]=Math.min(tile.aabb_min[k],p[a+k],p[b+k],p[c+k])
   tile.aabb_max[k]=Math.max(tile.aabb_max[k],p[a+k],p[b+k],p[c+k])
  }
 }
 let start=0
 for(const t of groups.values()){t.pos=start;start+=t.indices}
 const sorted=new Uint32Array(ix.length)
 for(let j=0;j<ix.length;j+=3){
  const a=3*ix[j],b=3*ix[j+1],c=3*ix[j+2]
  const tile=groups.get(cellKey((p[a]+p[b]+p[c])/3,(p[a+2]+p[b+2]+p[c+2])/3))
  sorted[tile.pos++]=ix[j];sorted[tile.pos++]=ix[j+1];sorted[tile.pos++]=ix[j+2]
 }
 g.setIndex(new T.BufferAttribute(sorted,1))
 spatial.add(mesh,[...groups.values()])
 return spatial
}
