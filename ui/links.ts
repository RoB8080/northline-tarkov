import type {Level,Site} from './sections.ts'
import type {Feature,Vec} from './types.ts'
import {box,contains} from './model.ts'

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

// A surveyed floor may be partitioned between two owners. Require a patch
// of shared interior (including holes), not a single tangent or parallel wall.
function sharedDeck(a:Node,b:Node){
 if(!a.l.sheet||a.l.sheet!==b.l.sheet)return false
 const x=Math.max(a.bounds[0],b.bounds[0]),z=Math.max(a.bounds[1],b.bounds[1])
 const w=Math.min(a.bounds[2],b.bounds[2])-x,h=Math.min(a.bounds[3],b.bounds[3])-z
 if(w<1||h<1||w*h<9)return false
 const inside=(n:Node,p:Vec)=>(n.l.footprint as Vec[][][]).some(([rim,...holes])=>
  rim?.length&&Array.isArray(rim[0])&&contains(p,rim)&&!holes.some(r=>contains(p,r)))
 const spacing=Math.max(1,w/32,h/32)
 let hits=0
 for(let i=spacing/2;i<w;i+=spacing)for(let j=spacing/2;j<h;j+=spacing){
  const p=[x+i,z+j]
  if(inside(a,p)&&inside(b,p)&&++hits>=9)return true
 }
 return false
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
 function pair(a:Node,b:Node){
  join(a,b)
  a.l.paired!.set(b.site.id,b.l.ordinal)
  b.l.paired!.set(a.site.id,a.l.ordinal)
 }
 for(const n of nodes)n.l.paired=new Map()
 const find=(e:Endpoint)=>nodes.find(n=>n.site.key===e?.building_id&&n.l.ordinal===e?.ordinal)
 const floors=nodes.filter(n=>n.rings.length&&!n.l.subsurface&&!/roof|屋面|屋顶/i.test(n.l.label))
 for(const [i,a] of floors.entries())for(const b of floors.slice(i+1)){
  if(a.site===b.site)continue
  if(contact(a,b,profiles))join(a,b)
  if(Math.abs(a.l.floor_y-b.l.floor_y)>.05||!sharedDeck(a,b))continue
  pair(a,b)
  // A split-level lobby below a shared upper slab can have different
  // finished floor elevations. Only extend that cut across overlapping bays.
  const below=(n:Node)=>floors.find(f=>f.site===n.site&&f.l.ordinal===n.l.ordinal-1&&f.l.ordinal>0)
  const u=below(a),v=below(b)
  if(u&&v&&Math.abs(u.l.floor_y-v.l.floor_y)<.6&&
    Math.abs(u.l.ceiling_y-v.l.ceiling_y)<.4&&sharedDeck(u,v))pair(u,v)
 }
 // Measured links win when a coincident bay would infer a different level.
 for(const {from,to} of portals){
  const a=find(from),b=find(to)
  if(a&&b&&a.site!==b.site)pair(a,b)
 }
 // Direct links first. Only narrow connectors relay a cut at the same elevation.
 for(const root of nodes){
  const links=new Map<number,number>([[root.site.id,root.l.ordinal],...root.l.paired!])
  const queue=[root,...[...root.edges].filter(n=>n.bridge&&links.get(n.site.id)===n.l.ordinal&&Math.abs(n.l.floor_y-root.l.floor_y)<=step)]
  for(const n of queue)for(const next of n.edges){
   if(links.has(next.site.id)||n!==root&&Math.abs(next.l.floor_y-root.l.floor_y)>step)continue
   links.set(next.site.id,next.l.ordinal)
   if(next.bridge&&Math.abs(next.l.floor_y-root.l.floor_y)<=step)queue.push(next)
  }
  root.l.connector=root.bridge&&root.edges.size>=2
  root.l.links=links
 }
}
