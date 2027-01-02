import {localeKey} from '../locale.ts'
import {webEdition} from './native.ts'

type Store=Pick<Storage,'getItem'|'setItem'|'removeItem'>
// Keep the synchronous store contract used by reducers. Hydrate *before*
// loading the UI (including module-level locale and HUD preferences).
let db:IDBDatabase|undefined
const values=new Map<string,string>()
export let storageIssue=false
export async function hydrate(onlyKey?:string){
 try{
  db=await new Promise<IDBDatabase>((resolve,reject)=>{
   const r=indexedDB.open('northline.web',1)
   r.onupgradeneeded=()=>{r.result.createObjectStore('data');r.result.createObjectStore('folders')}
   r.onerror=()=>reject(r.error)
   r.onsuccess=()=>resolve(r.result)
  })
  const tx=db.transaction('data')
  const r=tx.objectStore('data').openCursor(onlyKey)
  await new Promise<void>((resolve,reject)=>{
   r.onsuccess=()=>{const c=r.result;if(c){
    // The home page can receive a click while its first read is pending.
    if(!onlyKey||!values.has(onlyKey))values.set(String(c.key),c.value)
    c.continue()
   }}
   tx.oncomplete=()=>resolve()
   tx.onabort=()=>reject(tx.error)
  })
 }catch{db=undefined;storageIssue=true}
}
export function folderHandle(key:string){
 return new Promise<FileSystemDirectoryHandle|undefined>((resolve,reject)=>{
  if(!db)return resolve(undefined)
  const r=db.transaction('folders').objectStore('folders').get(key)
  r.onsuccess=()=>resolve(r.result)
  r.onerror=()=>reject(r.error)
 })
}
export function write(key:string,value?:string|FileSystemDirectoryHandle,table='data'){
 return new Promise<void>((resolve,reject)=>{
  if(!db)return reject(Error('Browser storage unavailable'))
  const tx=db.transaction(table,'readwrite'),store=tx.objectStore(table)
  if(value===undefined)store.delete(key)
  else store.put(value,key)
  tx.oncomplete=()=>resolve()
  tx.onabort=()=>reject(tx.error)
 })
}
const local:Store={
 getItem:key=>localStorage.getItem(key),
 setItem:(key,value)=>localStorage.setItem(key,value),
 removeItem:key=>localStorage.removeItem(key)
}
// Navigating immediately after a selection can abort an IndexedDB transaction.
// Mirror only the explicit language synchronously, including imported settings.
function remember(key:string,value?:string){
 if(value===undefined)values.delete(key)
 else values.set(key,value)
 if(key===localeKey)try{
  if(value===undefined)local.removeItem(key)
  else local.setItem(key,value)
 }catch{/* IndexedDB or in-memory fallback */}
}
function change(key:string,value?:string){
 remember(key,value)
 if(!db)return
 void write(key,value).catch(()=>{storageIssue=true;window.dispatchEvent(new Event('northline-storage-error'))})
}
const browser:Store={
 getItem:key=>{
  if(key===localeKey)try{
   const choice=local.getItem(key)
   if(choice==='zh-CN'||choice==='en')return choice
  }catch{/* Fall back to the existing IndexedDB preference */}
  return values.get(key)??null
 },
 setItem:change,removeItem:key=>change(key)
}
export const storage=webEdition?browser:local

export async function commit(updates:Map<string,string>){
 if(!webEdition){
  const previous=new Map<string,string|null>()
  try{
   for(const [key,value] of updates){
    const old=local.getItem(key)
    local.setItem(key,value)
    previous.set(key,old)
   }
  }catch(e){
   for(const [k,v] of [...previous].reverse())v===null?local.removeItem(k):local.setItem(k,v)
   throw e
  }
  return
 }
 if(!db)throw Error('Browser storage unavailable')
 const tx=db.transaction('data','readwrite'),data=tx.objectStore('data')
 for(const [key,value] of updates)data.put(value,key)
 await new Promise<void>((resolve,reject)=>{
  tx.oncomplete=()=>resolve()
  tx.onabort=()=>reject(tx.error)
 })
 for(const [key,value] of updates)remember(key,value)
}
