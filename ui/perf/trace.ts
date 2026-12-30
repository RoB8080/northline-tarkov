// Times are monotonic milliseconds until the Chrome event serialization boundary.
export const stages=['input/camera','scene/update','webgl.render','ui/overlay','ui/react'] as const
export type Stage=typeof stages[number]
export type Camera={x:number;z:number;range:number;yaw:number;pitch:number}
export const camera=():Camera=>({x:0,z:0,range:0,yaw:0,pitch:0})
export function frame(){
 return {ts:0,frameMs:0,map:'',page:'',mode:'',floor:0,building:0,drawn:false,drawCalls:0,triangles:0,
  geometries:0,textures:0,width:0,height:0,pixelRatio:1,heapMB:null as number|null,camera:camera(),
  phase:[0,0,0,0,0],offset:[0,0,0,0,0]}
}
export type Frame=ReturnType<typeof frame>
export class FrameRing{
 slots:Frame[]
 head=0
 length=0
 constructor(capacity:number){
  if(!(capacity>0))throw Error('Empty ring')
  this.slots=Array.from({length:capacity},frame)
 }
 push(f:Frame){
  const s=this.slots[this.head],cam=s.camera,p=s.phase,o=s.offset
  Object.assign(s,f)
  s.camera=Object.assign(cam,f.camera)
  s.phase=p;s.offset=o
  for(let i=0;i<stages.length;i++){p[i]=f.phase[i];o[i]=f.offset[i]}
  this.head=(this.head+1)%this.slots.length
  this.length=Math.min(this.length+1,this.slots.length)
 }
 at(i:number){
  if(!Number.isInteger(i)||i<0||i>=this.length)throw RangeError('Frame index')
  return this.slots[(this.head-this.length+i+this.slots.length)%this.slots.length]
 }
 values(){return Array.from({length:this.length},(_,i)=>this.at(i))}
}
export type Action={ts:number;name:string;detail:string;duration?:number}
// RAF timestamps can predate the callbacks by an entire refresh. Charge
// work crossing a vsync to each intersected frame, not just its caller.
export function splitStages(frames:Frame[]){
 for(let j=0;j<stages.length;j++){
  let from=0,to=0
  for(const f of frames){
   const start=f.ts+f.offset[j],end=start+f.phase[j],boundary=f.ts+f.frameMs
   const lo=Math.max(f.ts,from),hi=Math.min(boundary,to)
   const prev=Math.max(0,hi-lo)
   f.offset[j]=prev?lo-f.ts:Math.min(f.offset[j],f.frameMs)
   f.phase[j]=prev+Math.max(0,Math.min(boundary,end)-Math.max(start,hi))
   if(end>boundary&&end>start){
    from=to>=start?Math.min(from,start):start
    to=Math.max(to,end)
   }
  }
 }
}
export function stats(frames:Frame[]){
 const ranked=frames.map((_,i)=>i).sort((a,b)=>frames[b].frameMs-frames[a].frameMs)
 const n=ranked.length
 const percentile=(q:number)=>n?frames[ranked[n-Math.ceil(n*q)]].frameMs:0
 const count=(t:number)=>frames.reduce((s,f)=>s+Number(us(f.frameMs)>us(t)),0)
 return {frames:n,avgMs:n?frames.reduce((s,f)=>s+f.frameMs,0)/n:0,
  p50:percentile(.50),p95:percentile(.95),p99:percentile(.99),max:percentile(1),
  over16:count(16.7),over33:count(33.3),over50:count(50),slow:ranked.slice(0,10)}
}
export function actionsAt(f:Frame,events:Action[]){
 return events.filter(e=>e.ts<f.ts+f.frameMs&&(e.duration?e.ts+e.duration>f.ts:e.ts>=f.ts))
}
export type Capture={version:string;map:string;stamp:number;viewport:number[];dpr:number;gpu:string;
 startCamera:Camera;endCamera:Camera;durationMs:number;reason:string;frames:Frame[];events:Action[];
 droppedEvents:number;summary:ReturnType<typeof stats>}
export const fileName=(c:Capture)=>'northline-trace-'+(c.map.replace(/[^a-z0-9_-]/gi,'-').slice(0,64)||'map')+'-'+c.stamp+'.trace.json'
const us=(n:number)=>Math.round(1000*n)
export function encode(c:Capture){
 const {frames,events,summary,...meta}=c
 const traceEvents:object[]=[]
 function span(name:string,tid:number,t:number,d:number,args?:object){
  traceEvents.push({pid:1,tid,cat:'northline',ph:'X',name,ts:us(t),dur:Math.max(0,us(t+d)-us(t)),args})
 }
 for(const [i,name] of ['Frames','Main thread','React commits','Long tasks'].entries())
  traceEvents.push({ph:'M',name:'thread_name',pid:1,tid:i+1,ts:0,args:{name}})
 for(const [i,f] of frames.entries()){
  const {phase,offset,ts,frameMs,...snapshot}=f
  span('Frame',1,ts,frameMs,{index:i,frameMs,...snapshot})
  stages.forEach((name,j)=>{
   if(phase[j]>0)span(name,j===4?3:2,ts+offset[j],phase[j])
  })
  traceEvents.push({pid:1,tid:1,ph:'C',cat:'northline',name:'Renderer',ts:us(ts),
   args:{drawCalls:f.drawCalls,triangles:f.triangles,geometries:f.geometries,textures:f.textures}})
  if(f.heapMB!=null)traceEvents.push({pid:1,tid:1,ph:'C',cat:'northline',name:'JS heap',ts:us(ts),args:{MB:f.heapMB}})
 }
 for(const e of events){
  if(e.duration!=null)span(e.name,4,e.ts,e.duration)
  else traceEvents.push({pid:1,tid:2,ph:'i',s:'t',cat:'interaction',name:e.name,ts:us(e.ts),args:{detail:e.detail}})
 }
 return JSON.stringify({traceEvents,displayTimeUnit:'ms',northlineMeta:{...meta,
  timing:'RAF intervals and CPU submission in ms, trace timestamps in us. React render to layout may overlap.',
  stages,summary:{...summary,top10:summary.slow.map(index=>({index,...frames[index],events:actionsAt(frames[index],events)}))}}})
}
