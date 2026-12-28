import {meshTask} from './model.mjs'

self.onmessage=({data})=>{
 const result=meshTask(data)
 const buffers=Object.values(result).filter(ArrayBuffer.isView).map(v=>v.buffer)
 self.postMessage(result,buffers)
}
