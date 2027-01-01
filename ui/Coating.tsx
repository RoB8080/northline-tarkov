import {storage as preferencesStore} from './platform/storage.ts'
import {useSyncExternalStore} from 'react'

const key='northline.coating.v1'
function read(){try{return preferencesStore.getItem(key)==='winter'}catch{return false}}
let winter=read()
const changes=new Set<()=>void>()
function subscribe(fn:()=>void){
 changes.add(fn)
 const sync=(event:StorageEvent)=>{if(!event.key||event.key===key){winter=read();fn()}}
 window.addEventListener('storage',sync)
 return ()=>{changes.delete(fn);window.removeEventListener('storage',sync)}
}
export function useWinter(){return useSyncExternalStore(subscribe,()=>winter)}
export function setWinter(value:boolean){
 winter=value
 try{preferencesStore.setItem(key,value?'winter':'summer')}catch{}
 for(const fn of changes)fn()
}
