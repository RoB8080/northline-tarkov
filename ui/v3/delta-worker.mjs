import {expand} from './delta.mjs'

// Start inflation immediately. Only the inverse transform needs the
// prototype offsets from the independently verified metadata stream.
let ready
const layout=new Promise(resolve=>ready=resolve)
self.onmessage=async({data})=>{
 if(data.table){ready(data.table);return}
 try{
  const buffer=await expand(data,data.codec?layout:null)
  self.postMessage({buffer},[buffer])
 }catch(e){self.postMessage({error:e.message})}
}
