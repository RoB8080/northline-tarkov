import {preferredLocale} from './locale'
import {storage} from './platform/preferences'
// Both WebViews bootstrap the same generation before importing any catalogue consumers.
import type {MapCore} from './packs'
async function start(){
 const core=(window as unknown as {__TAURI__:{core:MapCore}}).__TAURI__.core
 const status=()=>core.invoke<{generation:string;ready:boolean}>('data_status')
 let s=await status()
 if(!s.ready){await core.invoke('data_get');s=await status()}
 const channel=new BroadcastChannel('northline-store')
 channel.onmessage=e=>{if(e.data!==s.generation)location.reload()}
 const tables=await Promise.all(['content-en','objective-text','loot-tables','seasonal-s1'].map(async key=>{
  const name=key+'.json'
  const response=await fetch('./data/'+name,{cache:'no-store'})
  if(!response.ok)throw Error(name)
  return [name,await response.json()]
 }))
 if((await status()).generation!==s.generation){location.reload();return}
 Object.assign(globalThis,{__storeTables:Object.fromEntries(tables)})
 await import('./main')
}
start().catch(()=>{
 const retry=document.createElement('button')
 retry.textContent=preferredLocale(storage)==='zh-CN'?'游戏数据加载失败，点击重试':'Game data unavailable. Retry'
 retry.onclick=()=>location.reload()
 document.body.replaceChildren(retry)
})
