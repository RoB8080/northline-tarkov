import type {Message,Reply} from './types.ts'
import {router} from './atlas.ts'
import {loadRelief,reliefKey} from './relief.ts'

let solve:Promise<ReturnType<typeof router>>
self.onmessage=async({data:{bundle,position,goals,seq}}:MessageEvent<Message>)=>{
 try{
  if(bundle)solve=(async()=>{
   const data=bundle.data
   if(!data.relief&&reliefKey(data.key))data.relief=await loadRelief(data.key,self.location.origin+"/")
   return router(bundle)
  })()
  const run=await solve
  postMessage({seq,result:run(position,goals)} satisfies Reply)
 }catch(e){postMessage({seq,error:String(e)} satisfies Reply)}
}
