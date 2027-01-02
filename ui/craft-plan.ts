import {recipeGate,type Balance,type Catalog,type Levels,type Recipe} from './item-index.ts'
import {refreshMs,traderRefreshMs,type Prices,type FeeRates,type Cash} from './live-prices.ts'
import {completed} from './relations.ts'
import type {Status} from './types.ts'

export type Sort='need'|'hour'|'batch'
export type Need={tasks:Map<string,number>;stations:Map<string,number>;count:number;fir:number}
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
   const entry=materials.get(item)??{tasks:new Map<string,number>(),stations:new Map<string,number>(),count:0,fir:0}
   entry.count+=count
   if(fir)entry.fir+=count
   entry.stations.set(id,(entry.stations.get(id)??0)+count)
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
  const byTask=new Map<string,number>()
  for(const r of tasks)byTask.set(r.owner,(byTask.get(r.owner)??0)+r.count)
  needs.set(id,{stations:home?.stations??new Map(),tasks:byTask,
   count:(home?.count??0)+tasks.reduce((n,r)=>n+r.count,0),
   fir:(home?.fir??0)+tasks.reduce((n,r)=>n+(r.fir?r.count:0),0)})
 }
 return needs
}

type Feed={prices:Prices;offline:boolean;traderCached:boolean;fetchedAt:number;traderTime:number;rates?:FeeRates}
type Progress={ll:Levels;levels:Levels;data:Pick<Catalog,'stations'>;get:(id:string)=>Status}
const traderNames:Record<string,string>={
 '54cb50c76803fa8b248b4571':'Prapor','54cb57776803fa99248b456e':'Therapist',
 '58330581ace78e27b8b10cee':'Skier','5935c25fb3acc3127c3d8cd9':'Peacekeeper',
 '5a7c2eca46aef81a7ca2145d':'Mechanic','5ac3b934156ae10c4430e83c':'Ragman',
 '5c0647fdd443bc2504c2d371':'Jaeger','6617beeaa9cfa777ca915b7c':'Ref'
}
type Purchase={unit:number;trader:boolean;direct?:Cash&{name:string}}
type Sale={unit:number;trader:true}|{unit:number;trader:boolean;listing:number;fee:number;discounted:boolean;net:number}

// Both components use batch quantity. Round the tax once, after the station bonus.
export function fleaFee(base:number|undefined,price:number,count:number,rates:FeeRates|undefined,discounted:boolean){
 if(!base||!Number.isSafeInteger(base)||base<1||!rates||![price,count].every(n=>Number.isFinite(n)&&n>0))return null
 const {sellOfferFeeRate:offer,sellRequirementFeeRate:requirement}=rates
 if(![offer,requirement].every(n=>n>0&&n<=1))return null
 const g=(x:number)=>x>0?x**1.08:x
 const tax=Math.round(count*(discounted?0.7:1)*(
  base*offer*4**g(Math.log10(base/price))+price*requirement*4**g(Math.log10(price/base))))
 return Number.isSafeInteger(tax)?tax:null
}
export function quotes(feed:Feed,now:number,progress?:Progress){
 const discounted=!!progress&&Object.entries(progress.data.stations).some(([id,s])=>
  s.normalizedName==='intelligence-center'&&progress.levels[id]>=3)
 const fresh=(time:number,ttl:number)=>time>0&&time<=now&&now-time<ttl
 const flea=!feed.offline&&fresh(feed.fetchedAt,refreshMs)
 const trader=!feed.traderCached&&fresh(feed.traderTime,traderRefreshMs)
 // Flea currency applies only to listings. Trader offers are always in RUB.
 const valid=(n:number|null)=>n!=null&&Number.isFinite(n)&&n>0?n:null
 function reference(id:string){
  const q=feed.prices[id]
  if(!q)return
  const rub=flea&&q.currency==='RUB'
  return {low:rub?valid(q.low):null,avg:rub?valid(q.avg):null,sell:trader?valid(q.sell):null}
 }
 // Purchase hints outside recipes must never quote a resale value as a buy price.
 function buy(id:string){
  const q=reference(id)
  return q?.low??q?.avg??null
 }
 function material(id:string):Purchase|null{
  const q=reference(id),listing=q?.low??q?.avg
  let best:Purchase|null=listing==null?null:{unit:listing,trader:false}
  if(progress&&trader)for(const offer of feed.prices[id]?.buy??[]){
   const name=traderNames[offer.trader]
   if(!name||!(progress.ll[name]>=offer.minTraderLevel)||!valid(offer.priceRUB))continue
   if(offer.taskUnlock&&!completed(progress.get(offer.taskUnlock)))continue
   if(!best||offer.priceRUB<best.unit)best={unit:offer.priceRUB,trader:false,direct:{...offer,name}}
  }
  return best??(q?.sell!=null?{unit:q.sell,trader:true}:null)
 }
 function sell(id:string,count=1):Sale|null{
  const q=reference(id),listing=q?.avg??q?.low
  const resale:Sale|null=q?.sell==null?null:{unit:q.sell,trader:true}
  // The 24h feed supplies both the base and the rates; never use an untaxed listing.
  if(!listing||!trader)return resale
  const fee=fleaFee(feed.prices[id]?.base,listing,count,feed.rates,discounted)
  if(fee==null)return resale
  const net=listing*count-fee
  if(resale&&resale.unit*count>=net){
   return resale.unit<listing?{...resale,listing,fee,discounted,net}:resale
  }
  return {unit:net/count,trader:false,listing,fee,discounted,net}
 }
 return {flea,trader,buy,material,sell,reference}
}
export type Quotes=ReturnType<typeof quotes>

export function recipeBreakdown(r:Recipe,q:Quotes){
 const inputs=r.inputs.map(([id,count,flags])=>{
  const tool=!!flags?.tool
  const price=tool?null:q.material(id)
  return {id,count,tool,price,total:price?price.unit*count:null}
 })
 const [id,count]=r.output,price=q.sell(id,count)
 const total=price?(price.trader?price.unit*count:price.net):null
 const output={id,count,price,total}
 const consumed=inputs.filter(i=>!i.tool)
 const missing=consumed.filter(i=>!i.price).map(i=>i.id)
 if(!price)missing.push(id)
 const opportunity=consumed.some(i=>i.price?.trader)
 const cost=consumed.length&&!r.questItems?.length&&consumed.every(i=>i.total!=null)
  ?consumed.reduce((sum,i)=>sum+i.total!,0):null
 const estimate=price&&total!=null&&cost!=null?{cost,batch:total-cost,sale:price}:null
 return {inputs,output,missing,opportunity,cost,estimate}
}
// A barter has a batch value but no meaningful hourly rate.
export function batchEarnings(r:Recipe,q:Quotes){
 return recipeBreakdown(r,q).estimate
}
export function earnings(r:Recipe,q:Quotes){
 if(!r.duration||r.duration<0||!Number.isFinite(r.duration))return null
 const value=batchEarnings(r,q)
 return value&&{...value,hour:value.batch*3600/r.duration}
}
export type Craft={recipe:Recipe;need?:Need;profit:ReturnType<typeof earnings>;gate:ReturnType<typeof recipeGate>}
export function compareCraft(a:Craft,b:Craft,sort:Sort){
 const rank=(c:Craft)=>!c.need?0:c.need.tasks.size?3+Number(c.need.fir>0):1+Number(c.need.fir>0)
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

export function orderedInputs(recipe:Recipe){
 const quest=(recipe.questItems??[]).map(id=>[id,1] as Recipe['output'])
 return [...recipe.inputs.filter(i=>!i[2]?.tool),...quest,...recipe.inputs.filter(i=>i[2]?.tool)]
}
export function craftDuration(seconds:number|undefined,lang:0|1){
 if(!seconds||seconds<0||!Number.isFinite(seconds))return '—'
 const h=Math.floor(seconds/3600),m=Math.floor(seconds/60)%60,s=seconds%60
 return [h&&h+(lang?'h':'小时'),m&&m+(lang?'m':'分'),!h&&s&&s+(lang?'s':'秒')].filter(Boolean).join(' ')
}
export function margin(value:number){
 const n=Math.abs(value)
 const short=n>=1e6?(n/1e6).toFixed(1)+'m':n>=1e3?(n/1e3).toFixed(1)+'k':String(Math.round(n))
 return (value>0?'+':value<0?'−':'')+'₽'+short
}
export function craftProfit(profit:Pick<NonNullable<Craft['profit']>,'batch'|'hour'>|null,lang:0|1){
 if(!profit||!Number.isFinite(profit.batch)||!Number.isFinite(profit.hour))return null
 return {batch:margin(profit.batch),hour:'('+margin(profit.hour)+(lang?'/h)':'/小时)'),sign:Math.sign(profit.batch)}
}
export function lanes(groups:Map<string,Craft[]>,levels:Levels,includeUnbuilt:boolean|undefined,needed:boolean,matches?:(id:string)=>boolean){
 const built=[...groups.keys()].filter(id=>levels[id]>0).sort((a,b)=>groups.get(b)!.length-groups.get(a)!.length)
 const inactive=[...groups.keys()].filter(id=>!levels[id])
 const showUnbuilt=includeUnbuilt??!built.length
 const visible=(showUnbuilt?[...built,...inactive]:built).flatMap(id=>{
  const rows=groups.get(id)!.filter(({recipe:r,need})=>(!needed||need)&&(!matches||
   matches(r.output[0])||r.inputs.some(i=>matches(i[0]))||r.questItems?.some(matches)))
  return rows.length||(!needed&&!matches)?[{id,level:levels[id]??0,rows}]:[]
 })
 return {visible,inactive,showUnbuilt,first:!built.length&&!!inactive.length}
}
