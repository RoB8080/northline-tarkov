import {facadePlanes,rearFace,turnRear} from './focus.mjs'
import {sectionPass} from './shader.mjs'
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
 const upper=role===1&&['floor','structure','road'].includes(i.category)?i.maxY:1e5
 return [i.building_id,role,Number.isFinite(i.cut_floor_y)?i.cut_floor_y:i.minY,
  role===1?upper:(Number.isInteger(i.cut_floor)?i.cut_floor:-1)]
}
function group(map,key,item){
 if(!map.has(key))map.set(key,[])
 map.get(key).push(item)
}
// Non-repeating geometry uses spatial batches instead of a draw per unique mesh.
function bake(rows,material,record=false){
 const parts=[]
 let nv=0,ni=0
 for(const {g} of rows){nv+=g.attributes.position.count;ni+=g.index.count}
 const positions=new Float32Array(nv*3),normals=new Int16Array(nv*3),tags=new Float32Array(nv*4),colors=new Uint16Array(nv*3)
 const index=nv<=65535?new Uint16Array(ni):new Uint32Array(ni)
 const upper=!record&&rows[0].anchor?new Float32Array(4*nv):null
 const road=new Uint8Array(nv)
 const n=new T.Vector3(),m=new T.Matrix3()
 let first=0,offset=0
 for(const {g,mt,i,rgb,anchor} of rows){
  const {position,normal}=g.attributes,attr=tag(i)
  if(record)parts.push({start:offset,end:offset+g.index.count,minY:i.minY,maxY:i.maxY,source:g})
  m.getNormalMatrix(mt)
  for(let j=0;j<position.count;j++){
   const k=first+j
   n.fromBufferAttribute(position,j).applyMatrix4(mt).toArray(positions,k*3)
   n.fromBufferAttribute(normal,j).applyMatrix3(m).normalize().multiplyScalar(32767).toArray(normals,k*3)
   if(upper)upper.set(anchor,k*4)
   colors.set(rgb,k*3);tags.set(attr,k*4);road[k]=roadSurface(i)
  }
  for(const a of g.index.array)index[offset++]=first+a
  first+=position.count
 }
 const out=new T.BufferGeometry()
 out.setIndex(new T.BufferAttribute(index,1))
 if(upper)out.setAttribute('upper',new T.BufferAttribute(upper,4))
 out.setAttribute('position',new T.BufferAttribute(positions,3))
 out.setAttribute('normal',new T.BufferAttribute(normals,3,true))
 out.setAttribute('roadway',new T.BufferAttribute(road,1))
 out.setAttribute('tag',new T.BufferAttribute(tags,4))
 out.setAttribute('paint',new T.BufferAttribute(colors,3,true))
 if(record)out.userData.parts=parts
 return new T.Mesh(out,material)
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
  if(g?.anchor&&i.maxY>g.anchor[3]){
   // A detached mesh may include road tiles or the podium as well as the roof.
   // A site's only surveyed storey can be a basement. Keep the street
   // above it through the highest measured landing on its tower.
   const keep=Math.max(g.anchor[3],g.podium??-Infinity)
   const floor=i.upper_shell_y??(i.building_id?keep:Math.max(keep,g.a[1]+8))
   if(i.maxY>floor)result.set(i,floor===g.anchor[3]?g.anchor:[...g.anchor.slice(0,3),floor])
  }
 }
 return result
}
function instances(rows,material){
 const g=rows[0].g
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
    if(h<2.15||a.y>l.cut+.16)continue
    const bin=Math.round(h*20),spans=evidence[k]
    spans.set(bin,(spans.get(bin)??0)+size)
   }
  }
 }
 b.levels.forEach((l,k)=>{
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
const cellSize=160
function cellKey(x,z){return Math.floor(x/cellSize)+','+Math.floor(z/cellSize)}
export function spatialIndex(uniforms){
 const cells=new Map(),batches=[]
 const frustum=new T.Frustum(),matrix=new T.Matrix4(),tmp=new T.Vector3()
 let stamp=0
 function add(mesh,items){
  const inst=mesh.isInstancedMesh
  const g=mesh.geometry
  const attrs=inst?[mesh.instanceMatrix,...Object.values(g.attributes).filter(v=>v.isInstancedBufferAttribute)]:[g.index]
  const streams=attrs.map(attr=>{
   attr.setUsage(T.DynamicDrawUsage)
   return {attr,source:attr.array.slice()}
  })
  let first=0
  const records=items.map(i=>{
   const [x,y,z]=i.aabb_min,[X,Y,Z]=i.aabb_max
   const key=cellKey((x+X)*.5,(z+Z)*.5)
   let cell=cells.get(key)
   if(!cell)cells.set(key,cell={box:new T.Box3(),entries:[]})
   const box=new T.Box3(new T.Vector3(-X,y,z),new T.Vector3(-x,Y,Z))
   const extent=Math.max(X-x,Y-y,Z-z)
   const small=i.building_id>0&&i.cut_role==='interior_prop'&&extent<=3.25
   const entry={box,first,count:inst?1:i.indices,stamp:0,owner:i.building_id,
    deck:i.deck,role:i.role,storey:i.cut_floor??-1,origin:i.cut_floor_y??y,
    limit:small?Math.max(112,extent*113):Infinity,far:false}
   first+=entry.count
   cell.box.union(box);cell.entries.push(entry)
   return entry
  })
  if(first!==(inst?mesh.count:g.index.count))throw Error('区块几何范围不一致')
  mesh.frustumCulled=false
  batches.push({mesh,records,streams,inst,prev:new Uint8Array(records.length).fill(1)})
 }
 function update(cam,eye,focus,shadow=false){
  stamp++
  frustum.setFromProjectionMatrix(matrix.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse))
  let active=0,visible=0,culledSmall=0,culledLevel=0
  const cut=focus&&uniforms?.house.value===focus?uniforms:null
  const zones=cut?.accessTable?.value?.userData.bounds.get(cut.storeys.value.image.data[4*focus+3])
  for(const {box,entries} of cells.values()){
   if(!frustum.intersectsBox(box))continue
   active++
   for(const r of entries){
    if(!frustum.intersectsBox(r.box))continue
    // Mirror only definite whole-object discards, in both shadow and colour passes.
    // Lower storeys remain visible through atria. Never clip a prop on its top Y.
    if(cut&&r.owner===focus&&(
     r.role===2||
     r.role===1&&r.box.min.y>cutRange(r.box,cut,true)+.01&&
      !(r.deck&&Math.abs(r.origin-cut.baseY.value)<.05&&r.box.min.y<=cut.detailY.value+.01)||
     r.role===0&&(cut.below.value?r.origin>cut.detailY.value+.002:r.storey>cut.viewFloor.value+.5)
    )&&!zones?.some(({box:[x,z,X,Z],min,max})=>
      r.box.max.x>=-X&&r.box.min.x<=-x&&r.box.max.z>=z&&r.box.min.z<=Z&&r.box.max.y>=min&&r.box.min.y<=max
    )){culledLevel++;continue}
    if(r.limit!==Infinity&&r.owner!==focus){
     const distance=tmp.copy(eye).clamp(r.box.min,r.box.max).distanceToSquared(eye)
     // Keep an overlapping distance band between entry and exit to prevent flicker.
     if(!shadow)r.far=distance>(r.limit*(r.far ? .91 : 1.06))**2
     if(r.far||shadow&&distance>Math.min(125,r.limit)**2){culledSmall++;continue}
    }
    r.stamp=stamp;visible++
   }
  }
  // Compact into one prefix per original batch. Reuse the immutable full
  // buffers for the next camera. No buffer is uploaded if the subset is stable.
  for(const {mesh,records,streams,inst,prev} of batches){
   let count=0,changed=false
   for(let j=0;j<records.length;j++){
    const r=records[j],hit=Number(r.stamp===stamp)
    if(hit)count+=r.count
    if(hit!==prev[j])changed=true
   }
   mesh.visible=count>0
   if(!count||!changed)continue
   let offset=0
   for(let j=0;j<records.length;j++){
    const r=records[j]
    prev[j]=Number(r.stamp===stamp)
    if(!prev[j])continue
    for(const {attr,source} of streams){
     const n=attr.itemSize
     attr.array.set(source.subarray(r.first*n,(r.first+r.count)*n),offset*n)
    }
    offset+=r.count
   }
   if(inst)mesh.count=count
   else mesh.geometry.setDrawRange(0,count)
   for(const {attr} of streams){
    attr.clearUpdateRanges();attr.addUpdateRange(0,count*attr.itemSize)
    attr.needsUpdate=true
   }
  }
  return {active,total:cells.size,visible,culledSmall,culledLevel}
 }
 return {add,update}
}

export function assemble(meta,bin,shaders,sites=[]){
 const spatial=spatialIndex(shaders.u)
 const groups=new Map(),chunks=new Map(),geo=new Map(),walls=new Map(),nodes=[],facades=new Map()
 let faces=0,mirrored=0,instanced=0,paintFaces=0
 const underground=new Set(sites.filter(s=>s.below).map(s=>s.id))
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
  if(underground.has(i.building_id)&&i.category==='structure'&&cutRole(i)===1&&p.index_count>=300){
   row.g=trimPaint(row.g,mt)
   paintFaces+=(p.index_count-row.g.index.count)/3
  }
  row.key=row.g===geo.get(key)?key:row.g
  all.push(row)
  if(i.building_id&&sites.length)group(owned,i.building_id,row)
  if(i.building_id&&cutRole(i)===1)group(walls,i.building_id,row)
 }
 for(const b of sites)slabLimits(b,owned.get(b.id)??[])
 const upper=upperGroups(meta.instances,sites)
 for(const row of all){
  const i=row.i
  row.anchor=upper.get(i)
  if(row.anchor)group(facades,cellKey((i.aabb_min[0]+i.aabb_max[0])*.5,(i.aabb_min[2]+i.aabb_max[2])*.5),row)
  else group(groups,row.key,row)
 }
 function add(mesh,rows){
  spatial.add(mesh,rows.map(({i,g})=>({aabb_min:i.aabb_min,aabb_max:i.aabb_max,indices:g.index.count,
   building_id:i.building_id,deck:roadSurface(i)===5,role:cutRole(i),cut_role:i.cut_role,cut_floor:i.cut_floor,cut_floor_y:i.cut_floor_y})))
  mesh.layers.enable(1)
  mesh.matrixAutoUpdate=false
  nodes.push(mesh)
 }
 // Reserve a draw budget for terrain tiles, stencil and the shadow pass.
 // Batch lower savings into their cell instead of splitting by prototype.
 const savings=rows=>(rows.length-1)*rows[0].g.attributes.position.count
 const repeated=new Set([...groups.values()].filter(rows=>
   (rows.length>=24||rows.length>5&&rows[0].g.index.count>3600)&&
   (groups.size<128||rows.length*rows[0].g.attributes.position.count>4700))
   .sort((a,b)=>savings(b)-savings(a)).slice(0,140))
 for(const rows of groups.values()){
  if(repeated.has(rows)){
   instanced+=rows.length;add(instances(rows,shaders.solid),rows)
  }else for(const row of rows){
   const {aabb_min:a,aabb_max:b}=row.i
   group(chunks,cellKey((a[0]+b[0])*.5,(a[2]+b[2])*.5),row)
  }
 }
 for(const rows of chunks.values())add(bake(rows,shaders.solid),rows)
 for(const rows of facades.values()){
  const mesh=bake(rows,[shaders.facadeBase,shaders.facade])
  mesh.userData.facade=true
  for(const pass of [0,1])mesh.geometry.addGroup(0,mesh.geometry.index.count,pass)
  add(mesh,rows)
  mesh.renderOrder=80
  mesh.layers.disable(1)
 }
 // One stencil volume per paint group; all share a single rear profile.
 const draws=nodes.length,u=shaders.u
 const colors=new Map()
 for(const rows of walls.values())for(const {i} of rows){
  const order=i.category==='door'?2:i.category==='window'?1:0
  colors.set(i.color,Math.max(order,colors.get(i.color)??0))
 }
 const passes=new Map([...colors].sort((a,b)=>a[1]-b[1]).map(([color],n)=>[color,sectionPass(u,color,n)]))
 for(const p of passes.values())nodes.push(...p.nodes)
 const dispose=layers=>{for(const layer of layers.values())layer.dispose()}
 let lastId,lastCut,lastBase,proxy,planes,turn
 const sections=new Map()
 function release(geometries){
  for(const item of sections.values())for(const g of item.proxy.values())geometries?geometries.add(g):g.dispose()
  sections.clear();proxy=null;lastId=0
 }
 return {structures:id=>walls.get(id)??[],spatial,nodes,faces,paintFaces,mirrored,instanced,draws,release,
  reveal(id,dt=1,camera){
   if(!walls.has(id)){for(const p of passes.values())p.update(null);return false}
   const top=u.cutY.value,low=u.lowY.value
   if(lastId!==id||lastCut!==top||lastBase!==low){
    const key=[id,top,low].join(':')
    let item=sections.get(key)
    if(!item){
     const parts=walls.get(id).filter(({i})=>i.minY<top&&i.maxY>low)
     const lines=[]
     const layers=new Map(),byPaint=new Map()
     for(const row of parts)group(byPaint,row.i.color,row)
     for(const [color,rows]of byPaint){
      const groupBody=bake(rows,shaders.solid,true).geometry
      for(const line of slices(groupBody,low,0,groupBody.index.count))lines.push(line)
      const geo=sectionVolume(groupBody,top,low)
      groupBody.dispose()
      if(geo.index.count)layers.set(color,geo)
      else geo.dispose()
     }
     item={planes:facadePlanes(lines),proxy:layers}
     if(sections.size>=5){
      const oldest=sections.keys().next().value
      dispose(sections.get(oldest).proxy);sections.delete(oldest)
     }
    }
    sections.delete(key);sections.set(key,item)
    planes=item.planes;proxy=item.proxy;turn={}
    lastId=id;lastCut=top;lastBase=low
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
    if(camera&&geo)geo.userData.cull?.(camera,u)
    p.update(geo??null,top)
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
function volume(vertices,indices,q,bottom,top){
 let area=0
 for(let i=0;i<q.length;i++){
  const a=q[i],b=q[(i+1)%q.length]
  area+=a[0]*b[1]-a[1]*b[0]
 }
 if(Math.abs(area)<1e-6)return
 if(area<0)q.reverse()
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
  g.userData.cull=sectionCuller(g,index,source,rows)
 }
 return {finish,attach}
}
// Keep only typed streams and bucket bounds alive in the storey cache.
function sectionCuller(g,index,source,rows){
 const frustum=new T.Frustum(),matrix=new T.Matrix4()
 return (camera,u)=>{
   frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
   let changed=false
   for(const t of rows){
    const b=t.box,hit=frustum.intersectsBox(b)&&b.min.y<=cutRange(b,u,true)+.01&&b.max.y>=cutRange(b,u,false)-.01
    if(hit!==t.visible){changed=true;t.visible=hit}
   }
   if(!changed)return
   let count=0
   for(const t of rows)if(t.visible){
    index.array.set(source.subarray(t.start,t.start+t.count),count)
    count+=t.count
   }
   g.setDrawRange(0,count)
   if(count){index.clearUpdateRanges();index.addUpdateRange(0,count);index.needsUpdate=true}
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
  sealSkins(lines,q=>{volume(vertices,indices,q,bottom,top);tiles.finish()})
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
 for(const a of lines)visit(a,0,k=>group(cells,k,a))
 for(const a of lines){
  const seen=new Set(),hits=[],splits=new Set()
  visit(a,.82,k=>{
   for(const b of cells.get(k)??[]){
    if(b===a||seen.has(b))continue
    seen.add(b)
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
