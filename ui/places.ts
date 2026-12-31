import catalog from './place-names.json' with {type:'json'}
type Pair={zh:string;en:string}
type Group={by_id:Record<string,Pair>;task_place_ids?:Record<string,number>;by_name:Record<string,Pair>;legacy_task_places:Record<string,Pair>}
export function places(key:string){
 const map=key==='night-factory'?'factory':key==='ground-zero-21'?'ground-zero':key
 return (catalog.maps as Record<string,Group>)[map]
}
export function exitName(key:string,name:string,en=false){
 return places(key)?.by_name[name]?.[en?'en':'zh']
}
const tasks=new Map(Object.values(catalog.maps).flatMap(m=>Object.entries(m.legacy_task_places) as [string,Pair][]))
// Symbolic task locations reference the same bilingual names as building labels.
const buildings=new Map<string,Pair>()
for(const map of Object.values<Group>(catalog.maps)){
 for(const [key,id] of Object.entries(map.task_place_ids??{}))buildings.set(key,map.by_id[id])
}
export function taskPlace(g:{uid?:string;place:string},en:boolean){
 const label=(g.uid?tasks.get(g.uid):undefined)??buildings.get(g.place)
 return label?.[en?'en':'zh']??g.place
}
