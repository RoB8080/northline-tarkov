import {useSyncExternalStore} from 'react'
import {Sun,Snowflake} from 'lucide-react'
import {Button} from './components/ui/button'
import {useLocale} from './Language'

const key='northline.coating.v1'
function read(){try{return localStorage.getItem(key)==='winter'}catch{return false}}
let winter=read()
const changes=new Set<()=>void>()
function subscribe(fn:()=>void){
 changes.add(fn)
 const sync=(event:StorageEvent)=>{if(!event.key||event.key===key){winter=read();fn()}}
 window.addEventListener('storage',sync)
 return ()=>{changes.delete(fn);window.removeEventListener('storage',sync)}
}
export function useWinter(){return useSyncExternalStore(subscribe,()=>winter)}
function set(value:boolean){
 winter=value
 try{localStorage.setItem(key,value?'winter':'summer')}catch{}
 for(const fn of changes)fn()
}
export function Coating({settings=false}){
 const ice=useWinter(),en=useLocale()==='en'
 const title=ice?(en?'Summer':'夏季涂装'):(en?'Winter snow':'冬季雪景')
 if(settings)return <div className="coatSetting">{en?'Map palette':'地图涂装'}<span>
  <Button aria-pressed={!ice} onClick={()=>set(false)}>{en?'Summer':'夏季'}</Button>
  <Button aria-pressed={ice} onClick={()=>set(true)}>{en?'Winter':'冬季'}</Button>
 </span></div>
 return <Button id="map-coating" title={title} aria-label={title} aria-pressed={ice} onClick={()=>set(!ice)}>{ice?<Snowflake/>:<Sun/>}</Button>
}
