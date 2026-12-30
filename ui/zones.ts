import clip, {type MultiPolygon,type Pair,type Polygon} from 'polygon-clipping'
import type {Exit,ExitPOI} from './extracts.ts'
import type {Goal,Bundle,Task,TaskZone,World} from './types.ts'

export type Region={outline?:{x:number;z:number}[];bottom?:number;top?:number;map?:string|{normalizedName?:string}}
export type ZonePiece={polygon:Polygon;bottom:number;top:number;mask:number;focus:boolean}
export type Target={exit?:ExitPOI;transit?:NonNullable<Bundle['transits']>[number];tasks?:Goal[]}
const sides={pmc:1,scav:2,shared:4,unknown:8,transit:16,quest:32}
type Source=Region&{mask:number}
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

function pieces(rows:Source[],focus:boolean){
 const inputs=rows.flatMap(({bottom,top,mask,outline})=>{
  if(!outline||outline.length<3||!outline.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.z))||
     bottom==null||top==null||!Number.isFinite(bottom)||!Number.isFinite(top)||top<=bottom)return []
  const ring=outline.map(({x,z}):Pair=>[x,z])
  return [{bottom,top,mask,ring}]
 })
 const levels=[...new Set(inputs.flatMap(p=>[p.bottom,p.top]))].sort((a,b)=>a-b)
 const result:ZonePiece[]=[]
 for(let k=1;k<levels.length;k++){
  const bottom=levels[k-1],top=levels[k]
  const masks=new Map<number,MultiPolygon>()
  for(const p of inputs)if(p.bottom<top&&p.top>bottom){
   const shape=masks.get(p.mask)??[]
   shape.push([p.ring])
   masks.set(p.mask,shape)
  }
  const active=[...masks].map(([mask,paths])=>({mask,shape:clip.union(paths)})).filter(p=>p.shape.length)
  for(const {mask,shape} of partition(active))for(const polygon of shape){
   result.push({polygon,mask,bottom,top,focus})
  }
 }
 return result
}
export function exitPieces(entries:Exit[],on:string[],focus:boolean,only?:Exit){
 return pieces(entries.filter(e=>(!only||e===only)&&on.includes(e.faction??'unknown'))
  .map(e=>({...e,mask:sides[e.faction??'unknown']})),focus)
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
export function questPieces(points:Goal[],marks:Goal[],map:string,index?:QuestZones){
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
 return pieces(rows,true)
}
export function planZones(bundle:Bundle,on:string[],target?:Target,only?:Exit,index?:QuestZones){
 const all=on.includes('exit-zones'),result:ZonePiece[]=[]
 for(const p of bundle.pois){
  if(p.type!=='extract'||(!all&&p!==target?.exit))continue
  const selected=p===target?.exit
  result.push(...exitPieces(p.exits,on,selected,selected?only:undefined))
 }
 if(on.includes('transit'))for(const t of bundle.transits??[]){
  if(all||t===target?.transit)result.push(...pieces([{...t,mask:sides.transit}],t===target?.transit))
 }
 if(target?.tasks?.length)result.push(...questPieces(target.tasks,bundle.marks,bundle.data.key,index))
 return result
}
