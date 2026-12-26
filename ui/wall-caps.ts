import {ShapeUtils,Vector2} from 'three'
import type {Feature,Vec} from './types.ts'

type Edge={run:number[];owner:Feature}
type Vertex={p:Vec;edge:Edge;next:number}
type Tip={p:Vec;run:number[]}
type Patch={tips:Tip[];side:boolean}

// Profiles partition a path by owner. A shared path must only be tessellated once.
export function wallCaps(features:Feature[]){
 const shared=new Map<string,Feature[]>()
 const key=(f:Feature)=>f.group+JSON.stringify(f.rings)
 for(const f of features)if(f.profile&&f.profileSamples===null){
  const id=key(f),list=shared.get(id)??[]
  list.push(f);shared.set(id,list)
 }
 const pending=new Map<Feature,Map<number[],Patch[]>>()
 return (item:Feature)=>{
  if(!pending.has(item)){
   const group=item.profileSamples===null?shared.get(key(item))!:[item]
   for(const f of group)pending.set(f,new Map())
   const append=(edge:Edge,tips:Tip[],side=false)=>{
    const map=pending.get(edge.owner)!
    let list=map.get(edge.run)
    if(!list)map.set(edge.run,list=[])
    list.push({tips,side})
   }
   if(group.length===1)build(group,append)
   else sharedCaps(group,append)
  }
  const caps=pending.get(item)!
  pending.delete(item)
  return caps
 }
}

type Emit=(edge:Edge,tips:Tip[],side?:boolean)=>void

// Shared sheets can span unrelated storey heights. Only borrow elevations
// from this owner and close discontinuities along internal partition edges.
function sharedCaps(group:Feature[],append:Emit){
 const seams=new Map<string,{edge:Edge;a:Tip;b:Tip}>()
 const owner=new Map(group.flatMap(f=>f.profile!.map(run=>[run,f] as const)))
 function local(t:Tip,f:Feature){
  if(owner.get(t.run)===f)return t
  const [x,z]=t.p
  let best=Infinity,run=f.profile![0]
  for(const r of f.profile!){
   const [a,b,u,v]=r,dx=u-a,dz=v-b
   const s=Math.min(1,Math.max(0,((x-a)*dx+(z-b)*dz)/(dx*dx+dz*dz)))
   const d=(x-a-s*dx)**2+(z-b-s*dz)**2
   if(d<best){best=d;run=r}
  }
  return {p:t.p,run}
 }
 build(group,(edge,raw,side)=>{
  if(side)return
  const tips=raw.map(t=>local(t,edge.owner))
  append(edge,tips)
  for(let i=0;i<3;i++){
   let a=tips[i],b=tips[(i+1)%3]
   if(a.p[0]>b.p[0]||a.p[0]===b.p[0]&&a.p[1]>b.p[1])[a,b]=[b,a]
   const id=a.p.join(',')+'/'+b.p.join(',')
   const other=seams.get(id)
   if(!other){seams.set(id,{edge,a,b});continue}
   seams.delete(id)
   for(const [p,q,r] of [[a,other.a,b],[other.b,b,other.a]]){
    if(p.run[5]===q.run[5]&&p.run[4]===q.run[4])continue
    const upper=p.run[5]>q.run[5]?p:q,lower=upper===p?q:p
    const f=owner.get(upper.run)!
    // A detached upper level must not grow a curtain down to a lower building.
    if(lower.run[5]<upper.run[4])continue
    // Keep the uncut contact height, but never trim a seam with another building's base.
    const contact=owner.get(lower.run)===f?lower:{p:lower.p,run:[...lower.run.slice(0,4),upper.run[4],lower.run[5]]}
    append({owner:f,run:upper.run},[upper,contact,local(r,f)],true)
   }
  }
 })
}

function build(group:Feature[],emit:Emit){
 const edges=group.flatMap(owner=>owner.profile!.map(run=>({owner,run})))
 const byStart=new Map<string,Edge[]>()
 for(const edge of edges){
  const id=edge.run[0]+','+edge.run[1]
  const list=byStart.get(id)??[]
  list.push(edge);byStart.set(id,list)
 }
 // Keep all height breakpoints, including samples inside long straight edges.
 const vertices:Vertex[]=[],cornersOnly:number[]=[]
 const subEdges=new Map<number,number>()
 const sampledLoops:Vector2[][]=[]
 let expected=0
 const loops=group[0].rings.map(ring=>{
  const loop:Vector2[]=[],first=vertices.length
  for(let j=1;j<ring.length;j++){
   const [u,v]=ring[j]
   let [x,z]=ring[j-1]
   if(x===u&&z===v)continue
   const from=vertices.length
   cornersOnly.push(from)
   loop.push(new Vector2(x,z))
   while(x!==u||z!==v){
    const list=byStart.get(x+','+z)
    if(!list?.length)throw Error('Incomplete wall profile '+group[0].group)
    const index=list.length===1?0:list.findIndex(({run:r})=>
      Math.abs((r[2]-x)*(v-z)-(r[3]-z)*(u-x))<1e-6*Math.hypot(u-x,v-z)&&
      (r[2]-x)*(u-x)+(r[3]-z)*(v-z)>0)
    if(index<0)throw Error('Ambiguous wall profile')
    const edge=list.splice(index,1)[0]
    vertices.push({p:[x||0,z||0],edge,next:vertices.length+1})
    x=edge.run[2];z=edge.run[3]
   }
   if(vertices.length>from+1)subEdges.set(from,j===ring.length-1?first:vertices.length)
  }
  vertices[vertices.length-1].next=first
  const sampled=vertices.slice(first).map(t=>new Vector2(...t.p))
  sampledLoops.push(sampled)
  expected+=(first===0?1:-1)*Math.abs(ShapeUtils.area(sampled))
  return loop
 })
 if(vertices.length!==edges.length)throw Error('Unclaimed wall edge')
 // Triangulate the original footprint first, then split boundary triangles
 // at survey samples. Feeding rounded collinear samples to earcut can produce
 // a sliver that collapses on conversion to GPU float32 coordinates.
 const faces=ShapeUtils.triangulateShape(loops[0],loops.slice(1)).map(t=>t.map(i=>cornersOnly[i]))
 for(let j=0;j<faces.length&&subEdges.size;j++){
  const tri=faces[j]
  for(let i=0;i<3;i++){
   const a=tri[i],b=tri[(i+1)%3],c=tri[(i+2)%3]
   const forward=subEdges.get(a)===b
   if(!forward&&subEdges.get(b)!==a)continue
   const start=forward?a:b,end=forward?b:a
   subEdges.delete(start)
   let u=start
   while(u!==end){
    const v=vertices[u].next
    faces.push(forward?[u,v,c]:[v,u,c])
    u=v
   }
   faces[j]=[]
   break
  }
 }
 // Earcut may bridge a hole through a collinear outline vertex. Re-run
 // with the sampled rings if that consumed an edge before subdivision.
 const signedArea=(ids:number[])=>{
  if(!ids.length)return 0
  const [a,b,c]=ids.map(i=>vertices[i].p)
  return ((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]))/2
 }
 if(subEdges.size||Math.abs(faces.reduce((s,t)=>s+Math.abs(signedArea(t)),0)-expected)>1e-6)faces.splice(0,faces.length,...ShapeUtils.triangulateShape(sampledLoops[0],sampledLoops.slice(1)))
 const same=(a:Edge,b:Edge)=>a.owner===b.owner&&a.run[4]===b.run[4]&&a.run[5]===b.run[5]
 const tip=(p:Vec,e:Edge):Tip=>({p,run:e.run})
 let area=0
 for(const ids of faces){
  if(!ids.length)continue
  const corners=ids.map(i=>vertices[i])
  const [a,b,c]=corners.map(t=>t.p)
  const cross=2*signedArea(ids)
  if(!cross)continue
  area+=Math.abs(cross)/2
  const first=corners[0].edge
  if(corners.every(t=>same(first,t.edge))){
   emit(first,corners.map(t=>tip(t.p,first)));continue
  }
  // Boundary edges follow the exact sampled elevation at both ends. Interior
  // diagonals share endpoint elevations across triangles, even after slicing.
  const sides=corners.map((p,i)=>{
   const j=(i+1)%3,q=corners[j]
   const edge=p.next===ids[j]?p.edge:q.next===ids[i]?q.edge:undefined
   return {left:edge??p.edge,right:edge??q.edge}
  })
  if(sides.every((s,i)=>same(s.left,sides[(i+2)%3].right)&&s.left.owner===first.owner)){
   emit(first,corners.map((t,i)=>tip(t.p,sides[i].left)));continue
  }
  const center:Vec=[(a[0]+b[0]+c[0])/3,(a[1]+b[1]+c[1])/3]
  const middle=tip(center,first)
  for(let i=0;i<3;i++){
   const {left,right}=sides[i],prev=sides[(i+2)%3].right
   const p=corners[i].p,q=corners[(i+1)%3].p
   emit(left,[tip(p,left),tip(q,right),middle])
   // Close the vertical step from the end of one run to the next.
   if(prev.run[5]!==left.run[5]||Math.min(prev.run[5],prev.run[4]+1.12)!==Math.min(left.run[5],left.run[4]+1.12))emit(left,[tip(p,prev),tip(p,left),middle],true)
  }
 }
 if(Math.abs(area-expected)>1e-6)throw Error('Wall cap area mismatch '+group[0].group+' '+area+'/'+expected)
}
