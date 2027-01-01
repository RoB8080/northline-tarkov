import {storage as preferencesStore} from './platform/storage.ts'
import labels from './en.json' with {type:'json'}
import content from './content-en.json' with {type:'json'}
export type Locale='zh-CN'|'en'
const key='northline.locale'
const listeners=new Set<()=>void>()
const copy:Record<string,string>=labels
const data:Record<string,string>=content
const tokens=new RegExp(Object.keys(copy).sort((a,b)=>b.length-a.length).join('|'),'g')
export function readLocale(value:unknown):Locale{return value==='en'?'en':'zh-CN'}
let current:Locale='zh-CN'
export function locale(){return current}
export function subscribe(fn:()=>void){listeners.add(fn);return ()=>{listeners.delete(fn)}}
export function setLocale(next:Locale,persist=true){
 current=readLocale(next)
 if(typeof document!=='undefined'){
  document.documentElement.lang=current
  if(persist)try{preferencesStore.setItem(key,current)}catch{}
 }
 listeners.forEach(fn=>fn())
}
if(typeof window!=='undefined'){
 try{setLocale(readLocale(preferencesStore.getItem(key)),false)}catch{}
 window.addEventListener('storage',e=>{if(e.key===key)setLocale(readLocale(e.newValue),false)})
}
export function taskName(id:string,original:string){return current==='en'?data[id]||english(original):original}
export function english(value:string):string{
 if(!/[一-龥]/.test(value))return value
 if(copy[value]||data[value])return copy[value]||data[value]
 if(value.includes('、'))return value.split('、').map(english).join(', ')
 return value.replace(tokens,m=>' '+copy[m]+' ').replace(/，/g,', ').replace(/：/g,': ').replace(/ +/g,' ').trim()
}
export function uiText<T>(value:T):T{
 return (current==='en'&&typeof value==='string'?english(value):value) as T
}
