// CPU-only counter harness. No browser, GL context, network or rasterization.
// Timings include JS dispatch to the counter, not Skia. Do not gate on ms.
import fs from 'node:fs'
import zlib from 'node:zlib'
import {registerHooks} from 'node:module'
import {PerspectiveCamera,Vector3} from 'three'
import {ordinaryLoot} from '../ui/seasonal.ts'
import {doorLevel} from '../ui/door-keys.ts'
import {Slicer,spawnLevel} from '../ui/sections.ts'
import {LootLevels} from '../ui/loot-levels.ts'
import {LootMotion} from '../ui/loot-motion.ts'
import {sectionSites,playLayers} from '../ui/v3/play.mjs'
import {buildingIndex} from '../ui/v3/focus.mjs'
import {filterLoot,groups} from '../ui/loot.ts'
import {cameraAim} from '../ui/camera-plane.ts'

const read=f=>fs.readFileSync(f,'utf8')
const hooks=registerHooks({
 resolve(id,context,next){
  if(id==='./sprites')return next('data:text/javascript,const tile={};export function mapSprite(){return tile}')
  if(id==='./overlay-cache'&&context.parentURL.endsWith('/overlay.ts')){
   const url=new URL(id+'.ts',context.parentURL).href
   return next('data:text/javascript,'+encodeURIComponent(`
    export * from '${url}'
    import {hitGrid as grid} from '${url}'
    export function hitGrid(){
     const g=grid()
     return {...g,add(h){if(h.alpha===0)globalThis.overlayStats.zero++;g.add(h)}}
    }`))
  }
  if(/^\.\/[\w-]+$/.test(id)&&context.parentURL?.includes('/ui/'))id+='.ts'
  return next(id)
 }
})
const {paint}=await import('../ui/overlay.ts')
hooks.deregister()

const w=2560,h=1384,cam=new PerspectiveCamera(42,w/h,1,4000),vec=new Vector3()
let stats
function counter(canvas,offscreen=false){
 const stack=[]
 let filter='none'
 return {canvas,globalAlpha:1,shadowBlur:0,font:'',
  set filter(v){filter=v;if(v!=='none')stats[offscreen?'bakedFilter':'filter']++},
  get filter(){return filter},
  measureText(s){const width=s.length*(s[0]==='×'?7.2:12);return {width,actualBoundingBoxRight:width}},
  save(){if(!offscreen)stats.save++;stack.push(this.globalAlpha,filter,this.shadowBlur,this.font)},
  restore(){this.font=stack.pop();this.shadowBlur=stack.pop();filter=stack.pop();this.globalAlpha=stack.pop()},
  drawImage(){
   if(offscreen){stats.bakedImages++;return}
   stats.images++;if(this.shadowBlur>0)stats.blur++
  },
  fillText(){if(!offscreen)stats.text++},stroke(){},roundRect(){},fill(){},beginPath(){},arc(){},
  rect(){},clip(){},fillRect(){},strokeRect(){},clearRect(){},translate(){},scale(){},lineTo(){},
  moveTo(){},ellipse(){},resetTransform(){},setTransform(){},
  getTransform(){return {a:devicePixelRatio,d:devicePixelRatio,b:0,c:0,e:0,f:0}}
 }
}
function project(x,y,z){vec.set(-x,y,z).project(cam);if(vec.z>1||vec.z< -1)return [-1e5,-1e5];return [(vec.x+1)*w*.5,(1-vec.y)*h*.5]}
const engine={qa:{camera:cam},size:{x:w,y:h},measured:true,project,surfaceY(f,x,z,y){return Number.isFinite(y)?y:0},sites:[]}
const blocks=[{left:2260,right:2560,top:0,bottom:h},{left:0,right:340,top:0,bottom:80},{left:0,right:320,top:1200,bottom:h}]
function data(m){
 const id=m.split('-')[0],fd=fs.openSync('maps/'+id+'-v3.bin','r'),buf=Buffer.alloc(4096)
 fs.readSync(fd,buf,0,4096,0)
 let start=buf.indexOf(10)+1,b,sp
 for(const [key,size] of JSON.parse(buf.subarray(0,start-1)).index){
  if(['v3_meta.json','v3_play.json'].includes(key)){
   const bytes=Buffer.alloc(size);fs.readSync(fd,bytes,0,size,start)
   const value=JSON.parse(zlib.gunzipSync(bytes))
   if(key==='v3_meta.json')b=value.buildings;else sp=playLayers(value).spawns
  }
  start+=size
 }
 fs.closeSync(fd)
 const sites=engine.sites=sectionSites(buildingIndex(b,id).primary)
 const pos=p=>({...p,...spawnLevel(sites,p)})
 const map=JSON.parse(read('maps/'+m+'.json')),points=JSON.parse(read('maps/'+m+'.loot.json')).points
 const loot=filterLoot(ordinaryLoot(points),{query:'',enabled:Object.keys(groups),pins:[]},new Map()).map(pos)
 const slicer=new Slicer(sites)
 const locks=map.pois.filter(p=>p.type==='lock').map(p=>{
  const q=doorLevel(slicer,p)
  return {...pos(p),label:'',...(q?{bid:q.b.id,floor:q.ordinal}:{})}
 })
 const tasks=map.marks.map(pos).map(p=>({...p,type:'task',goal:p,label:p.name}))
 const anchors=[...sp.map(p=>({...pos(p),label:''})),...tasks,...locks]

 return {anchors,loot}
}
const avg=a=>a.reduce((s,v)=>s+v,0)/a.length
const round=x=>Number(x.toFixed(4))
export function benchmark(m,dpr=1.5,range=400,winter=false,n=48,fromOverview=false){
 const old={document:globalThis.document,devicePixelRatio:globalThis.devicePixelRatio,overlayStats:globalThis.overlayStats}
 try{
  globalThis.document={createElement(){return {getContext(){return counter(this,true)}}}}
  globalThis.devicePixelRatio=dpr
  const {anchors,loot}=data(m)
  const ctx=counter({}),motion=new LootMotion(),levels=new LootLevels()
  const [x,z]=m==='customs'?(range===180?[183,164]:[167,-41]):(range===180?[-117,-39]:[-18,118])
  const cuts=new Map(),rows=[]
  if(fromOverview)levels.select(loot,800,h,'D',1,null,20)
  let cold,signature=0
  for(let i=-16;i<n;i++){
   const t=(i+16)*16.67,v={x:x+range*.045*Math.sin(i*.043),z:z+range*.035*Math.cos(i*.052),range,yaw:Math.PI+i*.006,pitch:62}
   const {eye}=cameraAim(v,1,42)
   cam.position.set(-eye.x,eye.y,eye.z);cam.lookAt(-v.x,1,v.z);cam.updateMatrixWorld()
   stats=globalThis.overlayStats={filter:0,blur:0,save:0,zero:0,text:0,images:0,bakedFilter:0,bakedImages:0}
   const start=performance.now()
   const layout=paint(ctx,engine,anchors,loot,null,'D',1,20,blocks,motion,t,false,levels,range,null,false,winter,cuts)
   const result=layout.redraw(t)
   const ms=performance.now()-start
   if(i===-16)cold=round(layout.clusterMs)
   if(i>=0){
    rows.push({...stats,ms,hits:result.hits.length,clusters:layout.clusters})
    for(const p of result.hits)signature=(Math.imul(signature,31)+Math.round(3*p.sx)+Math.round(3*p.sy)*8192)|0
   }
  }
  const means=Object.fromEntries(Object.keys(rows[0]).map(k=>[k,round(avg(rows.map(o=>o[k])))]))
  const p95=round(rows.map(r=>r.ms).sort((a,b)=>a-b)[Math.ceil(.95*n)-1])
  return {m,dpr,range,winter,fromOverview,points:anchors.length+loot.length,cold,...means,p95,signature}
 }finally{
  for(const [k,v] of Object.entries(old))if(v===undefined)delete globalThis[k];else globalThis[k]=v
 }
}

if(import.meta.main){
 for(const m of ['customs','streets-of-tarkov']){
  console.log(JSON.stringify(benchmark(m,1.5,400,false,48,true)))
  for(const [ratio,range,ice] of [[1.5,400,false],[1,400,false],[1.5,180,false],[1.5,800,false],[1.5,400,true]]){
   console.log(JSON.stringify(benchmark(m,ratio,range,ice)))
  }
 }
}
