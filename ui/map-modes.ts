// One follow per raid leg, independent of clock ticks and catalog refreshes.
export function raidDestination(clock:{id:string;raidMapId:string}|null|undefined,entries:readonly {key:string}[],last?:string){
 if(!clock||!entries.some(e=>e.key===clock.raidMapId))return
 const stamp=JSON.stringify([clock.id,clock.raidMapId])
 if(stamp!==last)return {stamp,map:clock.raidMapId}
}

const variants:Record<string,string>={factory:'night-factory','ground-zero':'ground-zero-21'}
const roots=new Map(Object.entries(variants).map(([base,alt])=>[alt,base]))
export const primaryMap=(key:string)=>roots.get(key)??key
export function mapModes(key:string){
 const base=primaryMap(key)
 return variants[base]?[base,variants[base]]:[base]
}
export const primaryEntries=<T extends {key:string}>(entries:T[])=>entries.filter(e=>e.key===primaryMap(e.key))
export function modeLabel(key:string,en:boolean){
 switch(key){
  case 'night-factory':return en?'Night':'夜'
  case 'factory':return en?'Day':'日'
  case 'ground-zero':return en?'Standard':'常规'
  default:return '21+'
 }
}
