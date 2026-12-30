import init from '../../wasm/field.wasm?init'
import {fogField,wasmScan} from './fog-field.mjs'

self.onmessage=async({data:extent})=>{
 let field
 try{
  const instance=await init()
  field=fogField(extent,wasmScan(instance.exports))
 }catch{
  // Restricted WebViews can disable WASM. Keep the same projection in JS.
  field=fogField(extent)
 }
 self.postMessage(field,[field.data.buffer])
}
