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

export type Snapshot={prices:Prices;fetchedAt:number}
export type Market=Snapshot&{loading:boolean;offline:boolean}
type Store=Pick<Storage,'getItem'|'setItem'>
function cached(store:Store,key:string,now:number):Snapshot|undefined{
 try{
  const saved=JSON.parse(store.getItem(key)??'null') as Snapshot|null
  if(!saved||!Number.isSafeInteger(saved.fetchedAt)||saved.fetchedAt<=0||saved.fetchedAt>now)return
  const entries=Object.entries(saved.prices)
  if(entries.length&&entries.every(([id,q])=>validId.test(id)&&currencies.includes(q.currency)&&
    [q.avg,q.low,q.sell].every(n=>money(n)===n)&&(q.avg||q.low||q.sell)))return {prices:saved.prices,fetchedAt:saved.fetchedAt}
 }catch{/* A damaged or unavailable cache must not block the catalogue. */}
}

// A request belongs to one mode, including if it finishes after switching profiles.
export function marketFeed(game:Game,store:Store,request:(game:Game)=>Promise<Prices>,clock=Date.now,channel="market"){
 const key='northline.'+channel+'.v1.'+game
 let state:Market={prices:{},fetchedAt:0,loading:false,offline:false,...cached(store,key,clock())}
 const listeners=new Set<()=>void>()
 const publish=(patch:Partial<Market>)=>{
  state={...state,...patch}
  for(const listener of listeners)listener()
 }
 let retryAt=0
 async function refresh(force=false){
  const now=clock()
  if(state.loading||(!force&&(now<retryAt||state.fetchedAt&&now-state.fetchedAt<refreshMs)))return
  publish({loading:true})
  try{
   const prices=await request(game)
   const next={prices,fetchedAt:clock()}
   try{store.setItem(key,JSON.stringify(next))}catch{/* Keep the in-memory result on quota errors. */}
   retryAt=0
   publish({...next,loading:false,offline:false})
  }catch{
   retryAt=clock()+60_000
   publish({loading:false,offline:true})
  }
 }
 return {refresh,read:()=>state,subscribe:(listener:()=>void)=>{
  listeners.add(listener)
  return ()=>{listeners.delete(listener)}
 }}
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
