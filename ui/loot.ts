import type {Actor,Position,Task,Status} from './types.ts'

export const groups={safe:'保险箱',jacket:'夹克',computer:'电脑',weapon:'武器与弹药',medical:'医疗',tools:'工具与工业',cache:'埋藏与藏匿',drawer:'文件柜',bags:'旅行包',other:'其他容器',loose:'散落物资'}
export type Group=keyof typeof groups
export type Counts=Record<Group,number>
export type Item={itemId:string;name:string}
export type LootPoint=Position&{bid:number;floor:number;group:Group;type:string;name:string;count:number;items:Item[]}
export type LootPack={key:string;points:LootPoint[];counts:Counts}
export type Filter={lookup?:{id:string;types:string[];name:[string,string]};enabled:Group[];query:string;highlight:boolean;pins:string[]}
export const off:Filter={enabled:[],query:'',highlight:false,pins:[]}
export const categories=Object.keys(groups) as Group[]
export type Needs=Map<string,boolean>
export type Match=LootPoint&{pinned:Item[];needed:boolean;fir:boolean}
export function needs(tasks:Task[],get:(id:string)=>Status,completed:string[]):Needs{
 const result:Needs=new Map()
 for(const t of tasks){
  if(get(t.id)!=='active')continue
  for(const g of t.goals){
   if(completed.includes(g.id))continue
   for(const id of g.itemIds||[])result.set(id,!!(result.get(id)||g.fir))
  }
 }
 return result
}
export type Listing=Item&{count:number}
export function looseCatalog(points:LootPoint[]){
 const catalog=new Map<string,Listing>()
 for(const p of points){
  if(p.group!=='loose')continue
  const seen=new Set<string>()
  for(const i of p.items){
   if(seen.has(i.itemId))continue
   seen.add(i.itemId)
   const entry=catalog.get(i.itemId)
   if(entry)entry.count++
   else catalog.set(i.itemId,{...i,count:1})
  }
 }
 return catalog
}
const normalize=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/\s+/g,'')
const includes=(item:Item,q:string)=>normalize(item.name).includes(q)||item.itemId.toLowerCase().includes(q)
export function suggestions(catalog:Map<string,Listing>,query:string,required:Needs,pins:string[]){
 const q=normalize(query)
 function rank(i:Item){
  if(q&&normalize(i.name)===q)return 0
  return required.get(i.itemId)?1:required.has(i.itemId)?2:3
 }
 return [...catalog.values()].filter(i=>!pins.includes(i.itemId)&&(!q||includes(i,q)))
  .sort((a,b)=>rank(a)-rank(b)||b.count-a.count||a.name.localeCompare(b.name,'zh'))
}
// Quest-only objects are independent of the ordinary loot and FIR overlays.
export function questItems(map:string,tasks:Task[],get:(id:string)=>Status,completed:string[]){
 const ids=new Set<string>()
 for(const task of tasks){
  if(get(task.id)!=='active')continue
  for(const goal of task.goals){
   if(goal.type!=='findQuestItem'||!goal.maps.includes(map)||completed.includes(goal.id))continue
   for(const id of goal.itemIds)ids.add(id)
  }
 }
 return ids
}
export function filterLoot(points:LootPoint[],filter:Filter,required:Needs,quest?:ReadonlySet<string>):Match[]{
 const q=normalize(filter.query),pins=new Set(filter.pins)
 const hits:Match[]=[]
 for(const p of points){
  const lookup=filter.lookup
  const pinned=lookup?(p.group==='loose'?p.items.filter(i=>i.itemId===lookup.id):lookup.types.includes(p.type)?[{itemId:lookup.id,name:p.name}]:[]):p.group==='loose'&&pins.size?p.items.filter(i=>pins.has(i.itemId)):[]
  const specific=!!quest?.size&&p.items.some(i=>quest.has(i.itemId))
  const need=filter.highlight||specific?p.items.filter(i=>required.has(i.itemId)):[]
  if(!pinned.length&&!specific){
   if(lookup)continue
   if(!need.length&&!filter.enabled.includes(p.group))continue
   if(p.group==='loose'&&q&&!p.items.some(i=>includes(i,q)))continue
  }
  hits.push({...p,pinned,needed:specific||need.length>0,fir:need.some(i=>required.get(i.itemId))})
 }
 return hits.sort((a,b)=>Number(b.fir)-Number(a.fir)||Number(b.needed)-Number(a.needed))
}

export function visible(p:LootPoint,mode:string,floor:number,player:Actor|null,radius:number){
 if(mode==='D'||p.floor<=floor)return true
 if(mode==='A')return false
 if(mode==='B')return !player||Math.hypot(p.x-player.x,p.z-player.z)>=radius
 return !player?.bid||p.bid!==player.bid
}

export interface Cluster{
 x:number;z:number;floor:number;group:Group;count:number;points:Match[]
 children:Cluster[];pinned:boolean;needed:boolean;fir:boolean
}

// The local pointer spans 2.57 units along its forward axis.
export function playerSymbol(range:number){
 const length=Math.min(14,Math.max(.75,range*.031))
 return {scale:length/2.57,radius:length*3,angle:70*Math.PI/180}
}
