import type {Game} from './profile.ts'

export type Currency='RUB'|'EUR'|'USD'
export type Quote={avg:number|null;low:number|null;currency:Currency;sell:number|null}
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
type Batch={prices:Prices;etag?:string}
export type Snapshot=Batch&{fetchedAt:number}
export type Market=Snapshot&{loading:boolean;offline:boolean}
type Store=Pick<Storage,'getItem'|'setItem'>
function cached(store:Store,key:string,now:number,traders:boolean):Snapshot|undefined{
 try{
  const saved=JSON.parse(store.getItem(key)??'null') as (Snapshot&{sell?:Record<string,number>})|null
  if(!saved||!Number.isSafeInteger(saved.fetchedAt)||saved.fetchedAt<=0||saved.fetchedAt>now)return
  if(traders)return {prices:parseTraders(saved),etag:typeof saved.etag==='string'?saved.etag:undefined,fetchedAt:saved.fetchedAt}
  const entries=Object.entries(saved.prices)
  if(entries.length&&entries.every(([id,q])=>validId.test(id)&&currencies.includes(q.currency)&&
    [q.avg,q.low,q.sell].every(n=>money(n)===n)&&q.sell===null&&(q.avg||q.low)))return {prices:saved.prices,fetchedAt:saved.fetchedAt}
 }catch{/* A damaged or unavailable cache must not block the catalogue. */}
}

// A request belongs to one mode, including if it finishes after switching profiles.
export function marketFeed(game:Game,store:Store,request:(game:Game,etag?:string)=>Promise<Batch|null>,clock=Date.now,traders=false){
 const key=(traders?'northline.traders.v2.':'northline.market.v1.')+game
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
   const {prices,etag}=result??state
   const next={prices,etag,fetchedAt:clock()}
   const compact=traders?{etag,fetchedAt:next.fetchedAt,sell:Object.fromEntries(Object.entries(prices).map(([id,q])=>[id,q.sell]))}:next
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

export function projectTraders(body:unknown){
 const items=(body as {data?:{items?:Record<string,{sellToTrader?:{priceRUB?:number}[]}>}})?.data?.items
 const sell:Record<string,number>={}
 for(const [id,item] of Object.entries(items??{})){
  for(const offer of item.sellToTrader??[]){
   const n=money(offer.priceRUB)
   if(n&&n>(sell[id]??0))sell[id]=n
  }
 }
 return {sell}
}

export function parseTraders(body:unknown):Prices{
 const quotes:Prices={}
 for(const [id,value] of Object.entries((body as {sell?:Record<string,number>})?.sell??{})){
  const sell=money(value)
  if(validId.test(id)&&sell)quotes[id]={avg:null,low:null,currency:'RUB',sell}
 }
 if(!Object.keys(quotes).length)throw Error('Empty trader response')
 return quotes
}
export function mergePrices(flea:Prices,traders:Prices){
 const result={...flea}
 for(const [id,quote] of Object.entries(traders)){
  result[id]=result[id]?{...result[id],sell:quote.sell}:quote
 }
 return result
}
