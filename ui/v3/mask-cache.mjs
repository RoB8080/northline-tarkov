import * as T from 'three'
import {maskField} from './mask-field.mjs'
import {maskTexture,rasterMask} from './terrain.mjs'

// Each native scene owns its cache. Level identity includes the pack revision,
// building, floor and prepared geometry. Never share textures between renderers.
export function focusCache(capacity=8){
 const textures=new Map()
 return {
  has:l=>textures.has(l),
  get(l,build,pinned){
   const texture=textures.get(l)??build()
   textures.delete(l)
   textures.set(l,texture)
   if(textures.size>capacity){
    const keys=textures.keys()
    let oldest=keys.next().value
    if(oldest===pinned)oldest=keys.next().value
    textures.get(oldest).dispose()
    textures.delete(oldest)
   }
   return texture
  },
  dispose(){
   for(const t of textures.values())t.dispose()
   textures.clear()
  }
 }
}

const tileSize=count=>Math.min(768,Math.floor(4096/Math.ceil(Math.sqrt(count))))

// A scene retains one atlas. Empty selections disable the shader loop without
// invalidating either the texture or rows 3/4 of the storey lookup table.
export function apertureAtlas(records,width,raster){
 let tiles=new Map(),texture
 function select(rows,trace){
  if(!rows.length)return null
  if(texture&&rows.length===tiles.size&&rows.every(({l},j)=>tiles.get(l)?.slot===j)){
   for(const row of rows)row.opening=tiles.get(row.l).opening
   return texture
  }
  const start=trace&&performance.now()
  const n=Math.ceil(Math.sqrt(rows.length)),side=tileSize(rows.length)
  const channels=rows.some(a=>(a.shape??a.b).footprint.some(p=>p.length>1))?2:1
  const size=side*n,pixels=new Uint8Array(size*size*channels).fill(255)
  const next=new Map()
  let built=0
  rows.forEach((row,j)=>{
   const {l}=row
   let tile=tiles.get(l)
   if(!tile||tile.side!==side){
    const spec=raster(row,side)
    tile=makeTile(spec,maskField(spec.sample),side)
    built++
   }
   tile.slot=j
   next.set(l,tile)
   row.opening=tile.opening
   const {width:w,height:h,field}=tile
   const x=(j%n)*side+1,y=Math.floor(j/n)*side+1
   for(let r=0;r<h;r++){
    const start=(y+r)*size+x
    if(channels===1)pixels.set(field.subarray(r*w,r*w+w),start)
    else for(let k=0;k<w;k++){
     pixels[(start+k)*2]=field[r*w+k]
     pixels[(start+k)*2+1]=tile.islands?.[r*w+k]??0
    }
   }
   records.set(tile.region,4*(3*width+j))
   records.set([x,y,w,h],4*(4*width+j))
  })
  tiles=next
  texture?.dispose()
  texture=new T.DataTexture(pixels,size,size,channels===2?T.RGFormat:T.RedFormat)
  texture.magFilter=texture.minFilter=T.LinearFilter
  texture.needsUpdate=true
  trace?.('apertureBuild',start,built+'/'+rows.length)
  return texture
 }
 function makeTile({opening,region,width,height},result,side){
  return {opening,region,width,height,...result,side}
 }
 return {select,
  prime(row,side,spec,result){
   if(!texture)tiles.set(row.l,makeTile(spec,result,side))
  },
  dispose(){texture?.dispose();texture=null;tiles.clear()}
 }
}

// Speculation never controls the visible cut. Project on the same canvas and
// geometry as a synchronous miss, then run the exact distance transform off-thread.
// Only one raster is in flight. Keep the original mask for opening.contains().
export function sceneMasks(records,width,structures,spawn=()=>new Worker(new URL('./mask-worker.mjs',import.meta.url),{type:'module'})){
 const focus=focusCache()
 const raster=({b,l,i},side)=>rasterMask(b,side?{...l,index:i}:l,structures(b.id),side?side-2:undefined)
 const atlas=apertureAtlas(records,width,raster)
 let worker,idle,expiry,flight,current,closed=false,activated=false
 const queue=[]
 function retire(){
  clearTimeout(expiry)
  worker?.terminate()
  worker=undefined
 }
 function cancel(){
  closed=true
  queue.length=0
  if(idle!=null)cancelIdleCallback(idle)
  retire()
  flight=current=undefined
 }
 function schedule(){
  if(closed||flight||idle!=null||!queue.length||typeof requestIdleCallback!=='function')return
  idle=requestIdleCallback(()=>{
   idle=undefined
   const task=queue.shift()
   if(!task||closed)return
   const {row,side}=task
   if(!side&&focus.has(row.l))return schedule()
   try{
    clearTimeout(expiry)
    worker??=spawn()
    worker.onerror=e=>{e.preventDefault();cancel()}
    const spec=raster(row,side)
    flight=task
    worker.onmessage=({data})=>{
     if(closed||flight!==task)return
     worker.onmessage=null
     flight=undefined
     if(side)atlas.prime(row,side,spec,data)
     else if(!focus.has(row.l))focus.get(row.l,()=>maskTexture(spec,data),current)
     expiry=setTimeout(retire,10000)
     schedule()
    }
    worker.postMessage(spec.sample)
   }catch{cancel()}
  })
 }
 return {
  warm(rows){
   if(closed||activated)return
   for(const row of rows)queue.push({row,side:tileSize(rows.length)})
   schedule()
  },
  hint(row){
   if(closed||focus.has(row.l)||flight?.row.l===row.l)return
   const prev=queue.findIndex(a=>!a.side)
   if(prev>=0)queue.splice(prev,1)
   queue.unshift({row})
   schedule()
  },
  apertures(rows,trace){
   if(rows.length&&!activated){
    activated=true
    for(let j=queue.length-1;j>=0;j--)if(queue[j].side)queue.splice(j,1)
   }
   return atlas.select(rows,trace)
  },
  focus(row,trace){
   current=row.l
   const start=trace&&performance.now()
   const hit=focus.has(row.l)
   const texture=focus.get(row.l,()=>{
    const spec=raster(row)
    return maskTexture(spec,maskField(spec.sample))
   })
   trace?.('focusMask',start,hit?'hit':'miss')
   return texture
  },
  dispose(){cancel();atlas.dispose();focus.dispose()}
 }
}
