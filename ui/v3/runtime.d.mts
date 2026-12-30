import type * as T from 'three'
import type {Frame} from '../ribbon'
import type {Site} from '../sections'
export type Spawn={type:string;x:number;y:number;z:number}
export function warmMap(key:string):void
export function clearMaps():void
export function warmFieldWorker():void
export function sceneKey(key:string):string|null
export function loadScene(key:string,signal?:AbortSignal,report?:import("../map-load").MapLoad["report"]):Promise<ArrayBuffer|null>
export function retire(binary:ArrayBuffer):void
export function prepared(binary:ArrayBuffer):{sites:Site[];plants:unknown[];play:{spawns:Spawn[];mines:[number,number,number][];hazards:import('../zones').Hazard[]}}|undefined
export function nativeScene(binary:ArrayBuffer,renderer:T.WebGLRenderer,overlay:T.Scene,invalidate:()=>void):{
 warmup(camera:T.Camera):(()=>boolean)|undefined
 preheat(cuts:ReadonlyMap<number,number>):void
 hintFocus(id:number,ordinal?:number):void
 readonly doors:{door:import('./door-frames.mjs').DoorFrame;top:number}[]
 setZones:(pieces:import('../zones').ZonePiece[])=>void
 readonly sectionPending:boolean
 readonly navStatus:string
 sites:Site[]
 roomTarget:(id:number,ordinal:number,x:number,z:number,range:number)=>number[]|undefined
 visible:(point:{x:number;z:number;y?:number|null;floor?:number;type?:string},cuts?:ReadonlyMap<number,number>)=>boolean
 surfaceY:(floor:number,x:number,z:number,y?:number)=>number
 height:(x:number,z:number,reference?:number)=>number
 groundCut:(x:number,z:number)=>boolean
 includes:(id:number,x:number,z:number)=>boolean
 setWinter:(value:boolean)=>void
 draw:(cam:T.PerspectiveCamera,target:T.Vector3,s:Frame,t:number,flags:string[],submit?:()=>void)=>void
 paint:(cam:T.PerspectiveCamera)=>void
 pick:(cam:T.PerspectiveCamera,u:number,v:number)=>{id:number;pos:T.Vector3;sealed?:boolean}|undefined
 dispose:()=>void
}|undefined
