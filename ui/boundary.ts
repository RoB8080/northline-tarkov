import {storage as preferencesStore} from './platform/storage.ts'
export const tones={night:'#11171b',charcoal:'#292e32',grey:'#737a7e',mist:'#bdc4c8'} as const
export type Tone=keyof typeof tones
export type Boundary={style:'fog'|'slate'|'walnut';summer:Tone;winter:Tone}
const key='northline.boundary.v1'
const defaults:Boundary={style:'fog',summer:'night',winter:'mist'}

export function parseBoundary(value:string|null):Boundary{
 try{
  const raw=JSON.parse(value??'null')
  if(!raw)return {...defaults}
  return {
   style:raw.style==='slate'||raw.style==='walnut'?raw.style:'fog',
   summer:typeof raw.summer==='string'&&Object.hasOwn(tones,raw.summer)?raw.summer:defaults.summer,
   winter:typeof raw.winter==='string'&&Object.hasOwn(tones,raw.winter)?raw.winter:defaults.winter
  }
 }catch{return {...defaults}}
}

function read(){
 try{return parseBoundary(preferencesStore.getItem(key))}catch{return {...defaults}}
}
let value=read()
const listeners=new Set<()=>void>()
function publish(next:Boundary){
 value=next
 for(const fn of listeners)fn()
}
function sync(event:StorageEvent){
 if(!event.key||event.key===key)publish(read())
}
export function boundary(){return value}
export function subscribeBoundary(fn:()=>void){
 if(!listeners.size)globalThis.addEventListener?.('storage',sync)
 listeners.add(fn)
 return ()=>{
  listeners.delete(fn)
  if(!listeners.size)globalThis.removeEventListener?.('storage',sync)
 }
}
export function setBoundary(patch:Partial<Boundary>){
 const next={...value,...patch}
 try{preferencesStore.setItem(key,JSON.stringify(next))}catch{/* Keep session preferences. */}
 publish(next)
}
