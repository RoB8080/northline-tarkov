import {useEffect,useState,useSyncExternalStore} from 'react'
import {temporaryPins,setTemporary,observePins} from './temp-pins'
import type {Action,Menu} from './ObjectiveMenu'
import type {Goal} from './types'

export type XYZ={x:number;y:number;z:number}
export type Measuring={start:XYZ;end?:XYZ;fixed?:boolean}
export type RaidMarks={preview:string[];exit?:string;excluded:string[];spawn?:XYZ;priority:string[];hidden:string[];measure?:Measuring}
export const keyOf=(a:Pick<Action,'task'|'id'>)=>a.task+':'+a.id
export const spotKey=(p:{x:number;z:number})=>p.x+'/'+p.z
export const flip=(list:string[],key:string)=>list.includes(key)?list.filter(k=>k!==key):[...list,key]
const blank=():RaidMarks=>({preview:[],priority:[],hidden:[],excluded:[]})
export function useRaidMarks(map:string,scope:string,replay:boolean){
 const [marks,set]=useState(blank)
 const [menu,show]=useState<Menu>()
 const [focus,fly]=useState<Goal>()
 const [undo,offer]=useState<{label:string;run:()=>void}>()
 const pins=useSyncExternalStore(observePins,()=>temporaryPins(map))
 useEffect(()=>{if(!undo)return;const t=setTimeout(()=>offer(undefined),4800);return()=>clearTimeout(t)},[undo])
 useEffect(()=>{if(!replay){set(blank());offer(undefined);show(undefined);fly(undefined)}},[scope])
 const patch=(v:Partial<RaidMarks>)=>set(p=>({...p,...v}))
 const count=marks.preview.length+pins.length+marks.priority.length+marks.hidden.length+marks.excluded.length+Number(!!marks.exit)+Number(!!marks.spawn)+Number(!!marks.measure)
 function clear(label:string,restore:()=>void){
  set(blank());setTemporary(map,[])
  offer({label,run:()=>{set(marks);setTemporary(map,pins);restore()}})
 }
 function hide(a:Action,label:string){
  const k=keyOf(a)
  patch({hidden:[...marks.hidden,k],priority:marks.priority.filter(p=>p!==k)})
  offer({label,run:()=>set(m=>({...m,hidden:m.hidden.filter(i=>i!==k),priority:marks.priority.includes(k)?[...m.priority,k]:m.priority}))})
 }
 return {marks,patch,offer,undo,clear,hide,count,menu,show,focus,fly,map,pins}
}
export type RaidTools=ReturnType<typeof useRaidMarks>
