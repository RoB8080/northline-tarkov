import {useEffect,useMemo,useSyncExternalStore} from 'react'
import {desktop} from './wiki'
import type {Game} from './profile'
import {parseFlea,parseTraders,mergePrices,marketFeed} from './live-prices'

async function request(game:Game,traders=false){
 const parse=traders?parseTraders:parseFlea
 const core=desktop()
 if(core){
  const bytes=await core.invoke<ArrayBuffer>('item_prices',{game,traders})
  return parse(JSON.parse(new TextDecoder().decode(bytes)))
 }
 const response=await fetch(traders?'https://dl.imsjj.xyz/prices/v1/'+game+'/traders':'https://json.tarkov.dev/'+game+'/prices',{
  cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.timeout(12000)
 })
 if(!response.ok)throw Error('Prices unavailable')
 return parse(await response.json())
}
const flea=new Map<Game,ReturnType<typeof marketFeed>>()
const storage={getItem:(key:string)=>localStorage.getItem(key),setItem:(key:string,value:string)=>localStorage.setItem(key,value)}
const sellers=new Map<Game,ReturnType<typeof marketFeed>>()
function useFeed(game:Game,active:boolean,traders:boolean){
 const feeds=traders?sellers:flea
 let feed=feeds.get(game)
 if(!feed){
  feed=marketFeed(game,storage,mode=>request(mode,traders),Date.now,traders?"traders":"market")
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
 const enabled=import.meta.env.VITE_TRADER_FEED==='1'
 const offers=useFeed(game,active,false)
 const traders=useFeed(game,active&&enabled,true)
 const prices=useMemo(()=>enabled?mergePrices(offers.prices,traders.prices):offers.prices,
  [enabled,offers.prices,traders.prices])
 return {...offers,prices,loading:offers.loading||(enabled&&traders.loading),
  traderTime:enabled?traders.fetchedAt:0,traderCached:enabled&&traders.offline,
  refresh:(force=false)=>Promise.all([offers.refresh(force),enabled&&traders.refresh(force)])}
}
