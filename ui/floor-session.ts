import type {Site} from './sections.ts'

function available(b:Site){
 return b.levels.filter(l=>!l.openApron&&!l.connector&&l.ordinal!==0)
}
function defaultLevel(levels:Site['levels']){
 return levels.find(l=>l.ordinal===1)??
  levels.slice().sort((a,b)=>Math.abs(a.ordinal)-Math.abs(b.ordinal)||b.ordinal-a.ordinal)[0]
}

// The session holds choices, never the per-frame overrides or automatic defaults.
// Separate maps can reuse numeric building IDs. Stable keys survive pack reloads.
export class FloorSession {
 indoors=true
 private scenes=new Map<string,Map<string,number>>()
 private revision=0
 private cache?:{scene:string;sites:Site[];revision:number;cuts:Map<number,number>}
 choose(scene:string,b:Site,floor:number){
  const levels=available(b)
  if(!levels.some(l=>l.ordinal===floor))return
  let choices=this.scenes.get(scene)
  if(floor===defaultLevel(levels)?.ordinal){
   if(choices?.delete(b.key))this.revision++
   return
  }
  if(!choices)this.scenes.set(scene,choices=new Map())
  choices.set(b.key,floor)
  this.revision++
 }
 hasChoices(scene:string){return !!this.scenes.get(scene)?.size}
 clear(scene:string){
  this.scenes.delete(scene)
  this.revision++
 }
 cuts(scene:string,sites:Site[],detail:boolean){
  if(!this.indoors||!detail)return new Map<number,number>()
  const cached=this.cache
  if(cached?.scene===scene&&cached.sites===sites&&cached.revision===this.revision)return cached.cuts
  const cuts=new Map<number,number>(),choices=this.scenes.get(scene)
  for(const b of sites){
   const wanted=choices?.get(b.key)
   const valid=available(b)
   const level=valid.find(l=>l.ordinal===wanted)??defaultLevel(valid)
   if(level)cuts.set(b.id,level.ordinal)
  }
  this.cache={scene,sites,revision:this.revision,cuts}
  return cuts
 }
}
export const floors=new FloorSession()
