import {recipeGate,type Balance,type Catalog,type Levels,type Recipe} from './item-index.ts'
import {refreshMs,traderRefreshMs,type Prices} from './live-prices.ts'
import type {Status} from './types.ts'

export type Sort='need'|'hour'|'batch'
export type Need={tasks:string[];stations:string[];count:number;fir:number}
export type Upgrade={id:string;level:number;max:number;rows:Catalog['rows'];missing:number}
export function upgrades(data:Pick<Catalog,'stations'|'rows'>,levels:Levels,checked:ReadonlySet<string>){
 const materials=new Map<string,Need>()
 const stations:Upgrade[]=Object.entries(data.stations).map(([id,s])=>{
  const level=levels[id]??0,max=s.levels.at(-1)!
  const rows=data.rows.filter(r=>r[1]===id&&r[2]===level+1)
  let missing=0
  for(const [key,, ,item,count,fir] of rows){
   if(checked.has(key))continue
   missing++
   const entry=materials.get(item)??{tasks:[],stations:[] as string[],count:0,fir:0}
   entry.count+=count
   if(fir)entry.fir+=count
   entry.stations.push(id)
   materials.set(item,entry)
  }
  return {id,level,max,rows,missing}
 })
 const rank=(s:Upgrade)=>s.level===s.max?3:s.missing===0?0:s.missing<=2?1:2
 stations.sort((a,b)=>rank(a)-rank(b)||a.missing-b.missing||b.level-a.level)
 return {materials,stations}
}

export function currentNeeds(totals:Map<string,Balance>,materials:Map<string,Need>,get:(id:string)=>Status){
 const needs=new Map(materials)
 for(const [id,b] of totals){
  const tasks=b.tasks.filter(r=>!r.done&&!r.optional&&!r.findOnly&&!r.alternatives&&get(r.owner)==='active')
  if(!tasks.length)continue
  const home=materials.get(id)
  needs.set(id,{stations:home?.stations??[],tasks:[...new Set(tasks.map(r=>r.owner))],
   count:(home?.count??0)+tasks.reduce((n,r)=>n+r.count,0),
   fir:(home?.fir??0)+tasks.reduce((n,r)=>n+(r.fir?r.count:0),0)})
 }
 return needs
}

type Feed={prices:Prices;offline:boolean;traderCached:boolean;fetchedAt:number;traderTime:number}
export function quotes(feed:Feed,now:number){
 const fresh=(time:number,ttl:number)=>time>0&&time<=now&&now-time<ttl
 const flea=!feed.offline&&fresh(feed.fetchedAt,refreshMs)
 const trader=!feed.traderCached&&fresh(feed.traderTime,traderRefreshMs)
 // Vendor sell offers are resale values, never purchase costs.
 const buy=(id:string)=>{
  const q=feed.prices[id]
  return flea&&q?.currency==='RUB'?q.low??q.avg:null
 }
 function sell(id:string){
  const q=feed.prices[id]
  if(!q||!flea||q.currency!=='RUB')return null
  const listing=q.avg??q.low
  const vendor=trader?q.sell:null
  if(vendor!=null&&vendor>(listing??0))return {unit:vendor,trader:true}
  return listing!=null?{unit:listing,trader:false}:null
 }
 return {flea,trader,buy,sell}
}
export type Quotes=ReturnType<typeof quotes>
export function earnings(r:Recipe,q:Quotes){
 if(!r.duration||r.duration<0||r.questItems?.length)return null
 const inputs=r.inputs.filter(i=>!i[2]?.tool)
 const sale=q.sell(r.output[0])
 if(!inputs.length||!sale)return null
 let cost=0
 for(const [item,n] of inputs){
  const price=q.buy(item)
  if(!price)return null
  cost+=price*n
 }
 const batch=sale.unit*r.output[1]-cost
 return {cost,batch,hour:batch*3600/r.duration,sale}
}
export type Craft={recipe:Recipe;need?:Need;profit:ReturnType<typeof earnings>;gate:ReturnType<typeof recipeGate>}
export function compareCraft(a:Craft,b:Craft,sort:Sort){
 const rank=(c:Craft)=>!c.need?0:c.need.tasks.length?3+Number(c.need.fir>0):1+Number(c.need.fir>0)
 if(sort==='need'&&rank(a)!==rank(b))return rank(b)-rank(a)
 const key=sort==='batch'?'batch':'hour'
 return Number(!!b.profit)-Number(!!a.profit)||(b.profit?.[key]??0)-(a.profit?.[key]??0)
  ||Number(!!b.need)-Number(!!a.need)||a.recipe.level-b.recipe.level||a.recipe.id.localeCompare(b.recipe.id)
}
export function groupCrafts(recipes:Recipe[],levels:Levels,get:(id:string)=>Status,needs:Map<string,Need>,q:Quotes,sort:Sort){
 const groups=new Map<string,Craft[]>()
 for(const recipe of recipes){
  const list=groups.get(recipe.owner)??[]
  groups.set(recipe.owner,list)
  const gate=recipeGate(recipe,levels,{},get)
  if(levels[recipe.owner]&&gate.unlocked!==true)continue
  list.push({recipe,gate,need:needs.get(recipe.output[0]),profit:earnings(recipe,q)})
 }
 for(const rows of groups.values())rows.sort((a,b)=>compareCraft(a,b,sort))
 return groups
}
