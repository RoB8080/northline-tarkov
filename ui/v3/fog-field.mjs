import {DataUtils} from 'three'
import {perimeter} from './rim.mjs'
import {fogOutline,protectSurvey} from './outline.mjs'
import {exteriorRing} from './play.mjs'

// The survey guard and half-float rounding are shared with the JS fallback.
export function halfField(field){
 const data=new Uint16Array(field.length)
 for(let i=0;i<data.length;i++)data[i]=DataUtils.toHalfFloat(field[i]/255)
 return data
}

export function fogField(extent,accelerate){
 const ring=exteriorRing(extent)
 const grid=perimeter([ring,fogOutline(extent)],null,accelerate)
 protectSurvey(grid,ring)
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

export async function prepareFog(extent,signal,make=()=>new Worker(new URL('./fog-worker.mjs',import.meta.url),{type:'module'})){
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
