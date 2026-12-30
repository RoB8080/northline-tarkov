import init from '../../wasm/field.wasm?init'
import {fogField,wasmScan} from './fog-field.mjs'

// A spare can link the tiny module before the next actual request.
const moduleReady=init().catch(()=>undefined)
self.onmessage=async({data:extent})=>{
 let field
 try{
  const instance=await moduleReady
  field=fogField(extent,instance&&wasmScan(instance.exports))
 }catch{
  // Restricted WebViews can disable WASM. Keep the same projection in JS.
  field=fogField(extent)
 }
 self.postMessage(field,[field.data.buffer])
}
