import {DataUtils} from 'three'
import {perimeter} from './rim.mjs'
import {fogOutline,protectSurvey} from './outline.mjs'

// The survey guard and half-float rounding are shared with the JS fallback.
export function halfField(field){
 const data=new Uint16Array(field.length)
 for(let i=0;i<data.length;i++)data[i]=DataUtils.toHalfFloat(field[i]/255)
 return data
}

export function fogField(extent,accelerate){
 const ring=extent.playable
 const rooms=extent.roomIslands??[]
 const grid=perimeter([ring,fogOutline(extent),...rooms],null,accelerate)
 protectSurvey(grid,ring)
 for(const room of rooms)protectSurvey(grid,room)
 const {box,w,h,step}=grid
 return {box:box.toArray(),w,h,step,data:halfField(grid.field)}
}

// One instance per worker. Allocate scratch beyond the module's static pages.
export function wasmScan({memory,scan}){
 return n=>{
  const ptr=memory.buffer.byteLength
  memory.grow(Math.ceil(n*4/65536))
  return {near:new Float32Array(memory.buffer,ptr,n),scan:scan.bind(null,ptr)}
 }
}

let spare,expiry
function createWorker(){
 return new Worker(new URL('./fog-worker.mjs',import.meta.url),{type:'module'})
}
function discard(){
 clearTimeout(expiry)
 spare?.terminate()
 spare=undefined
}
export function warmFieldWorker(){
 if(spare||typeof Worker!=='function')return
 try{
  const start=performance.now()
  spare=createWorker()
  performance.clearMeasures('nl:idle-worker')
  performance.measure('nl:idle-worker',{start})
  spare.onerror=e=>{e.preventDefault();discard()}
  expiry=setTimeout(discard,45000)
 }catch{discard()}
}
function acquire(){
 clearTimeout(expiry)
 const worker=spare??createWorker()
 spare=undefined
 return worker
}
export async function prepareFog(extent,signal,make=acquire){
 if(signal?.aborted)return
 let worker,stop
 try{
  worker=make()
  return await new Promise(resolve=>{
   stop=()=>resolve(undefined)
   signal?.addEventListener('abort',stop,{once:true})
   worker.onerror=worker.onmessageerror=e=>{e.preventDefault();stop()}
   worker.onmessage=({data})=>resolve(data)
   worker.postMessage(extent)
  })
 }catch{return undefined}
 finally{
  if(stop)signal?.removeEventListener('abort',stop)
  worker?.terminate()
 }
}
