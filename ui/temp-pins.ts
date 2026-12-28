import type {Pin} from './qa-data'

export const colors=['#e1b964','#77c8ad','#82b5dc','#eb8170'] as const
export type TempPin=Pin&{color:typeof colors[number]}
const listeners=new Set<()=>void>()
export function observePins(fn:()=>void){listeners.add(fn);return ()=>{listeners.delete(fn)}}
const empty:TempPin[]=[]
const maps=new Map<string,TempPin[]>()
export function temporaryPins(map:string){return maps.get(map)??empty}
export function setTemporary(map:string,pins:TempPin[]){
 if(pins.some(p=>p.mapId!==map||!colors.includes(p.color)))throw Error('Invalid temporary pin')
 if(pins.length)maps.set(map,pins)
 else maps.delete(map)
 for(const fn of listeners)fn()
}

export function resetPins(){maps.clear();for(const fn of listeners)fn()}
