import * as T from 'three'
import {inOpening} from './aperture.mjs'

// Survey states describe the original scene, never a live door or an unlock guarantee.
export const finishes={
 normal:['普通门','Normal door','#3A8FB7'],
 keyed:['钥匙锁门','Key required','#ffbf52'],
 locked_no_key:['无钥匙锁态','Locked, no key ID','#e47b38'],
 static_blocked:['静态封挡','Static barrier','#aa4846']
}

export function doorFrames(rows=[],overlay){
 const index=new Map(),visible=[]
 let count=0
 for(const d of rows){
  if(!Object.hasOwn(finishes,d.kind)||!d.canonical_id||!d.ordinal)continue
  const k=d.canonical_id+'/'+d.ordinal
  if(!index.has(k))index.set(k,[])
  index.get(k).push(d)
  count++
 }
 // Three bars per leaf, no door slab blocking sight or affecting building picking.
 const mesh=new T.InstancedMesh(new T.BoxGeometry(),new T.MeshBasicMaterial({toneMapped:false}),Math.max(1,count*3))
 mesh.name='Door frames'
 mesh.visible=false
 mesh.frustumCulled=false
 mesh.raycast=()=>{}
 overlay.add(mesh)
 const mat=new T.Matrix4(),scale=new T.Vector3(),color=new T.Color()
 let last
 function sync(on,signature,levels,openings=[]){
  if(!on){mesh.visible=false;return}
  if(signature!==last){
   last=signature
   visible.length=0
   mesh.count=0
   for(const {b,ord,l} of levels){
    for(const d of index.get(b.id+'/'+(l.ord??ord))??[]){
     const [x,y,z]=d.center,[w,t,h]=d.size
     const angle=d.axis_deg*Math.PI/180
     const base=y-h/2,top=Math.min(base+h,(l.support?.at(x,z,base)?.floor_cut_y??l.cut)-.025)
     if(top<=base+.1||openings.some(a=>base>(a.l.support?.at(x,z,base)?.floor_cut_y??a.l.cut)&&inOpening(a,x,z)))continue
     const edge=Math.min(w*.12,d.kind==='normal'?.062:.094)
     const depth=t+(d.kind==='normal'?.13:.23)
     color.set(finishes[d.kind][2])
     const bar=(delta,cy,width,height)=>{
      mat.makeRotationY(angle).scale(scale.set(width,height,depth))
      mat.setPosition(-x-delta*Math.cos(angle),cy,z+delta*Math.sin(angle))
      mesh.setMatrixAt(mesh.count,mat)
      mesh.setColorAt(mesh.count++,color)
     }
     const dy=top-base-edge
     bar(0,top-edge/2,w,edge)
     for(const sign of [-1,1])bar(sign*(w-edge)/2,base+dy/2,edge,dy)
     visible.push({door:d,top})
    }
   }
   mesh.instanceMatrix.needsUpdate=true
   if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true
  }
  mesh.visible=mesh.count>0
 }
 return {sync,mesh,get active(){return mesh.visible?visible:[]}}
}
