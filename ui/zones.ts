import clip, {type MultiPolygon,type Pair,type Polygon} from 'polygon-clipping'
import type {Exit,ExitPOI} from './extracts.ts'
import type {Goal,Bundle,Task,TaskZone,World} from './types.ts'

export type Region={outline?:{x:number;z:number}[];bottom?:number;top?:number;map?:string|{normalizedName?:string}}
export type ZonePiece={polygon:Polygon;bottom:number;top:number;mask:number;focus:boolean;focusMask?:number;supportBottom?:number}
export type Target={exit?:ExitPOI;transit?:NonNullable<Bundle['transits']>[number];tasks?:Goal[]}
// The low byte records membership. The high byte follows the focused source
// through the very same Boolean operations, including partial intersections.
export const sides={pmc:1,scav:2,shared:4,unknown:8,transit:16,quest:32,mine:64,sniper:128}
export type Hazard=Region&{group:string}
type Source=Region&{mask:number;focus?:boolean;riskIndex?:number}
type Piece={shape:MultiPolygon;mask:number}

// Split in XZ only where the vertical spans coincide. Keep disconnected
// components and holes. No stacking of independently translucent polygons.
function partition(rows:Piece[]){
 let parts:Piece[]=[]
 for(const row of rows){
  const next:Piece[]=[]
  let rest=row.shape
  for(const p of parts){
   const both=clip.intersection(p.shape,row.shape)
   if(!both.length){next.push(p);continue}
   const only=clip.difference(p.shape,row.shape)
   if(only.length)next.push({shape:only,mask:p.mask})
   next.push({shape:both,mask:p.mask|row.mask})
   rest=clip.difference(rest,p.shape)
  }
  if(rest.length)next.push({shape:rest,mask:row.mask})
  parts=next
 }
 return parts
}

// The hazard boxes are immutable for the lifetime of one loaded scene.
// Reuse their height-slice unions when a hover only changes another layer.
const riskSlices=new WeakMap<Hazard[],Map<string,Piece[]>>()
function pieces(rows:Source[],risks?:Hazard[]){
 let cache=risks&&riskSlices.get(risks)
 if(risks?.length&&!cache){cache=new Map();riskSlices.set(risks,cache)}
 const inputs=rows.flatMap(({bottom,top,mask,outline,focus,riskIndex})=>{
  if(!outline||outline.length<3||!outline.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.z))||
     bottom==null||top==null||!Number.isFinite(bottom)||!Number.isFinite(top)||top<=bottom)return []
  const ring=outline.map(({x,z}):Pair=>[x,z])
  const xs=outline.map(p=>p.x),zs=outline.map(p=>p.z)
  return [{riskIndex,bottom,top,mask:focus?mask*257:mask,ring,
   x:Math.min(...xs),z:Math.min(...zs),X:Math.max(...xs),Z:Math.max(...zs)}]
 })
 // Only connected sets of overlapping prisms need a common height sweep.
 // Otherwise a remote trigger can re-split an entire map at every Y endpoint.
 const result:ZonePiece[]=[]
 const previous=new Map<string,ZonePiece>()
 inputs.reverse()
 while(inputs.length){
  const group=[inputs.pop()!]
  for(const a of group)for(let i=inputs.length-1;i>=0;i--){
   const b=inputs[i]
   if(a.x<=b.X&&a.X>=b.x&&a.z<=b.Z&&a.Z>=b.z&&a.top>b.bottom&&a.bottom<b.top)
    group.push(...inputs.splice(i,1))
  }
  const levels=[...new Set(group.flatMap(p=>[p.bottom,p.top]))].sort((a,b)=>a-b)
  for(let k=1;k<levels.length;k++){
   const bottom=levels[k-1],top=levels[k]
   const slab=group.filter(p=>p.bottom<top&&p.top>bottom)
   const key=cache&&slab.every(p=>p.mask===sides.mine||p.mask===sides.sniper)
    ?slab.map(p=>p.riskIndex).join(','):''
   let faces=key?cache?.get(key):undefined
   if(!faces){
    const masks=new Map<number,MultiPolygon>()
    for(const p of slab){
     const shape=masks.get(p.mask)??[]
     shape.push([p.ring])
     masks.set(p.mask,shape)
    }
    faces=partition([...masks].map(([mask,paths])=>({mask,shape:clip.union(paths)})).filter(p=>p.shape.length))
    if(key&&cache)cache.set(key,faces)
   }
   for(const {mask,shape} of faces)for(const polygon of shape){
    // The sweep creates artificial Y breaks. Never use one of these
    // breaks as evidence that a ground trigger starts on a higher bridge.
    const [x,z]=polygon[0][0]
    let supportBottom=bottom
    for(const src of slab)if((src.mask&mask&255)&&x>=src.x-1e-6&&x<=src.X+1e-6&&z>=src.z-1e-6&&z<=src.Z+1e-6)
     supportBottom=Math.min(supportBottom,src.bottom)
    const key=mask+'/'+supportBottom+JSON.stringify(polygon)
    const prev=previous.get(key)
    if(prev&&prev.top===bottom){prev.top=top;continue}
    const piece={polygon,supportBottom,mask:mask&255,bottom,top,focus:mask>255,focusMask:mask>>8}
    result.push(piece)
    previous.set(key,piece)
   }
  }
 }
 return result
}
function exitSources(entries:Exit[],on:string[],focus:boolean,only?:Exit):Source[]{
 return entries.filter(e=>(!only||e===only)&&on.includes(e.faction??'unknown'))
  .map(e=>({...e,mask:sides[e.faction??'unknown'],focus}))
}
export function exitPieces(entries:Exit[],on:string[],focus:boolean,only?:Exit){
 return pieces(exitSources(entries,on,focus,only))
}
// Static catalogs store geometry on objectives, not on their merged map pins.
// Index the current mode once per map. A trigger may serve several objectives.
export function indexQuestZones(tasks:Task[],world:World){
 const index=new Map<string,TaskZone[]>()
 for(const t of tasks)for(const g of t.goals){
  const local=g.zones?.filter(z=>z.map===world.id||z.map===world.key)
  if(local?.length)index.set(t.id+'/'+g.id,local)
 }
 return index
}
type QuestZones=ReturnType<typeof indexQuestZones>
function questSources(points:Goal[],marks:Goal[],map:string,index?:QuestZones){
 const ids=new Set(points.flatMap(p=>p.objectives.map(id=>p.task+'/'+id)))
 const rows:Source[]=[]
 // Trigger IDs repeat across separate footprints. Union geometry in pieces().
 for(const id of ids)for(const zone of index?.get(id)??[]){
  rows.push({...zone,mask:sides.quest})
 }
 for(const p of new Set([...points,...marks.filter(m=>m.objectives.some(id=>ids.has(m.task+'/'+id)))])){
  if(p.objectives.every(id=>index?.has(p.task+'/'+id)))continue
  // A point-only goal has no polygon. Never use its search radius.
  for(const z of [...(p.zones??[]),p]){
   const id='map' in z?(typeof z.map==='string'?z.map:z.map?.normalizedName):undefined
   if(!id||id===map)rows.push({...z,mask:sides.quest})
  }
 }
 return rows.map(r=>({...r,focus:true}))
}
export function questPieces(points:Goal[],marks:Goal[],map:string,index?:QuestZones){
 return pieces(questSources(points,marks,map,index))
}
export function planZones(bundle:Bundle,on:string[],target?:Target,only?:Exit,index?:QuestZones,hazards:Hazard[]=[]){
 const all=on.includes('exit-zones'),rows:Source[]=[]
 for(const [riskIndex,h] of hazards.entries()){
  // Older 2D warnings have no vertical envelope. The shader bounds these
  // to the measured walking surface plus standing height, never the sky.
  const bottom=Number.isFinite(h.bottom)?h.bottom!:-4096
  const top=Number.isFinite(h.top)?h.top!:4096
  const band={...h,bottom,top}
  if(h.group==='Minefield'&&!on.includes('hide-mine'))rows.push({...band,riskIndex,mask:sides.mine})
  if(h.group==='SniperFiringZone'&&!on.includes('hide-sniper'))rows.push({...band,riskIndex,mask:sides.sniper})
 }
 for(const p of bundle.pois){
  if(p.type!=='extract'||(!all&&p!==target?.exit))continue
  const selected=p===target?.exit
  rows.push(...exitSources(p.exits,on,selected,selected?only:undefined))
 }
 if(on.includes('transit'))for(const t of bundle.transits??[]){
  if(all||t===target?.transit)rows.push({...t,mask:sides.transit,focus:t===target?.transit})
 }
 if(target?.tasks?.length)rows.push(...questSources(target.tasks,bundle.marks,bundle.data.key,index))
 return pieces(rows,hazards)
}
