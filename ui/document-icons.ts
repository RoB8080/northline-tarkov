import {documentFit,documentTileSize} from './icon-layout'
import {useEffect,useState} from 'react'
import {desktop} from './wiki'
import {mapSprite} from './sprites'

const pending=new Map<string,Promise<void>>()
const loaded=new Map<string,{tile:HTMLCanvasElement;url:string}>()
export const documentTile=(id?:string)=>id&&loaded.get(id)?.tile||mapSprite('loose')
export const documentURL=(id:string)=>loaded.get(id)?.url||'./tarkov-icons/loose_loot.png'

// Tight alpha crop, then a circular dilation at three times the map display resolution.
function outline(image:ImageBitmap){
 const src=document.createElement('canvas')
 src.width=image.width;src.height=image.height
 const input=src.getContext('2d')!
 input.drawImage(image,0,0)
 const {width:w,height:h}=src
 const rgba=input.getImageData(0,0,w,h).data
 let l=w,t=h,r=-1,b=-1
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  if(rgba[(y*w+x)*4+3]<32)continue
  l=Math.min(l,x);t=Math.min(t,y);r=Math.max(r,x);b=Math.max(b,y)
 }
 if(r<l||b<t||l===0&&t===0&&r===w-1&&b===h-1&&rgba[3]===255)throw Error()
 const tile=document.createElement('canvas')
 tile.width=tile.height=documentTileSize
 const ctx=tile.getContext('2d')!
 const sw=r-l+1,sh=b-t+1,fit=documentFit(sw,sh)
 function draw(){ctx.drawImage(src,l,t,sw,sh,...fit)}
 ctx.imageSmoothingQuality='high'
 draw()
 const size=documentTileSize
 const mask=ctx.getImageData(0,0,size,size).data
 const rim=ctx.createImageData(size,size)
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const n=4*(size*y+x)
  if(mask[n+3]<96)continue
  for(let dy=-5;dy<=5;dy++)for(let dx=-5;dx<=5;dx++){
   const distance=Math.sqrt(dx*dx+dy*dy)
   if(distance>5)continue
   const j=n+4*(dy*size+dx)
   const tone=Math.round(29+226*Math.min(1,Math.max(0,3.8-distance)))
   const alpha=Math.round(255*Math.min(1,Math.max(0,5-distance)))
   if(alpha>rim.data[j+3]||tone>rim.data[j]){
    rim.data[j]=rim.data[j+1]=rim.data[j+2]=tone;rim.data[j+3]=alpha
   }
  }
 }
 ctx.putImageData(rim,0,0);draw()
 return tile
}
async function load(id:string){
 const core=desktop()
 let blob:Blob
 if(core)blob=new Blob([await core.invoke<ArrayBuffer>('document_icon',{id})],{type:'image/webp'})
 else{
  const url=import.meta.env.DEV?'/__dev/document-icon/'+id:'https://assets.tarkov.dev/'+id+'-base-image.webp?v=1400'
  const res=await fetch(url,{credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(7500)})
  if(!res.ok)throw Error()
  blob=await res.blob()
 }
 const image=await createImageBitmap(blob)
 try{
  const tile=outline(image)
  loaded.set(id,{tile,url:tile.toDataURL()})
 }finally{image.close()}
}
export function useDocumentIcons(ids:string[]){
 const [version,bump]=useState(0)
 const key=ids.join(',')
 useEffect(()=>{
  let active=true
  for(const id of key.split(',')){
   if(!id||loaded.has(id))continue
   if(!pending.has(id))pending.set(id,load(id).catch(()=>{}).finally(()=>pending.delete(id)))
   pending.get(id)!.then(()=>{if(active&&loaded.has(id))bump(n=>n+1)})
  }
  return ()=>{active=false}
 },[key])
 return version
}
