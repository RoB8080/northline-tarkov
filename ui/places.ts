import catalog from './place-names.json' with {type:'json'}
type Pair={zh:string;en:string}
type Group={by_name:Record<string,Pair>;legacy_task_places:Record<string,Pair>}
export function places(key:string){
 const map=key==='night-factory'?'factory':key==='ground-zero-21'?'ground-zero':key
 return (catalog.maps as Record<string,Group>)[map]
}
export function exitName(key:string,name:string,en=false){
 return places(key)?.by_name[name]?.[en?'en':'zh']
}
const tasks=new Map(Object.values(catalog.maps).flatMap(m=>Object.entries(m.legacy_task_places) as [string,Pair][]))
export function taskPlace(g:{uid?:string;place:string},en:boolean){
 return (g.uid&&tasks.get(g.uid)?.[en?'en':'zh'])||g.place
}
