import {useSyncExternalStore} from 'react'
import {subscribe,locale,setLocale} from './i18n'
import './language.css'
export function useLocale(){return useSyncExternalStore(subscribe,locale)}
export function Language(){
 const en=useLocale()==='en'
 return <button type="button" className="langToggle" aria-label={en?'Switch to Chinese':'切换到英文'} onClick={()=>setLocale(en?'zh-CN':'en')}>
  <span className={!en?'lit':''}>中</span> / <span className={en?'lit':''}>EN</span>
 </button>
}
