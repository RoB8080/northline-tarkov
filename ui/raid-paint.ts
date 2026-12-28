import type {RaidMarks,XYZ} from './raid-marks'
import {spotKey} from './raid-marks'
import type {Hit} from './overlay'
import type {board} from './scene'
import type {Layer,estimate} from './btr'
import {formatTime} from './raid-clock'
import {locale,uiText} from './i18n'

type XY=number[]
function dot(c:CanvasRenderingContext2D,[x,y]:XY,r:number,color:string,fill=false){
 c.beginPath();c.arc(x,y,r,0,2*Math.PI);c.strokeStyle=color;c.fillStyle=color
 if(fill)c.fill();else c.stroke()
}
function line(c:CanvasRenderingContext2D,a:XY,b:XY,color:string){
 c.beginPath();c.moveTo(a[0],a[1]);c.lineTo(b[0],b[1]);c.strokeStyle=color;c.stroke()
}
function pill(c:CanvasRenderingContext2D,at:XY,text:string,color:string,signal=0,compact=false){
 const [x,y]=at
 c.save();c.font=compact?'600 10px system-ui':'600 12px system-ui';c.textAlign='center';c.textBaseline='middle';c.lineWidth=1
 const w=c.measureText(text).width+(compact?10:signal?34:16),r=compact?9:12
 c.fillStyle='#141618f7';c.strokeStyle=color
 c.beginPath();c.roundRect(x-w/2,y-r,w,r*2,compact?4:6);c.fill();c.stroke()
 c.fillStyle='#f2efea';c.fillText(text,x+(signal?6:0),y)
 if(signal){c.globalAlpha=signal;dot(c,[x-w/2+11,y],3,color,true)}
 c.restore()
}
export function paintVehicle(c:CanvasRenderingContext2D,p:XY,pose:NonNullable<ReturnType<typeof estimate>>,layer:Layer,now:number){
 const [x,y]=p,en=locale()==='en'
 const color=pose.stale||pose.waiting&&pose.departIn<=15?'#d99b4e':pose.waiting?'#6fa876':'#d4af6a'
 const stop=layer.data.stops.find(s=>s.id===pose.to)
 let name=(en&&stop?.english)||uiText(stop?.name??'')
 c.save();c.font='600 12px system-ui'
 const original=name
 while(name.length&&c.measureText(name).width>84)name=name.slice(0,-1)
 if(name!==original)name+='…'
 const label=pose.stale?(en?'Recalibrate':'待重校'):pose.waiting?(en?'Stop ':'停靠 ')+formatTime(pose.departIn):'→ '+name+' '+formatTime(pose.arrival)
 c.lineWidth=1;line(c,[x,y],[x,y-11],color)
 pill(c,[x,y-23],'BTR  '+label,color,pose.waiting&&!matchMedia('(prefers-reduced-motion: reduce)').matches ? .83+.16*Math.cos(now*.003):1)
 c.restore()
}
export function paintRaid(c:CanvasRenderingContext2D,b:ReturnType<typeof board>,m:RaidMarks,hits:Hit[]){
 const gold='#d4af6a',screen=(p:XYZ)=>b.project(p.x,p.y,p.z)
 c.save();c.lineWidth=2
 if(m.spawn){
  const a=m.spawn,p=screen(a)
  c.save();c.beginPath()
  for(let i=0;i<=80;i++){
   const x=a.x+250*Math.cos(Math.PI*i/40),z=a.z+250*Math.sin(Math.PI*i/40)
   const [u,v]=b.project(x,b.surfaceY(1,x,z),z)
   if(i)c.lineTo(u,v);else c.moveTo(u,v)
  }
  c.strokeStyle='#d4af6a90';c.lineWidth=1;c.stroke();c.restore()
  const labels:{x:number;y:number;d:number;color:string}[]=[]
  for(const {anchor:h,sx,sy} of hits){
   if(!h||!/^spawn-(pmc|scav)$/.test(h.type))continue
   const d=Math.hypot(a.x-h.x,a.z-h.z)
   if(d>250)continue
   const color=d===0?gold:d<150?'#ef7063':'#e3a44c'
   dot(c,[sx,sy],14,color)
   if(d<.1)continue
   c.setLineDash([4,5]);line(c,p,[sx,sy],color);c.setLineDash([])
   labels.push({x:sx*.68+p[0]*.32,y:sy*.68+p[1]*.32,d,color})
  }
  // Shortest distances get the first clear slot. Draw text above all connectors.
  const placed:XY[]=[]
  for(const {x,y,d,color} of labels.sort((a,b)=>a.d-b.d)){
   let v=y
   for(let i=1;placed.some(([u,w])=>Math.abs(u-x)<49&&Math.abs(w-v)<21);i++)
    v=y+(i%2?1:-1)*Math.ceil(i/2)*21
   if(v!==y)line(c,[x,y],[x,v],color)
   placed.push([x,v])
   pill(c,[x,v],Math.round(d)+' m',color,0,true)
  }
 }
 for(const {anchor:a,sx,sy} of hits)if(a?.badge){
  if(spotKey(a)===m.exit)dot(c,[sx,sy],17,'#4ade80')
  if(m.excluded.includes(spotKey(a)))line(c,[sx-13,sy+13],[sx+13,sy-13],'#d4625a')
 }
 if(m.measure){
  const {start,end}=m.measure,p=screen(start)
  dot(c,p,5,gold,true)
  if(end){
   const q=screen(end),dy=end.y-start.y
   const d=Math.hypot(end.x-start.x,end.z-start.z,dy)
   c.lineWidth=4;line(c,p,q,'#121416aa');c.lineWidth=2;line(c,p,q,gold);dot(c,q,5,gold,true)
   pill(c,[(p[0]+q[0])/2,(p[1]+q[1])/2],d.toFixed(1)+' m   ΔY '+(dy>=0?'+':'')+dy.toFixed(1)+' m',gold)
  }
 }
 c.restore()
}
