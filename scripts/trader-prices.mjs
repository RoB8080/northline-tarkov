// Optional edge adapter. No user request headers or parameters are forwarded.
export function projectTraders(body){
 const sell={}
 for(const item of Object.values(body.data.items)){
  if(!/^[a-f0-9]{24}$/.test(item.id))continue
  for(const offer of item.sellToTrader??[]){
   const n=offer.priceRUB
   if(Number.isFinite(n)&&n>(sell[item.id]??0))sell[item.id]=n
  }
 }
 if(!Object.keys(sell).length)throw Error('No trader prices')
 return {sell}
}

export default {
 async fetch(request){
  const mode=/^\/prices\/v1\/(regular|pve|pvp-season)\/traders$/.exec(new URL(request.url).pathname)?.[1]
  if(!mode||request.method!=='GET')return new Response(null,{status:404})
  const key=new URL('/prices/v1/'+mode+'/traders',request.url).href
  const cache=globalThis.caches?.default
  const hit=await cache?.match(key)
  if(hit)return hit
  try{
   const response=await fetch('https://json.tarkov.dev/'+mode+'/items',{redirect:'error',signal:AbortSignal.timeout(10000)})
   if(!response.ok)throw Error()
   const compact=Response.json(projectTraders(await response.json()),{headers:{
    'Cache-Control':'public, max-age=900','Access-Control-Allow-Origin':'*'
   }})
   await cache?.put(key,compact.clone())
   return compact
  }catch{return new Response(null,{status:502})}
 }
}
