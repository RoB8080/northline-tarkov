import {useSyncExternalStore} from 'react'
import {subscribe,locale,setLocale} from './i18n'
import './language.css'
export function useLocale(){return useSyncExternalStore(subscribe,locale)}
export function Language(){
 const en=useLocale()==='en'
 return <span className="settingLanguage" role="group" aria-label={en?'Language':'语言'}>
  {(['zh-CN','en'] as const).map(l=><button key={l} type="button" className="langToggle" aria-pressed={locale()===l} onClick={()=>setLocale(l)}>{l==='en'?'English':'简体中文'}</button>)}
 </span>
}
