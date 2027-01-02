import {localeKey,preferredLocale,type Locale} from './locale.ts'
import {storage,hydrate} from './platform/preferences.ts'
import {mountShowcase} from './showcase.ts'

// Load only this preference on the static page, never the progress book.
const buttons=document.querySelectorAll<HTMLButtonElement>('#language button')
const download=document.querySelector<HTMLAnchorElement>('#download')!
const description=document.querySelector<HTMLMetaElement>('meta[name=description]')!
const chineseDescription=description.content
const host=document.querySelector<HTMLElement>('#showcase')
const showcase=host&&mountShowcase(host,true)
const copy=Array.from(document.querySelectorAll<HTMLElement>('[data-en]'),el=>({el,zh:Array.from(el.childNodes),en:el.dataset.en!}))
function translate(language:Locale){
 const en=language==='en'
 document.documentElement.lang=language
 showcase?.translate(en)
 description.content=en?'Northline — An open-source 3D tactical map and quest journal for Escape from Tarkov on Windows and the web.':chineseDescription
 for(const button of buttons)button.setAttribute('aria-pressed',String(button.value===language))
 for(const row of copy)row.el.replaceChildren(...(en?[row.en]:row.zh))
}
function restore(){translate(preferredLocale(storage))}
restore()
// Older web profiles may have saved only to IndexedDB.
void hydrate(localeKey).then(restore)
for(const button of buttons)button.onclick=()=>{
 const language=button.value==='en'?'en':'zh-CN'
 translate(language)
 try{storage.setItem(localeKey,language)}catch{/* Storage may be disabled */}
}
window.addEventListener('pageshow',event=>{if(event.persisted)restore()})
window.addEventListener('storage',event=>{if(event.key===localeKey)restore()})
download.onclick=async event=>{
 if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return
 event.preventDefault()
 try{
  const {openDownload}=await import('./home-download')
  openDownload(document.documentElement.lang==='en',download)
 }catch{location.assign(download.href)}
}
