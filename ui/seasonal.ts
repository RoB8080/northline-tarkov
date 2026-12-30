import history from '../overrides/seasonal-s1.json' with {type:'json'}
import type {Game} from './profile.ts'
import type {LootPoint} from './loot.ts'
import type {Site} from './sections.ts'

type Pool={id:string;x:number;y:number;z:number;building_id:string;floor:number;floor_label:string;item_ids:string[]}
type Source={season:number;points:Pool[];items:Record<string,{name_zh:string;name_en:string}>}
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
  return {...p,season:source.season,bid:site.id,type:'seasonal',group:'loose',name:'候选刷点 / Possible spawn '+level.label,count:1,items}
 })
}
type HistoricalRow=Omit<Pool,'id'|'floor_label'|'building_id'>&{
 index:number;bid:number;mixed?:boolean;id?:string;building_id?:string|null;floor_label?:string
}
const rows:Record<string,HistoricalRow[]>=history.maps
const catalog:Source['items']=history.items
const templates=new Set(Object.keys(catalog))

// The two Sandbox variants already reference their matching static points.
export function historicalPoints(key:string){
 return (rows[key]??[]).map(p=>({
  ...p,id:p.id??key+':s1:'+p.index,season:history.season,referenceOnly:!p.id,
  floor_label:p.floor_label??(p.floor<0?'B'+(-p.floor):p.floor+'F'),
  items:p.item_ids.map(itemId=>({itemId,name:catalog[itemId].name_zh,en:catalog[itemId].name_en}))
 }))
}
export type Seasonal=ReturnType<typeof seasonalPoints>[number]|ReturnType<typeof historicalPoints>[number]
export function ordinaryCount(total:number,docs:Seasonal[]=[]){
 return total-docs.filter(p=>!('mixed' in p&&p.mixed)).length
}
export function ordinaryLoot(points:LootPoint[]){
 const result:LootPoint[]=[]
 for(const p of points){
  if(p.type==='seasonal')continue
  if(p.group!=='loose'||!p.items.some(i=>templates.has(i.itemId))){result.push(p);continue}
  const items=p.items.filter(i=>!templates.has(i.itemId))
  if(items.length)result.push({...p,items})
 }
 return result
}
export const docKey=(id:string)=>'doc:'+id
// The filter panel and map must agree on which pools are available.
export function documentLayers(points:Seasonal[]|undefined,game:Game){
 const reference=game!=='pvp-season'
 const s2=(points??[]).filter(p=>p.season===2&&p.items.length&&!('referenceOnly' in p&&p.referenceOnly))
 const history=reference?[]:(points??[]).filter(p=>p.season===1&&p.items.length)
 return {s2,history,visible:[...s2,...history],reference}
}
export function setDocumentSelection(pois:string[],ids:string[],on:boolean){
 const keys=new Set(ids.map(docKey))
 return on?[...new Set([...pois,...keys])]:pois.filter(key=>!keys.has(key))
}
function documentName(zh:string){
 const name=zh.replace(/（第[一二]赛季）$/,'')
 return name==='蓝图与技术文档'?'蓝图':name==='PMC 个人档案'?'PMC 档案':name
}
export function documentKinds(points:Seasonal[]){
 const kinds=new Map<string,{id:string;zh:string;en:string;count:number}>()
 for(const point of points)for(const item of point.items){
  const found=kinds.get(item.itemId)
  if(found)found.count++
  else kinds.set(item.itemId,{id:item.itemId,zh:documentName(item.name),en:item.en.replace(/ \(Season \d+\)$/,''),count:1})
 }
 return Array.from(kinds.values()).sort((a,b)=>b.count-a.count||a.id.localeCompare(b.id))
}
const seasonLabel=(season:number)=>'S'+season
export function documentGroups(points:Seasonal[]){
 const groups=new Map<number,Seasonal[]>()
 for(const point of points){
  const season=point.season??2
  if(!groups.has(season))groups.set(season,[])
  groups.get(season)!.push(point)
 }
 return [...groups].sort(([a],[b])=>a-b).map(([season,rows])=>({label:seasonLabel(season),kinds:documentKinds(rows)}))
}
export function selectedPools(points:Seasonal[],keys:string[]){
 const selected=new Set(keys)
 return points.flatMap(point=>{
  const matches=point.items.filter(i=>selected.has(docKey(i.itemId)))
  if(!matches.length)return []
  const others=point.items.filter(i=>!selected.has(docKey(i.itemId)))
  return [{...point,items:[...matches,...others],icon:matches[0].itemId,matched:matches.length}]
 })
}
export function seasonalTitle(p:Seasonal,en:boolean,reference=false){
 const season=p.season??2
 const historical='referenceOnly' in p&&p.referenceOnly
 const heading=seasonLabel(season)
 const status=reference&&season===2?(en?'Season ref':'赛季参考'):historical?(en?'Historical location':'历史记录'):(en?'Possible spawn':'候选刷点')
 return [heading+'  '+status+'  '+p.floor_label,...p.items.map(i=>en?i.en.replace(/ \(Season \d+\)$/,''):documentName(i.name))].join('\n')
}
