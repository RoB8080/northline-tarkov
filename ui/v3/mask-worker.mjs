import {maskField} from './mask-field.mjs'

self.onmessage=({data})=>{
 const result=maskField(data)
 self.postMessage(result,result.islands?[result.field.buffer,result.islands.buffer]:[result.field.buffer])
}
