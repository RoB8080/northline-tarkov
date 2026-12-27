import * as T from 'three'
import {spatialIndex} from './model.mjs'

// Local +Y grows from the root. All pieces of one plant share a draw and material.
export function plantGeometry(kind){
 const pos=[],paint=[],indices=[]
 function ringMesh(n,phase,rows,colour,rough=0){
  let last
  const rgb=new T.Color(colour)
  for(const [height,radius,tint,drift=0] of rows){
   const ring=[]
   for(let i=0;i<(radius?n:1);i++){
    const theta=phase+i*2*Math.PI/n
    const r=radius*(1-rough*(1+Math.sin(4*theta+phase))*.5)
    ring.push(pos.length/3)
    pos.push(Math.cos(theta)*r+drift,height,Math.sin(theta)*r)
    paint.push(rgb.r*tint,rgb.g*tint,rgb.b*tint)
   }
   if(last)for(let i=0;i<n;i++){
    const j=(i+1)%n
    if(last.length>1)indices.push(last[i],ring[i%ring.length],last[j])
    if(ring.length>1)indices.push(last[j%last.length],ring[i],ring[j])
   }
   last=ring
  }
 }
 if(kind==='tree'){
  ringMesh(5,.3,[[0,.092,1],[.53,.054,.73]],'#61513c')
  ringMesh(7,0,[[.2,0,.49],[.265,1,.78],[.63,.28,1.08,.02],[.68,0,1.1]],'#40543c',.115)
  ringMesh(6,.37,[[.41,0,.55],[.462,.82,.82],[.797,.2,1.1,-.03],[.82,0,1]],'#465d43',.13)
  ringMesh(7,.13,[[.61,0,.61],[.656,.58,.86],[1,0,1.4,.034]],'#506646',.12)
 }else{
  ringMesh(9,.1,[[0,0,.55],[.19,1,.77],[.62,.81,.97,.04],[.87,.55,1.1,-.06],[1,0,1.21,-.13]],'#59683e',.18)
 }
 // Normalise the widest point to the actual canopy radius.
 let maxR=0
 for(let j=0;j<pos.length;j+=3)maxR=Math.max(maxR,Math.hypot(pos[j],pos[j+2]))
 for(let j=0;j<pos.length;j+=3){pos[j]/=maxR;pos[j+2]/=maxR}
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.Float32BufferAttribute(pos,3))
 g.setAttribute('paint',new T.Float32BufferAttribute(paint,3))
 g.setIndex(indices);g.computeVertexNormals()
 return g
}

export function vegetation(rows,material){
 if(!Array.isArray(rows))throw Error('植被数据格式无效')
 const groups=new Map([['tree',[]],['bush',[]]])
 for(const [i,row] of rows.entries()){
  if(!Array.isArray(row)||row.length!==6||!row.slice(0,5).every(Number.isFinite)||
    row[3]<=0||row[4]<=0||!groups.has(row[5]))throw Error('植被记录无效 #'+i)
  groups.get(row[5]).push(row)
 }
 let triangles=0
 const spatial=spatialIndex()
 const nodes=[],mat=new T.Matrix4()
 for(const [kind,plants] of groups){
  if(!plants.length)continue
  const g=plantGeometry(kind)
  const mesh=new T.InstancedMesh(g,material,plants.length)
  const variation=new Float32Array(plants.length)
  mesh.name=kind;mesh.visible=false;mesh.userData.vegetation=true
  plants.forEach(([x,y,z,r,h],i)=>{
   const seed=Math.sin(x*12.9898+z*78.233)*43758.5453
   const t=seed-Math.floor(seed)
   // Root scene already maps Unity X to -X.
   mat.makeRotationY(t*Math.PI*2).scale(new T.Vector3(r,h,r)).setPosition(x,y,z)
   mesh.setMatrixAt(i,mat)
   variation[i]=.82+.36*t
  })
  g.setAttribute('tone',new T.InstancedBufferAttribute(variation,1))
  mesh.computeBoundingSphere()
  spatial.add(mesh,plants.map(([x,y,z,r,h])=>({aabb_min:[x-r,y,z-r],aabb_max:[x+r,y+h,z+r]})))
  nodes.push(mesh)
  triangles+=plants.length*g.index.count/3
 }
 return {spatial,nodes,triangles,count:rows.length,trees:groups.get('tree').length,bushes:groups.get('bush').length,
  show(value){for(const mesh of nodes)mesh.visible=value}}
}

// The sidecar indexes the original instance array, never the prototype table.
export function separatePlants(meta,raw,mask){
 if(!Array.isArray(mask)||new Set(mask).size!==mask.length||
  mask.some(i=>!Number.isInteger(i)||i<0||i>=meta.instances.length))throw Error('植被去重索引无效')
 const skip=new Set(mask)
 const instances=meta.instances.filter((_,i)=>!skip.has(i))
 const removed=mask.reduce((sum,i)=>sum+meta.prototypes[meta.instances[i].prototype_id].index_count/3,0)
 return {...meta,instances,stats:{...meta.stats,after:meta.stats.after-removed,instances:instances.length}}
}