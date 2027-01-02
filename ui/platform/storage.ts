import {perMode,type Snapshot,type Evidence} from '../portable-progress.ts'
import type {Log} from '../types.ts'
import {storage,commit} from './preferences.ts'
export {storage,hydrate,write,folderHandle,storageIssue} from './preferences.ts'
import {readSettings,settingsUpdates,packSettings,unpackSettings} from '../portable-settings.ts'
import {loadProgress,modes,progressKey,type Game} from '../profile.ts'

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
