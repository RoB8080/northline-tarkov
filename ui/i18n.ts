import {storage as preferencesStore} from './platform/preferences.ts'
import {localeKey,preferredLocale,readLocale,type Locale} from './locale.ts'
export {readLocale,type Locale} from './locale.ts'
import labels from './en.json' with {type:'json'}
import content from './content-en.json' with {type:'json'}
const listeners=new Set<()=>void>()
const copy:Record<string,string>=labels
const data:Record<string,string>=content
const tokens=new RegExp(Object.keys(copy).sort((a,b)=>b.length-a.length).join('|'),'g')
let current:Locale='zh-CN'
export function locale(){return current}
export function subscribe(fn:()=>void){listeners.add(fn);return ()=>{listeners.delete(fn)}}
export function setLocale(next:Locale,persist=true){
 current=readLocale(next)
 if(typeof document!=='undefined'){
  document.documentElement.lang=current
  document.title=current==='en'?'Northline / Tactical Map':'Northline / 战术地图'
  if(persist)try{preferencesStore.setItem(localeKey,current)}catch{}
 }
 listeners.forEach(fn=>fn())
}
if(typeof window!=='undefined'){
 setLocale(preferredLocale(preferencesStore),false)
 window.addEventListener('storage',e=>{if(e.key===localeKey)setLocale(readLocale(e.newValue),false)})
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
