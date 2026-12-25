import type {Cluster,Match} from './loot.ts'

export type Chip={sx:number;sy:number;w:number;h:number;group:Cluster;alpha?:number}
type Tween={start:number;dx:number;dy:number;opacity:number}
type Node={chip:Chip;slide?:Tween;pulse?:number}
type Ghost={chip:Chip;to:Match;slide:Tween}
export type Pose={chip:Chip;x:number;y:number;opacity:number;scale:number;ghost:boolean}
const duration=200
// Remaining weight for easeOutCubic. Offsets follow the projected destination,
// so a camera pan during the transition cannot drag a badge away from the map.
function weight(now:number,start:number){
 return Math.max(0,1-Math.max(0,now-start)/duration)**3
}
function pose(node:Node,t:number):Pose{
 const {chip,slide,pulse}=node
 const k=slide?weight(t,slide.start):0
 return {chip,x:chip.sx+(slide?.dx??0)*k,y:chip.sy+(slide?.dy??0)*k,
  opacity:1-(1-(slide?.opacity??1))*k,scale:1+(pulse===undefined?0:.08*weight(t,pulse)),ghost:false}
}
function offset(source:Pose,target:Chip,start:number,opacity:number):Tween{
 return {start,dx:source.x-target.sx,dy:source.y-target.sy,opacity}
}
function ghostPose(g:Ghost,target:Chip,now:number):Pose{
 const k=weight(now,g.slide.start)
 return {chip:g.chip,x:target.sx+g.slide.dx*k,y:target.sy+g.slide.dy*k,
  opacity:g.slide.opacity*(1-Math.min(1,(now-g.slide.start)/duration)**2),scale:.86+.14*k,ghost:true}
}

// The first item is the cluster seed. Match object identity is stable during
// camera movement and distinguishes candidates sharing the same coordinate.
export class LootMotion{
 private nodes=new Map<Match,Node>()
 private owners=new Map<Match,Match>()
 private ghosts=new Map<Match,Ghost>()
 clear(){
  this.nodes.clear();this.owners.clear();this.ghosts.clear()
 }
 layout(chips:Chip[],now:number,reduce=false,levelChanged=true){
  if(reduce||!chips.length)this.clear()
  // Panning and turning can bring seeds into or out of view. They must never
  // start a transition, even when the set of projected chips changes.
  const next=new Map<Match,Node>(),owners=new Map<Match,Match>()
  for(const chip of chips){
   const key=chip.group.points[0]
   for(const item of chip.group.points)owners.set(item,key)
   const previous=this.nodes.get(key)
   next.set(key,previous?{...previous,chip}:{chip})
  }
  if(!levelChanged){
   this.nodes=next;this.owners=owners
   return
  }
  for(const [key,node] of next){
   const origin=this.owners.get(key)
   const parent=origin&&this.nodes.get(origin)
   if(!parent||parent.chip.group.points.length<=node.chip.group.points.length)continue
   const ghost=this.ghosts.get(key)
   const dest=ghost&&this.nodes.get(ghost.to)
   const from=ghost&&dest?ghostPose(ghost,dest.chip,now):pose(parent,now)
   node.slide=offset(from,node.chip,now,ghost&&dest?from.opacity:.22)
   this.ghosts.delete(key)
  }
  for(const [key,old] of this.nodes){
   const to=owners.get(key)
   if(!to)continue
   const target=next.get(to)!
   if(target.chip.group.points.length<=old.chip.group.points.length)continue
   target.pulse=now
   const from=pose(old,now)
   if(key===to&&Math.hypot(from.x-target.chip.sx,from.y-target.chip.sy)<1)continue
   this.ghosts.set(key,{chip:old.chip,to,slide:offset(from,target.chip,now,from.opacity)})
  }
  this.nodes=next;this.owners=owners
 }
 sample(now:number){
  const poses:Pose[]=[]
  let splits=0,merges=0,pulses=0
  for(const [key,g] of this.ghosts){
   const target=this.nodes.get(g.to)
   if(!target||now-g.slide.start>=duration){this.ghosts.delete(key);continue}
   poses.push(ghostPose(g,target.chip,now));merges++
  }
  for(const node of this.nodes.values()){
   if(node.slide&&now-node.slide.start>=duration)node.slide=undefined
   if(node.pulse!==undefined&&now-node.pulse>=duration)node.pulse=undefined
   if(node.slide)splits++
   if(node.pulse!==undefined)pulses++
   poses.push(pose(node,now))
  }
  return {poses,splits,merges,pulses,moving:!!(splits||merges||pulses)}
 }
}
