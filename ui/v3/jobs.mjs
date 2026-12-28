import {meshInput} from './model.mjs'

// Bound both concurrency and the number of detached copies in flight.
// One pool per loading scene or section cache. A map change owns its own queue.
export function meshJobs(create=()=>new Worker(new URL('./mesh-worker.mjs',import.meta.url),{type:'module'})){
 const limit=Math.max(1,Math.min(4,(globalThis.navigator?.hardwareConcurrency??4)-2))
 const queue=[],workers=[]
 let closed=false,idle
 function cancel(){
  clearTimeout(idle)
  for(const slot of workers){
   slot.worker.terminate()
   slot.job?.reject(Error('Cancelled geometry job'))
  }
  workers.length=0
  for(const task of queue)task.reject(Error('Cancelled geometry job'))
  queue.length=0
 }
 function dispatch(){
  clearTimeout(idle)
  while(queue.length){
   let slot=workers.find(w=>!w.job)
   if(!slot){
    if(workers.length>=limit)return
    slot={worker:create()}
    workers.push(slot)
    slot.worker.onmessage=({data})=>{
     if(!workers.includes(slot))return
     slot.job.resolve(data)
     slot.job=null
     try{dispatch()}catch{cancel()}
    }
    slot.worker.onerror=slot.worker.onmessageerror=e=>{
     e.preventDefault()
     if(workers.includes(slot))cancel()
    }
   }
   const task=slot.job=queue.shift()
   const {entries,transfer}=meshInput(task.rows,task.cut)
   slot.worker.postMessage({entries,cut:task.cut},transfer)
  }
  if(!workers.some(w=>w.job))idle=setTimeout(cancel,15000)
 }
 return {cancel,close(){closed=true;cancel()},run(rows,cut){
  return new Promise((resolve,reject)=>{
   if(closed)return reject(Error('Geometry jobs closed'))
   queue.push({rows,cut,resolve,reject})
   try{dispatch()}catch{cancel()}
  })
 }}
}
