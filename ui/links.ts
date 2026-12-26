import type {Level,Site} from './sections.ts'
import type {Feature,Vec} from './types.ts'
import {box} from './model.ts'

type Endpoint={building_id:string;ordinal:number}
export type Portal={from:Endpoint;to:Endpoint}
type Node={site:Site;l:Level;bounds:Vec;rings:Vec[][];edges:Set<Node>;bridge:boolean}
const step=.25, gap=.065, width=.72

// Project wall sections onto a shared floor edge. A coincident solid
// facade must not connect two otherwise unrelated rooms.
function opening(a:Vec,b:Vec,c:Vec,d:Vec,walls:Vec[],y:number){
 const len=Math.hypot(b[0]-a[0],b[1]-a[1])
 if(len<width)return false
 const dx=(b[0]-a[0])/len,dz=(b[1]-a[1])/len
 const along=(x:number,z:number)=>(x-a[0])*dx+(z-a[1])*dz
 const off=(x:number,z:number)=>(z-a[1])*dx-(x-a[0])*dz
 if(Math.abs(off(c[0],c[1]))>gap||Math.abs(off(d[0],d[1]))>gap)return false
 const u=along(c[0],c[1]),v=along(d[0],d[1])
 let start=Math.max(0,Math.min(u,v))
 const end=Math.min(len,Math.max(u,v))
 if(end-start<width)return false
 const blocks:Vec[]=[]
 for(const [x,z,s,t,lo,hi] of walls){
  if(lo>y+1.8||hi<y+.22)continue
  const delta=off(s,t)-off(x,z)
  if(!delta&&Math.abs(off(x,z))>.22)continue
  const m=delta?(-.22-off(x,z))/delta:0,n=delta?(.22-off(x,z))/delta:1
  const f=Math.max(0,Math.min(m,n)),g=Math.min(1,Math.max(m,n))
  if(f>g)continue
  const p=along(x,z),q=along(s,t)-p
  blocks.push([p+Math.min(f*q,g*q),p+Math.max(f*q,g*q)])
 }
 for(const [lo,hi] of blocks.sort((a,b)=>a[0]-b[0])){
  if(lo> end||lo-start>=width)break
  start=Math.max(start,hi)
 }
 return end-start>=width
}

function contact(a:Node,b:Node,profiles:Map<number,Vec[]>){
 if(Math.abs(a.l.floor_y-b.l.floor_y)>step)return false
 // Nested annexes share an outline with their host. Require explicit topology there.
 const encloses=([x,z,u,v]:Vec,[i,j,k,h]:Vec)=>x<=i&&z<=j&&u>=k&&v>=h
 if(encloses(a.site.bounds,b.site.bounds)||encloses(b.site.bounds,a.site.bounds))return false
 const [x,z,u,v]=a.bounds,[i,j,k,h]=b.bounds
 const left=Math.max(x,i)-gap,right=Math.min(u,k)+gap,top=Math.max(z,j)-gap,bottom=Math.min(v,h)+gap
 if(left>right||top>bottom)return false
 const segments=(node:Node)=>node.rings.flatMap(r=>{
  const sign=Math.sign(r.reduce((s,p,i)=>{const q=r[(i+1)%r.length];return s+p[0]*q[1]-p[1]*q[0]},0))
  return r.flatMap((p,i)=>{
   const q=r[(i+1)%r.length]
   if(Math.max(p[0],q[0])<left||Math.min(p[0],q[0])>right||Math.max(p[1],q[1])<top||Math.min(p[1],q[1])>bottom)return []
   return [sign>0?[p,q]:[q,p]]
  })
 })
 const other=segments(b)
 const walls=[...profiles.get(a.site.id)??[],...profiles.get(b.site.id)??[]]
 return segments(a).some(([p,q])=>other.some(([r,s])=>
  (q[0]-p[0])*(s[0]-r[0])+(q[1]-p[1])*(s[1]-r[1])<0&&
  opening(p,q,r,s,walls,Math.max(a.l.floor_y,b.l.floor_y))))
}

export function connect(sites:Site[],features:Feature[],outlines:(x:unknown)=>Vec[][],portals:Portal[]=[]){
 const profiles=new Map<number,Vec[]>()
 for(const f of features)if(f.profile){
  if(!profiles.has(f.bid))profiles.set(f.bid,[])
  for(const p of f.profile)profiles.get(f.bid)!.push(p)
 }
 const nodes:Node[]=sites.flatMap(site=>site.levels.map(l=>{
  const rings=outlines(l.footprint),bounds=rings.length?box(rings.flat()):site.bounds
  const w=bounds[2]-bounds[0],h=bounds[3]-bounds[1]
  return {site,l,rings,bounds,edges:new Set<Node>(),bridge:Math.min(w,h)<6&&Math.max(w,h)>2.5*Math.min(w,h)}
 }))
 function join(a:Node,b:Node){a.edges.add(b);b.edges.add(a)}
 const find=(e:Endpoint)=>nodes.find(n=>n.site.key===e?.building_id&&n.l.ordinal===e?.ordinal)
 for(const {from,to} of portals){
  const a=find(from),b=find(to)
  if(a&&b&&a.site!==b.site)join(a,b)
 }
 const floors=nodes.filter(n=>n.rings.length&&!n.l.subsurface&&!/roof|屋面|屋顶/i.test(n.l.label))
 for(const [i,a] of floors.entries())for(const b of floors.slice(i+1)){
  if(a.site!==b.site&&contact(a,b,profiles))join(a,b)
 }
 // Direct links first. Only narrow connectors relay a cut at the same elevation.
 for(const root of nodes){
  const links=new Map<number,number>([[root.site.id,root.l.ordinal]])
  const queue=[root]
  for(const n of queue)for(const next of n.edges){
   if(links.has(next.site.id)||n!==root&&Math.abs(next.l.floor_y-root.l.floor_y)>step)continue
   links.set(next.site.id,next.l.ordinal)
   if(next.bridge&&Math.abs(next.l.floor_y-root.l.floor_y)<=step)queue.push(next)
  }
  root.l.connector=root.bridge&&root.edges.size>=2
  root.l.links=links
 }
}
