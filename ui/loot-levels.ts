import {visible,type Match,type Cluster} from './loot.ts'
import type {Actor} from './types.ts'

const radii=Array.from({length:19},(_,i)=>.5*2**(i/2))
const ratio=2**.25,hysteresis=1.045

function leaf(p:Match):Cluster{
 return {x:p.x,z:p.z,floor:p.floor,group:p.group,count:p.count,points:[p],children:[],pinned:!!p.pinned?.length,needed:p.needed,fir:p.fir}
}

// Bottom up in XZ. The bucket key only speeds up neighbour discovery.
// A parent always consumes a complete subtree from the finer level.
function parents(nodes:Cluster[],radius:number){
 const strata=new Map<string,Map<number,Cluster[]>>()
 const next:Cluster[]=[]
 for(const node of nodes){
  const layer=node.group+'/'+node.points[0].bid+'/'+node.floor+(node.pinned?'/pin':'')
  let bins=strata.get(layer)
  if(!bins){bins=new Map();strata.set(layer,bins)}
  const ix=Math.floor(node.x/radius),iz=Math.floor(node.z/radius)
  let target:Cluster|undefined,best=radius*radius
  for(let i=ix-1;i<=ix+1;i++)for(let j=iz-1;j<=iz+1;j++){
   const bucket=bins.get(i*65536+j)
   if(!bucket)continue
   for(const seed of bucket){
    const d=(seed.x-node.x)**2+(seed.z-node.z)**2
    if(d<=best){best=d;target=seed}
   }
  }
  if(!target){
   target={...node,points:[],children:[],count:0}
   const key=ix*65536+iz
   if(!bins.has(key))bins.set(key,[])
   bins.get(key)!.push(target);next.push(target)
  }
  target.children.push(node)
  target.points.push(...node.points)
  target.count+=node.count
  target.needed||=node.needed;target.fir||=node.fir
 }
 for(const p of next){
  // Keep the seed fixed during binning; place the final badge at the centroid.
  if(p.children.length===1)continue
  p.x=p.children.reduce((v,c)=>v+c.x*c.count,0)/p.count
  p.z=p.children.reduce((v,c)=>v+c.z*c.count,0)/p.count
 }
 return next
}
export function pyramid(points:Match[]){
 let level=points.map(leaf)
 // Rank badges once per tier, independently of their projected coverage.
 // Do not reorder the children used as seeds for the next tier.
 return radii.map(radius=>{
  level=parents(level,radius)
  return level.slice().sort((a,b)=>Number(b.pinned)-Number(a.pinned)||Number(b.fir)-Number(a.fir)||Number(b.needed)-Number(a.needed)||b.count-a.count)
 })
}
export function levelFor(range:number,height:number,previous=-1){
 const meters=32*range/Math.max(1,height)
 let i=Math.max(0,previous)
 const margin=previous<0?1:hysteresis
 while(i<radii.length-1&&meters>radii[i]*ratio*margin)i++
 while(i>0&&meters<radii[i]/ratio/margin)i--
 return i
}

export class LootLevels{
 private source?:Match[]
 private mask?:Match[]
 private strata:Cluster[][]=[]
 private level=-1
 private cut=''
 private revision=0
 // No camera position, yaw, pitch, projection or viewport bounds participate.
 // A new floor mask is relevant only if it actually changes visible membership.
 select(points:Match[],range:number,height:number,mode:string,floor:number,player:Actor|null,radius:number){
  const cut=mode+'/'+floor+'/'+(mode==='B'?player?.x+'/'+player?.z+'/'+radius:mode==='C'?player?.bid:'')
  let rebuilt=false
  if(points!==this.source||cut!==this.cut){
   const mask=points.filter(p=>visible(p,mode,floor,player,radius))
   if(!this.mask||this.mask.length!==mask.length||mask.some((p,i)=>this.mask![i]!==p)){
    this.strata=pyramid(mask)
    this.mask=mask
    this.revision++;rebuilt=true
   }
   this.source=points;this.cut=cut
  }
  const level=levelFor(range,height,this.level)
  const changed=!rebuilt&&level!==this.level
  this.level=level
  return {clusters:this.strata[level],level,changed,rebuilt,revision:this.revision}
 }
}
