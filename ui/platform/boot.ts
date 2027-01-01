import {hydrate} from './storage'
import {browserFeed} from './browser-feed'
await hydrate()
await browserFeed.restore()
try{
 const language=sessionStorage.getItem('northline.entry.locale')
 if(language==='zh-CN'||language==='en'){
  const {setLocale}=await import('../i18n')
  setLocale(language)
  sessionStorage.removeItem('northline.entry.locale')
 }
}catch{/* Storage is optional. */}
await import('../main')
