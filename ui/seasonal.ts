import type {Site} from './sections.ts'

type Pool={id:string;x:number;y:number;z:number;building_id:string;floor:number;floor_label:string;item_ids:string[]}
type Source={points:Pool[];items:Record<string,{name_zh:string;name_en:string}>}
export function seasonalPoints(source:Source,sites:Site[]){
 const ids=new Set<string>()
 return source.points.map(p=>{
  const site=sites.find(b=>b.key===p.building_id)
  const level=site?.levels.find(l=>l.ordinal===p.floor)
  if(!site||!level||level.label!==p.floor_label||ids.has(p.id)||![p.x,p.y,p.z].every(Number.isFinite)
    ||!p.item_ids.length||new Set(p.item_ids).size!==p.item_ids.length)throw Error('Invalid seasonal pool '+p.id)
  ids.add(p.id)
  const items=p.item_ids.map(itemId=>{
   const item=source.items[itemId]
   if(!item?.name_zh||!item.name_en)throw Error('Missing document '+itemId)
   return {itemId,name:item.name_zh,en:item.name_en}
  })
  // Older clients discover these pools through their existing loose loot layer.
  return {...p,bid:site.id,type:'seasonal',group:'loose',name:'候选刷点 / Possible spawn '+level.label,count:1,items}
 })
}
export type Seasonal=ReturnType<typeof seasonalPoints>[number]
export function seasonalTitle(p:Seasonal,en:boolean){
 const title=(en?'Season 2  Possible spawn':'第二赛季  候选刷点')+'  '+p.floor_label
 return [title,...p.items.map(i=>en?i.en.replace(/ \(Season 2\)$/,''):i.name.replace(/（第二赛季）$/,''))].join('\n')
}
