import type {WebGLRenderer} from 'three'
import {camera,frame,FrameRing,splitStages,stats,type Action,type Camera,type Capture} from './trace.ts'

export let active:Monitor|undefined
const maxEvents=4096
export const defaults={enabled:false,hud:true,pill:false,limit:60}
export type Preferences=typeof defaults
export function preferences(raw:string|null):Preferences{
 try{
  const p=JSON.parse(raw||'{}')
  return {enabled:p.enabled===true,hud:p.hud!==false,pill:p.pill===true,limit:[15,30,60].includes(p.limit)?p.limit:60}
 }catch{return {...defaults}}
}
const clock=()=>performance.now()
export function attach(m:Monitor){
 active=m
 const pulse=(t:number)=>{m.advance(t);raf=requestAnimationFrame(pulse)}
 let raf=requestAnimationFrame(pulse)
 let observer:PerformanceObserver|undefined
 if(typeof PerformanceObserver!=='undefined'&&PerformanceObserver.supportedEntryTypes?.includes('longtask')){
  observer=new PerformanceObserver(list=>m.tasks(list.getEntries()))
  observer.observe({entryTypes:['longtask']})
  m.drain=()=>m.tasks(observer!.takeRecords())
 }
 return ()=>{
  active=undefined
  cancelAnimationFrame(raf)
  observer?.disconnect()
  m.drain=undefined
  clearTimeout(m.timer)
 }
}
type Running={frames:FrameRing;events:Action[];start:number;stamp:number;map:string;startCamera:Camera;
 viewport:number[];dpr:number;droppedEvents:number}
export class Monitor{
 live=new FrameRing(2048)
 pending=frame()
 latest=frame()
 running?:Running
 lastDraw=-Infinity
 private lastHeap=-Infinity
 private prev=-1
 private tasksAt=new Float64Array(256)
 private taskIndex=0
 private webgl?:WebGLRenderer
 private gpu=''
 private lastLayers?:string[]
 private anchor=camera()
 private lastMove=-Infinity
 timer?:number
 drain?:()=>void
 limit=60
 onStop?:(result:Capture)=>void
 context(map:string,page:string){
  const f=this.pending
  if(map!==f.map){
   this.event('map',map)
   f.map=map;f.building=0;f.floor=0;f.mode=''
   f.geometries=0;f.textures=0
   Object.assign(f.camera,camera())
   this.latest=frame();this.anchor=camera();this.lastLayers=undefined
   this.lastDraw=-Infinity
   this.webgl=undefined
  }
  if(page!==f.page)this.event('tab',page)
  this.pending.page=page
 }
 event(name:string,detail='',time=clock(),duration?:number){
  const r=this.running
  if(!r||time<r.start)return
  if(r.events.length>=maxEvents){r.droppedEvents++;return}
  r.events.push({ts:time-r.start,name,detail:detail.slice(0,128),duration})
 }
 tasks(entries:PerformanceEntry[]){
  for(const e of entries){
   this.tasksAt[this.taskIndex++%this.tasksAt.length]=e.startTime
   this.event('longtask','',e.startTime,e.duration)
  }
 }
 private readGpu(){
  if(!this.webgl||this.gpu)return
  try{
   const gl=this.webgl.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info')
   this.gpu=String(gl.getParameter(ext?.UNMASKED_RENDERER_WEBGL??gl.RENDERER)||'')
  }catch{/* Renderer disclosure may be disabled. */}
 }
 begin(limit:number){
  if(this.running)return
  this.limit=limit
  this.readGpu()
  const now=clock()
  this.lastMove=-Infinity
  this.running={frames:new FrameRing(16384),events:[],start:now,stamp:Date.now(),map:this.pending.map,
   startCamera:{...this.pending.camera},viewport:[innerWidth,innerHeight],dpr:devicePixelRatio,droppedEvents:0}
  this.anchor={...this.pending.camera}
  this.timer=window.setTimeout(()=>this.stop('timeout'),limit*1000)
 }
 stop(reason='manual'){
  const r=this.running
  if(!r)return
  clearTimeout(this.timer)
  this.drain?.()
  this.running=undefined
  const end=Math.min(clock(),r.start+this.limit*1000)
  const {start,frames:ring,...header}=r,frames=ring.values()
  splitStages(frames)
  const durationMs=end-start
  header.events=header.events.filter(e=>e.ts<=durationMs)
  const trace={...header,durationMs,frames,gpu:this.gpu||'Unavailable',endCamera:{...this.pending.camera},
   summary:stats(frames),version:typeof __APP_VERSION__==='string'?__APP_VERSION__:'test',reason}
  this.onStop?.(trace)
  return trace
 }
 // The monitor's heartbeat observes display cadence without invalidating the on-demand renderer.
 // The render loop may run first in the same RAF, so only roll the ring once per timestamp.
 advance(t:number){
  if(t<=this.prev)return
  const f=this.pending,r=this.running
  if(this.prev>=0){
   f.ts=this.prev;f.frameMs=t-this.prev
   if(t-this.lastHeap>=250){
    this.lastHeap=t
    const bytes=(performance as Performance&{memory?:{usedJSHeapSize:number}}).memory?.usedJSHeapSize
    f.heapMB=bytes==null?null:Math.round(bytes/1048576*10)/10
   }
   this.live.push(f)
   if(r&&this.prev>=r.start&&t<=r.start+this.limit*1000){
    f.ts=this.prev-r.start
    r.frames.push(f)
    if(r.frames.length===r.frames.slots.length)this.stop('capacity')
   }
  }
  this.prev=t
  f.phase.fill(0);f.offset.fill(0)
  f.drawn=false;f.drawCalls=0;f.triangles=0
 }
 mark(index:number,start:number,end=clock()){
  if(!this.running||this.prev<0)return
  const f=this.pending,lo=Math.max(start,this.prev)
  if(index===4&&f.phase[index]>0){
   const prior=this.prev+f.offset[index]
   f.offset[index]=Math.min(prior,lo)-this.prev
   f.phase[index]=Math.max(prior+f.phase[index],end)-this.prev-f.offset[index]
  }else{
   f.offset[index]=lo-this.prev;f.phase[index]=Math.max(0,end-lo)
  }
 }
 submitAt=0
 submit=Object.assign(()=>{this.submitAt=clock()},{
  timing:(name:string,start:number,detail='')=>this.event(name,detail,start,clock()-start)
 })
 draw(renderer:WebGLRenderer,v:Camera,mode:string,floor:number,bid:number,layers:string[]){
  this.webgl=renderer
  const f=this.pending,{render,memory}=renderer.info
  if(this.running){
   this.readGpu()
   if(f.floor!==floor||f.mode!==mode||f.building!==bid)this.event('section',mode+' / '+bid+' / '+floor)
   if(this.lastLayers!==layers&&this.lastLayers){
    for(const s of layers)if(!this.lastLayers.includes(s))this.event('layer','+ '+s)
    for(const s of this.lastLayers)if(!layers.includes(s))this.event('layer','- '+s)
   }
   const a=this.anchor,now=clock()
   if(now-this.lastMove>=180){
    const zoom=Math.abs(v.range-a.range)>Math.max(2,a.range*.12)
    const pan=Math.hypot(v.x-a.x,v.z-a.z)>Math.max(2,v.range*.08)
    if(zoom||pan){
     this.event(zoom?'zoom':'pan',[v.x,v.z,v.range].map(n=>n.toFixed(1)).join(', '))
     this.lastMove=now
     a.x=v.x;a.z=v.z;a.range=v.range
    }
   }
  }
  this.lastLayers=layers
  f.mode=mode;f.floor=floor;f.building=bid;f.drawn=true
  const c=f.camera
  c.x=v.x;c.z=v.z;c.range=v.range;c.pitch=v.pitch;c.yaw=v.yaw
  f.drawCalls=render.calls;f.triangles=render.triangles
  f.geometries=memory.geometries;f.textures=memory.textures
  f.width=renderer.domElement.width;f.height=renderer.domElement.height;f.pixelRatio=renderer.getPixelRatio()
  this.lastDraw=clock()
  Object.assign(this.latest,f)
 }
 sample(now=clock()){
  const wave:number[]=[]
  let slow=0,long=0,n=0,ms=0
  for(let i=this.live.length-1;i>=0;i--){
   const f=this.live.at(i)
   if(f.ts<now-5000)break
   if(f.frameMs>33.300001)slow++
   if(f.ts>=now-1000){n++;ms+=f.frameMs}
   if(wave.length<100)wave.push(f.frameMs)
  }
  for(let j=0;j<Math.min(this.tasksAt.length,this.taskIndex);j++)if(this.tasksAt[j]>=now-5000)long++
  return {wave:wave.reverse(),slow,long,fps:ms?1000*n/ms:0,ms:n?ms/n:0,
   seconds:this.running?(now-this.running.start)/1000:0,idle:now-this.lastDraw>600}
 }
}
declare const __APP_VERSION__:string
