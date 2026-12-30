type Names={name_en:string;name_zh:string}
type Transit=Names & import('./zones').Region & {id:string;x:number;y:number;z:number;floor:number|null;target_map_id:string|null}
export type TransitPack={points:Transit[];variant_points:Transit[];by_map:Record<string,string[]>;maps:Record<string,Names>}
export function transitsFor(pack:TransitPack,key:string){
 const index=new Map([...pack.points,...pack.variant_points].map(p=>[p.id,p]))
 return (pack.by_map[key]??[]).map(id=>{
  const p=index.get(id)
  if(!p)throw Error('Missing transit '+id)
  return {...p,target:p.target_map_id?pack.maps[p.target_map_id]:undefined}
 })
}
export function transitTitle(p:Transit & {target?:Names},english:boolean){
 const key=english?'name_en':'name_zh',name=p[key]||p.name_en,target=p.target_map_id&&p.target?.[key]
 return target&&!name.includes(target)?name+' → '+target:name
}
