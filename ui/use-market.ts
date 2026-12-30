import {useEffect,useMemo,useSyncExternalStore} from 'react'
import {desktop} from './wiki'
import type {Game} from './profile'
import {parseFlea,projectTraders,parseTraders,mergePrices,marketFeed} from './live-prices'

async function request(game:Game,traders:boolean,etag?:string){
 const core=desktop()
 if(core){
  const bytes=await core.invoke<ArrayBuffer>('item_prices',{game,traders,etag:etag??null})
  const body=JSON.parse(new TextDecoder().decode(bytes))
  if(traders&&body.unchanged)return null
  return traders?{prices:parseTraders(body),etag:body.etag??undefined}:{prices:parseFlea(body)}
 }
 // CORS does not expose ETag or allow If-None-Match. Let the browser revalidate.
 const response=await fetch('https://json.tarkov.dev/'+game+(traders?'/items':'/prices'),{
  cache:traders?'no-cache':'no-store',credentials:'omit',referrerPolicy:'no-referrer',
  redirect:'error',signal:AbortSignal.timeout(traders?45000:12000)
 })
 if(!response.ok)throw Error('Prices unavailable')
 const body=await response.json()
 return {prices:traders?parseTraders(projectTraders(body)):parseFlea(body)}
}
const flea=new Map<Game,ReturnType<typeof marketFeed>>()
const storage={getItem:(key:string)=>localStorage.getItem(key),setItem:(key:string,value:string)=>localStorage.setItem(key,value)}
const sellers=new Map<Game,ReturnType<typeof marketFeed>>()
function useFeed(game:Game,active:boolean,traders:boolean){
 const feeds=traders?sellers:flea
 let feed=feeds.get(game)
 if(!feed){
  feed=marketFeed(game,storage,(mode,etag)=>request(mode,traders,etag),Date.now,traders)
  feeds.set(game,feed)
 }
 const {subscribe,read,refresh}=feed
 const state=useSyncExternalStore(subscribe,read)
 useEffect(()=>{
  if(!active)return
  const check=()=>{if(!document.hidden)void refresh()}
  check()
  const timer=setInterval(check,60000)
  document.addEventListener('visibilitychange',check)
  window.addEventListener('online',check)
  return ()=>{
   clearInterval(timer)
   document.removeEventListener('visibilitychange',check)
   window.removeEventListener('online',check)
  }
 },[active,refresh])
 return {...state,refresh}
}

export function useMarket(game:Game,active:boolean){
 const offers=useFeed(game,active,false)
 const traders=useFeed(game,active,true)
 const prices=useMemo(()=>mergePrices(offers.prices,traders.prices),[offers.prices,traders.prices])
 return {...offers,prices,loading:offers.loading||traders.loading,
  fleaLoading:offers.loading,traderLoading:traders.loading,traderTime:traders.fetchedAt,traderCached:traders.offline,
  refresh:(force=false)=>Promise.all([offers.refresh(force),traders.refresh(force)])}
}
