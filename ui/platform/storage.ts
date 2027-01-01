import {perMode,type Snapshot,type Evidence} from '../portable-progress.ts'
import type {Log} from '../types.ts'
import {webEdition} from './native.ts'
import {readSettings,settingsUpdates,packSettings,unpackSettings} from '../portable-settings.ts'
import {loadProgress,modes,progressKey,type Game} from '../profile.ts'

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

const logKey=(mode:Game)=>'northline.log.'+mode
const raidsKey=(mode:Game)=>'northline.raids.v1.'+mode
function taskEvidence(raw?:Partial<Log>):Evidence{
 const ids=(list?:string[])=>Array.isArray(list)?[...new Set(list.filter(id=>typeof id==='string'&&id.length&&id.length<=512))]:[]
 return {done:ids(raw?.done),active:ids(raw?.active),failed:ids(raw?.failed),objectives:ids(raw?.objectives)}
}
export function snapshot(store:Pick<Storage,'getItem'>=storage,logs?:Partial<Record<Game,Log>>):Snapshot{
 const settings=readSettings(store)
 return {settings,profiles:loadProgress(store,settings.game),
  evidence:perMode(mode=>taskEvidence(logs?.[mode]??JSON.parse(store.getItem(logKey(mode))||'null')))}
}
// A desktop import replaces the scan as of this instant. A subsequent local task
// event or explicit rescan restores the authoritative scan (never union wipes).
export function desktopEvidence(mode:Game,log:Log,force:boolean):Log{
 const record=storage.getItem(logKey(mode))
 if(!record)return log
 const saved=JSON.parse(record)
 if(log.events&&(force||saved.baseline!==log.at)){
  storage.removeItem(logKey(mode))
  return log
 }
 return {...log,...taskEvidence(saved),events:saved.events,status:saved.events?'ok':log.status}
}
export function progressJSON(store:Pick<Storage,'getItem'>=storage,value=snapshot(store)){
 const raids=perMode(mode=>JSON.parse(store.getItem(raidsKey(mode))||'[]'))
 return JSON.stringify({format:'northline-progress-1',...value,raids})
}
export function decodeBackup(json:string){
 const {format,profiles}=JSON.parse(json)
 if(format!=='northline-progress-1'||!modes.every(mode=>profiles?.[mode]?.state?.tasks&&profiles[mode].profile&&profiles[mode].hideout))throw Error('Invalid backup')
 return loadProgress({getItem:()=>JSON.stringify(profiles)},'pve')
}
async function commit(updates:Map<string,string>){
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
 for(const [key,value] of updates)values.set(key,value)
}
export async function saveSnapshot(value:Snapshot,logs:Partial<Record<Game,Log>>={},raids?:Record<Game,unknown>,applySettings=true){
 const updates=applySettings&&value.settings?settingsUpdates(value.settings):new Map<string,string>()
 updates.set(progressKey,JSON.stringify(value.profiles))
 for(const mode of modes){
  const e=value.evidence[mode],events=e.active.length+e.done.length+e.failed.length
  updates.set(logKey(mode),JSON.stringify({...e,events,at:'',status:events?'ok':'noEvents',baseline:logs[mode]?.at??''}))
  if(raids){
   const rows=raids[mode]
   if(!Array.isArray(rows)||rows.length>100||!rows.every(r=>r?.mode===mode&&typeof r.id==='string'&&typeof r.map==='string'
    &&[r.start,r.end,r.duration].every(Number.isFinite)&&[r.points,r.pins,r.tasks,r.goals,r.done].every(Array.isArray)
    &&[...r.tasks,...r.goals,...r.done].every(id=>typeof id==='string')&&r.points.every((p:number[])=>Array.isArray(p)&&p.length===4&&p.every(Number.isFinite))
    &&r.pins.every((p:{world?:object})=>p?.world&&typeof p.world==='object')&&(!r.route||Array.isArray(r.route.segments))))throw Error('Invalid history')
   updates.set(raidsKey(mode),JSON.stringify(rows))
  }
 }
 await commit(updates)
}
export async function importProgress(file:File,logs?:Partial<Record<Game,Log>>){
 if(file.size>8*1024*1024)throw Error('Too large')
 const json=await file.text(),profiles=decodeBackup(json)
 const {evidence,raids,game,language,settings}=JSON.parse(json)
 const value=snapshot()
 if(settings)value.settings=unpackSettings(Uint8Array.from(packSettings(settings)))
 else if(value.settings){
  if(modes.includes(game))value.settings.game=game
  if(language==='zh-CN'||language==='en')value.settings.language=language
 }
 value.profiles=profiles
 value.evidence=perMode(m=>taskEvidence(evidence?.[m]))
 await saveSnapshot(value,logs,raids)
}
export function exportProgress(value?:Snapshot){
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob([progressJSON(storage,value)],{type:'application/json'}))
 a.download='northline-progress-'+Date.now()+'.json'
 a.click()
 setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
