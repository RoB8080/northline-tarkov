import {useSyncExternalStore} from 'react'
import type {Clock} from './raid-clock'
import type {Position,State,Log,Goal} from './types'
import type {Filter} from './loot'
import type {Side} from './profile'
type Frame={doorKeys:import('./door-keys').Selection;map:string;state:State;log:Log;side:Side;clock:Clock|null;origin:number;sample?:{raid:string;point:Position;capturedAt?:number};live:boolean;filter:Filter;pois:string[];trail:boolean;routing:boolean;pin?:Goal}
type Core={invoke:(name:string,args:object)=>Promise<unknown>;Channel:new()=>{onmessage:(f:Frame)=>void}}
const host=window as Window&{__NORTHLINE_MINIMAP__?:boolean;__TAURI__?:{core:Core}}
export const floating=!!host.__NORTHLINE_MINIMAP__
const core=host.__TAURI__?.core
let last:Frame|undefined
const listeners=new Set<()=>void>()
function subscribe(cb:()=>void){listeners.add(cb);return ()=>{listeners.delete(cb)}}
export function useMirror(){return useSyncExternalStore(subscribe,()=>last)}
if(floating&&core?.Channel){
 const sink=new core.Channel()
 sink.onmessage=f=>{
  const diff=f.origin-performance.timeOrigin
  const clock=f.clock?{...f.clock,base:f.clock.base+diff,end:f.clock.end+diff}:null
  last={...f,clock}
  listeners.forEach(fn=>fn())
 }
 void core.invoke('listen_map',{sink})
}
let snapshot:Omit<Frame,'origin'>|undefined
export function forwardPaused(next:Pick<Frame,'map'|'side'|'state'|'log'|'clock'|'sample'|'live'>){
 if(floating)return
 publish({doorKeys:null,filter:{enabled:[],query:'',highlight:false,pins:[]},pois:[],trail:false,routing:false,...snapshot,
  ...(snapshot?.map!==next.map?{doorKeys:null,pin:undefined}:{}),...next})
}
export function publish(frame:Omit<Frame,'origin'>){
 snapshot=frame
 if(!floating&&core?.Channel)void core.invoke('publish_map',{frame:{...frame,origin:performance.timeOrigin}})
}
