import type {Message,Reply} from './types.ts'
import {router} from './atlas.ts'
let solve:ReturnType<typeof router>
self.onmessage=({data:{bundle,position,goals,seq}}:MessageEvent<Message>)=>{
 try{
  if(bundle)solve=router(bundle)
  postMessage({seq,result:solve(position,goals)} satisfies Reply)
 }catch(e){postMessage({seq,error:String(e)} satisfies Reply)}
}
