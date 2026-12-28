import {Slicer,undergroundOnly,type Site} from './sections.ts'
import type {View} from './MapCanvas'

export function refreshKey(e:Pick<KeyboardEvent,'ctrlKey'|'shiftKey'|'altKey'|'metaKey'|'code'>){
 return e.ctrlKey&&e.shiftKey&&!e.altKey&&!e.metaKey&&e.code==='KeyR'
}

// Numeric IDs are local to a compilation. Match by stable building key.
export function restoreSlice(prev:Slicer,sites:Site[]){
 const next=new Slicer(sites)
 const byKey=new Map(sites.map(s=>[s.key,s]))
 const lookup=new Map(prev.sites.map(s=>[s.id,byKey.get(s.key)]))
 function remap<T>(from:Map<number,T>,to:Map<number,T>,ordinal:(v:T)=>number){
  for(const [id,value] of from){
   const site=lookup.get(id)
   if(site?.levels.some(l=>l.ordinal===ordinal(value)))to.set(site.id,value)
  }
 }
 remap(prev.cuts,next.cuts,v=>v)
 remap(prev.manual,next.manual,v=>v.level)
 remap(prev.auto,next.auto,v=>v)
 next.active=prev.active&&lookup.get(prev.active.id)
 if(next.active&&!undergroundOnly(next.active)&&!next.cuts.has(next.active.id))next.active=undefined
 if(next.active&&undergroundOnly(next.active)){
  next.closeCut=prev.closeCut&&next.cuts.has(next.active.id)
  next.surfaceHold=prev.surfaceHold
 }
 next.locked=!!next.active&&prev.locked
 next.preferred=lookup.get(prev.preferred)?.id??0
 next.player=prev.player
 return next
}
export function cameraFrame(v:View,pivotY?:number){
 const {x,z,range,yaw,pitch}=v
 return {x,z,range,yaw,pitch,pivotY}
}
