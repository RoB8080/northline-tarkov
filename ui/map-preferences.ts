import {forceKeys} from './hostiles.ts'
import {categories, type Filter} from './loot.ts'

type Store=Pick<Storage,'getItem'|'setItem'>
const prefix='northline.map.v1.'
function read(key:string,store?:Store){
 try{return JSON.parse((store??localStorage).getItem(prefix+key)??'null')}catch{return null}
}
function write(key:string,value:unknown,store?:Store){
 try{(store??localStorage).setItem(prefix+key,JSON.stringify(value))}catch{/* Storage may be unavailable. */}
}
export function helpInitiallyOpen(store?:Store){return read('dismissed',store)!==true}
export function dismissHelp(store?:Store){write('dismissed',true,store)}

const exits=['pmc','scav','shared','unknown','transit']
function choices<T extends string>(list:unknown,allowed:T[],fallback:T[]){
 return Array.isArray(list)?allowed.filter(k=>list.includes(k)):fallback
}
export function loadMapPrefs(store?:Store){
 const p=read('layers',store),cut=read('cut',store)
 const floor=cut?.floor===1||cut?.floor===-1?Number(cut.floor):0
 return {
  pois:[...choices(p?.pois,[...exits,'lock','spawn-pmc','spawn-scav',...forceKeys.map(k=>'spawn-'+k),'hide-mine','hide-sniper','vegetation','no-peel','ai-nav','hide-doors'],[...exits]),...new Set<string>(Array.isArray(p?.pois)?p.pois.filter((k:unknown)=>typeof k==='string'&&/^doc:[a-f0-9]{24}$/.test(k)):[])],
  trail:p?.trail!==false,
  floor,mode:floor?'A':'D',
  cutRadius:Number.isInteger(p?.cutRadius)?Math.min(25,Math.max(18,p.cutRadius)):20
 }
}
export function saveLayers({pois,trail,cutRadius}:{pois:string[];trail:boolean;cutRadius?:number},store?:Store){
 write('layers',{pois,trail,cutRadius},store)
}
// Only explicit sidebar choices survive a map switch. Task focus and local cuts are transient.
export function saveCut(floor:number,store?:Store){write('cut',{floor},store)}
export function loadLootPrefs(store?:Store):Filter{
 const p=read('loot',store)
 return {enabled:choices(p?.enabled,categories,[]),highlight:p?.highlight===true,pins:[],query:''}
}
export function saveLootPrefs({enabled,highlight}:Pick<Filter,'enabled'|'highlight'>,store?:Store){
 write('loot',{enabled,highlight},store)
}
export function loadBtr(store?:Store){return read('btr',store)!==false}
export function saveBtr(on:boolean,store?:Store){write('btr',on,store)}

const layoutKey='northline.mapLayout.v1'
export function loadDock(store?:Store){
 try{return JSON.parse((store??localStorage).getItem(layoutKey)??'null')?.filterDockOpen===true}catch{return false}
}
export function saveDock(filterDockOpen:boolean,store?:Store){
 try{(store??localStorage).setItem(layoutKey,JSON.stringify({filterDockOpen}))}catch{/* Session only. */}
}

export type Dock='btr'|'layers'
export function escapePanel(help:boolean,radar:boolean,stack:readonly Dock[],tasks:boolean){
 if(help)return 'help'
 if(radar)return 'radar'
 return stack.at(-1)??(tasks?'tasks':undefined)
}
export function toggleDock(stack:Dock[],next:Dock,wide:boolean):Dock[]{
 if(stack.includes(next))return stack.filter(v=>v!==next)
 return wide?[...stack,next]:[next]
}
