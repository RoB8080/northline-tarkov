import {webEdition} from './native.ts'
import {loadProgress,modes,progressKey} from '../profile.ts'

type Store=Pick<Storage,'getItem'|'setItem'|'removeItem'>
// Keep the synchronous store contract used by reducers. Hydrate *before*
// loading the UI (including module-level locale and HUD preferences).
let db:IDBDatabase|undefined
const values=new Map<string,string>()
export let storageIssue=false
export async function hydrate(){
 try{
  db=await new Promise<IDBDatabase>((resolve,reject)=>{
   const r=indexedDB.open('northline.web',1)
   r.onupgradeneeded=()=>{r.result.createObjectStore('data');r.result.createObjectStore('folders')}
   r.onerror=()=>reject(r.error)
   r.onsuccess=()=>resolve(r.result)
  })
  const tx=db.transaction('data')
  const r=tx.objectStore('data').openCursor()
  await new Promise<void>((resolve,reject)=>{
   r.onsuccess=()=>{const c=r.result;if(c){values.set(String(c.key),c.value);c.continue()}}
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
function change(key:string,value?:string){
 if(value===undefined)values.delete(key)
 else values.set(key,value)
 if(!db)return
 void write(key,value).catch(()=>{storageIssue=true;window.dispatchEvent(new Event('northline-storage-error'))})
}
const browser:Store={
 getItem:key=>values.get(key)??null,
 setItem:change,removeItem:key=>change(key)
}
export const storage=webEdition?browser:local
// Only task state crosses devices. Never export directories, log lines or account IDs.
function taskEvidence(raw:unknown){
 if(!raw||typeof raw!=='object')return
 const source=raw as Record<string,unknown>
 function ids(field:string){
  const list=source[field]
  return Array.isArray(list)?[...new Set(list.filter((id):id is string=>typeof id==='string'&&/^[a-f0-9]{24}$/.test(id)))]:[]
 }
 const done=ids('done'),active=ids('active'),failed=ids('failed')
 const events=done.length+active.length+failed.length
 if(events)return {done,active,failed,events,objectives:[],at:typeof source.at==='number'?source.at:0}
}
export function progressJSON(store:Store=storage){
 const evidence=Object.fromEntries(modes.map(mode=>[mode,taskEvidence(JSON.parse(store.getItem('northline.log.'+mode)||'null'))]))
 return JSON.stringify({format:'northline-progress-1',profiles:loadProgress(store,'pve'),evidence})
}
export function decodeBackup(json:string){
 const {format,profiles}=JSON.parse(json)
 if(format!=='northline-progress-1'||!modes.every(mode=>profiles?.[mode]?.state?.tasks&&profiles[mode].profile&&profiles[mode].hideout))throw Error('Invalid backup')
 return loadProgress({getItem:()=>JSON.stringify(profiles)},'pve')
}
export async function importProgress(file:File){
 if(file.size>4*1024*1024)throw Error('Too large')
 const text=await file.text(),value=JSON.stringify(decodeBackup(text))
 if(!webEdition)return local.setItem(progressKey,value)
 if(!db)throw Error('Browser storage unavailable')
 const {evidence}=JSON.parse(text)
 const updates=new Map<string,string|undefined>([[progressKey,value]])
 for(const mode of modes)updates.set('northline.log.'+mode,JSON.stringify(taskEvidence(evidence?.[mode])))
 const tx=db.transaction('data','readwrite'),data=tx.objectStore('data')
 for(const [key,v] of updates)v===undefined?data.delete(key):data.put(v,key)
 await new Promise<void>((resolve,reject)=>{
  tx.oncomplete=()=>resolve()
  tx.onabort=()=>reject(tx.error)
 })
 for(const [key,v] of updates)v===undefined?values.delete(key):values.set(key,v)
}
export function exportProgress(){
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob([progressJSON()],{type:'application/json'}))
 a.download='northline-progress-'+Date.now()+'.json'
 a.click()
 setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
