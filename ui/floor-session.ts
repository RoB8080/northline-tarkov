import type {Site} from './sections.ts'

// The session holds choices, never the per-frame overrides or automatic defaults.
// Separate maps can reuse numeric building IDs. Stable keys survive pack reloads.
export class FloorSession {
 indoors=true
 private scenes=new Map<string,Map<string,number>>()
 private revision=0
 private cache?:{scene:string;sites:Site[];revision:number;cuts:Map<number,number>}
 choose(scene:string,b:Site,floor:number){
  if(!b.levels.some(l=>l.ordinal===floor&&!l.connector))return
  let choices=this.scenes.get(scene)
  if(!choices)this.scenes.set(scene,choices=new Map())
  choices.set(b.key,floor)
  this.revision++
 }
 clear(scene:string){
  this.scenes.delete(scene)
  this.revision++
 }
 cuts(scene:string,sites:Site[],detail:boolean,override=0){
  if(!this.indoors||!detail&&!override)return new Map<number,number>()
  if(override)return new Map(sites.flatMap(b=>b.levels.some(l=>!l.openApron&&l.ordinal===override)?[[b.id,override] as const]:[]))
  const cached=this.cache
  if(cached?.scene===scene&&cached.sites===sites&&cached.revision===this.revision)return cached.cuts
  const cuts=new Map<number,number>(),choices=this.scenes.get(scene)
  for(const b of sites){
   const wanted=choices?.get(b.key)
   const valid=b.levels.filter(l=>!l.openApron&&!l.connector&&l.ordinal!==0)
   const level=valid.find(l=>l.ordinal===wanted)??valid.find(l=>l.ordinal===1)??
    valid.sort((a,b)=>Math.abs(a.ordinal)-Math.abs(b.ordinal)||b.ordinal-a.ordinal)[0]
   if(level)cuts.set(b.id,level.ordinal)
  }
  this.cache={scene,sites,revision:this.revision,cuts}
  return cuts
 }
}
export const floors=new FloorSession()
