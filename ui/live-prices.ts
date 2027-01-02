import type {Game} from './profile.ts'

export type Currency='RUB'|'EUR'|'USD'
export type Cash={priceRUB:number;currency:Currency;price?:number|null;trader:string;minTraderLevel:number;taskUnlock?:string|null;buyLimit?:number|null}
export type FeeRates={sellOfferFeeRate:number;sellRequirementFeeRate:number}
export type Quote={avg:number|null;low:number|null;currency:Currency;sell:number|null;base?:number;buy?:Cash[]}
export type Prices=Record<string,Quote>
export const refreshMs=15*60_000
const validId=/^[a-f0-9]{24}$/
const money=(n:unknown)=>typeof n==='number'&&Number.isFinite(n)&&n>0?n:null
const currencies=['RUB','EUR','USD'] as const
export function parseFlea(body:unknown):Prices{
 const prices:Prices={}
 const rows=(body as {data?:{prices?:Record<string,Partial<Record<Currency,{avg24hPrice?:number;lastLowPrice?:number}>>>}})?.data?.prices
 for(const [id,offers] of Object.entries(rows??{})){
  if(!validId.test(id))continue
  for(const currency of currencies){
   const entry=offers?.[currency]
   const avg=money(entry?.avg24hPrice),low=money(entry?.lastLowPrice)
   if(avg||low){prices[id]={avg,low,currency,sell:null};break}
  }
 }
 if(!Object.keys(prices).length)throw Error('Empty price response')
 return prices
}

export const traderRefreshMs=24*60*60_000
type Batch={prices:Prices;etag?:string;rates?:FeeRates}
export type Snapshot=Batch&{fetchedAt:number}
export type Market=Snapshot&{loading:boolean;offline:boolean}
type Store=Pick<Storage,'getItem'|'setItem'>&Partial<Pick<Storage,'removeItem'>>
function cached(store:Store,key:string,now:number,traders:boolean):Snapshot|undefined{
 try{
  const saved=JSON.parse(store.getItem(key)??'null') as (Snapshot&Partial<Projected>)|null
  if(!saved||!Number.isSafeInteger(saved.fetchedAt)||saved.fetchedAt<=0||saved.fetchedAt>now)return
  if(traders){
   if(!saved.base||!saved.buy||!saved.sell)return
   return {...traderBatch(saved),fetchedAt:saved.fetchedAt}
  }
  const entries=Object.entries(saved.prices)
  if(entries.length&&entries.every(([id,q])=>validId.test(id)&&currencies.includes(q.currency)&&
    [q.avg,q.low,q.sell].every(n=>money(n)===n)&&q.sell===null&&(q.avg||q.low)))return {prices:saved.prices,fetchedAt:saved.fetchedAt}
 }catch{/* A damaged or unavailable cache must not block the catalogue. */}
}

// A request belongs to one mode, including if it finishes after switching profiles.
export function marketFeed(game:Game,store:Store,request:(game:Game,etag?:string)=>Promise<Batch|null>,clock=Date.now,traders=false){
 // Never send a v2 sell-only validator: a 304 could suppress the first full projection.
 if(traders)try{store.removeItem?.('northline.traders.v2.'+game)}catch{/* v3 reads a distinct key */}
 const key=(traders?'northline.traders.v3.':'northline.market.v1.')+game
 const ttl=traders?traderRefreshMs:refreshMs
 let state:Market={prices:{},fetchedAt:0,loading:false,offline:false,...cached(store,key,clock(),traders)}
 const listeners=new Set<()=>void>()
 const publish=(patch:Partial<Market>)=>{
  state={...state,...patch}
  for(const listener of listeners)listener()
 }
 let retryAt=0
 async function refresh(force=false){
  const now=clock()
  if(state.loading||(!force&&(now<retryAt||state.fetchedAt&&now-state.fetchedAt<ttl)))return
  publish({loading:true})
  try{
   const result=await request(game,state.etag)
   if(!result&&(!state.etag||!state.fetchedAt))throw Error('Missing cached offers')
   const {prices,etag,rates}=result??state
   const next={prices,etag,rates,fetchedAt:clock()}
   const compact=traders?compactTraders(next):next
   try{store.setItem(key,JSON.stringify(compact))}catch{/* Keep the in-memory result on quota errors. */}
   retryAt=0
   publish({...next,loading:false,offline:false})
  }catch{
   retryAt=clock()+(traders?refreshMs:60_000)
   publish({loading:false,offline:true})
  }
 }
 return {refresh,read:()=>state,subscribe:(listener:()=>void)=>{
  listeners.add(listener)
  return ()=>{listeners.delete(listener)}
 }}
}

type Projected={
 sell:Record<string,number>
 base:Record<string,number>
 buy:Record<string,Cash[]>
 rates?:FeeRates
}
function rates(raw?:FeeRates){
 const valid=(n:number)=>Number.isFinite(n)&&n>0&&n<=1
 if(raw&&valid(raw.sellOfferFeeRate)&&valid(raw.sellRequirementFeeRate))
  return {sellOfferFeeRate:raw.sellOfferFeeRate,sellRequirementFeeRate:raw.sellRequirementFeeRate}
}
function cash(rows?:Cash[]){
 const offers:Cash[]=[]
 if(Array.isArray(rows))for(const o of rows){
  if(!o||!currencies.includes(o.currency)||!money(o.priceRUB)||o.price!=null&&!money(o.price)||
    typeof o.trader!=='string'||!validId.test(o.trader)||!Number.isSafeInteger(o.minTraderLevel)||o.minTraderLevel<1||
    o.taskUnlock!=null&&(typeof o.taskUnlock!=='string'||!validId.test(o.taskUnlock))||o.buyLimit!=null&&(!Number.isSafeInteger(o.buyLimit)||o.buyLimit<0))continue
  const {priceRUB,currency,price,trader,minTraderLevel,taskUnlock,buyLimit}=o
  offers.push({priceRUB,currency,price,trader,minTraderLevel,taskUnlock,buyLimit})
 }
 return offers
}

// Identical wire shape to the desktop projection. Never infer cash offers from barters.
export function projectTraders(body:unknown){
 type Item={sellToTrader?:{priceRUB?:number}[];buyFromTrader?:Cash[];basePrice?:number}
 const data=(body as {data?:{items?:Record<string,Item>;fleaMarket?:FeeRates}})?.data
 const book:Projected={sell:{},base:{},buy:{},rates:rates(data?.fleaMarket)}
 for(const [id,item] of Object.entries(data?.items??{})){
  if(!validId.test(id))continue
  const base=money(item.basePrice)
  if(base&&Number.isSafeInteger(base))book.base[id]=base
  const buy=cash(item.buyFromTrader)
  if(buy.length)book.buy[id]=buy
  for(const offer of item.sellToTrader??[]){
   const n=money(offer.priceRUB)
   if(n&&n>(book.sell[id]??0))book.sell[id]=n
  }
 }
 return book
}

function compactTraders({prices,rates,etag,fetchedAt}:Snapshot){
 const book:Projected={sell:{},base:{},buy:{},rates}
 for(const [id,q] of Object.entries(prices)){
  if(q.sell)book.sell[id]=q.sell
  if(q.base)book.base[id]=q.base
  if(q.buy?.length)book.buy[id]=q.buy
 }
 return {...book,etag,fetchedAt}
}
export function parseTraders(body:unknown):Prices{
 const book=body as Partial<Projected>
 const quotes:Prices={}
 const row=(id:string)=>quotes[id]??={avg:null,low:null,currency:'RUB',sell:null}
 for(const [id,value] of Object.entries(book?.sell??{})){
  const sell=money(value)
  if(validId.test(id)&&sell)row(id).sell=sell
 }
 for(const [id,b] of Object.entries(book?.base??{})){
  if(validId.test(id)&&Number.isSafeInteger(b)&&b>0)row(id).base=b
 }
 for(const [id,list] of Object.entries(book?.buy??{})){
  const offers=cash(list)
  if(validId.test(id)&&offers.length)row(id).buy=offers
 }
 if(!Object.keys(quotes).length)throw Error('Empty trader response')
 return quotes
}
export function traderBatch(book:Partial<Projected>&{etag?:string}):Batch{
 return {prices:parseTraders(book),rates:rates(book.rates),etag:typeof book.etag==='string'?book.etag:undefined}
}
export function mergePrices(flea:Prices,traders:Prices){
 const result={...flea}
 for(const [id,quote] of Object.entries(traders)){
  result[id]=result[id]?{...quote,avg:result[id].avg,low:result[id].low,currency:result[id].currency}:quote
 }
 return result
}
