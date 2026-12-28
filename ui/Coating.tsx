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
export function Coating(){
 const ice=useWinter(),en=useLocale()==='en'
 return <div className="seg seasons">
  <Button aria-pressed={!ice} onClick={()=>set(false)}><Sun/>{en?'Summer':'夏季'}</Button>
  <Button id="map-coating" aria-pressed={ice} onClick={()=>set(true)}><Snowflake/>{en?'Winter':'冬季'}</Button>
 </div>
}
