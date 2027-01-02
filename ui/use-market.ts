import {useEffect,useMemo,useSyncExternalStore} from 'react'
import {external} from './platform/external.ts'
import type {Game} from './profile'
import {mergePrices,marketFeed} from './live-prices'

const flea=new Map<Game,ReturnType<typeof marketFeed>>()
import {storage} from './platform/storage'
const sellers=new Map<Game,ReturnType<typeof marketFeed>>()
function useFeed(game:Game,active:boolean,traders:boolean){
 const feeds=traders?sellers:flea
 let feed=feeds.get(game)
 if(!feed){
  feed=marketFeed(game,storage,(mode,etag)=>external.prices(mode,traders,etag),Date.now,traders)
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
  fleaLoading:offers.loading,traderLoading:traders.loading,rates:traders.rates,traderTime:traders.fetchedAt,traderCached:traders.offline,
  refresh:(force=false)=>Promise.all([offers.refresh(force),traders.refresh(force)])}
}
