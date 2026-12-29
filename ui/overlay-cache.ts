type Box={sx:number;sy:number;w:number;h:number}

// Index the full footprint, including labels wider than a cell. Query padding
// is the largest gap used by each caller's exact collision / fade test.
export function hitGrid<T extends Box>(){
 const hits:T[]=[],near:T[]=[],seen:number[]=[]
 const buckets=new Map<number,number[]>()
 let stamp=0
 const cell=(x:number)=>Math.floor(x/64)
 function add(hit:T){
  const id=hits.push(hit)-1
  const {sx,sy,w,h}=hit
  if(!Number.isFinite(sx+sy+w+h))return
  const right=cell(sx+w),bottom=cell(sy+h)
  for(let y=cell(sy-h);y<=bottom;y++)for(let x=cell(sx-w);x<=right;x++){
   const key=y*65536+x
   const bucket=buckets.get(key)
   if(bucket)bucket.push(id)
   else buckets.set(key,[id])
  }
 }
 // Reused scratch space. Only boolean OR and minimum alpha consume this
 // unordered subset. Paint and pick order always come from the original hits.
 function nearby(sx:number,sy:number,w:number,h:number){
  near.length=0
  if(!Number.isFinite(sx+sy+w+h))return near
  stamp++
  const right=cell(sx+w),bottom=cell(sy+h)
  for(let y=cell(sy-h);y<=bottom;y++)for(let x=cell(sx-w);x<=right;x++){
   const bucket=buckets.get(y*65536+x)
   if(bucket)for(const id of bucket)if(seen[id]!==stamp){
    seen[id]=stamp
    near.push(hits[id])
   }
  }
  return near
 }
 return {hits,add,nearby}
}

let metrics=new WeakMap<CanvasRenderingContext2D,Map<string,TextMetrics>>()
if(typeof document!=='undefined')document.fonts?.addEventListener('loadingdone',()=>{metrics=new WeakMap()})
export function measure(ctx:CanvasRenderingContext2D,text:string){
 let cache=metrics.get(ctx)
 if(!cache)metrics.set(ctx,cache=new Map())
 const key=ctx.font+'\n'+text
 const cached=cache.get(key)
 if(cached)return cached
 const value=ctx.measureText(text)
 if(cache.size>=2048)cache.clear()
 cache.set(key,value)
 return value
}

const winterTiles=new WeakMap<HTMLCanvasElement,{ratio:number;size:number;tiles:Map<number,HTMLCanvasElement>}>()
export function winterIcon(ctx:CanvasRenderingContext2D,tile:HTMLCanvasElement,x:number,y:number,size:number,ratio:number){
 const px=x*ratio,py=y*ratio,left=Math.floor(px),top=Math.floor(py)
 const dx=px-left,dy=py-top
 const transform=ctx.getTransform()
 const shade='rgba(12,15,20,0.90)'
 // Keep the live path for animated transforms, translucent markers and
 // uncommon subpixel phases. Never resample or snap the original icon.
 if(ctx.globalAlpha!==1||ctx.filter!=='none'||transform.a!==ratio||transform.d!==ratio||
    transform.e||transform.f||transform.b||transform.c||!Number.isInteger(dx*4)||!Number.isInteger(dy*4)){
  ctx.save();ctx.shadowColor=shade;ctx.shadowBlur=3*ratio
  ctx.drawImage(tile,x,y,size,size);ctx.restore()
  return
 }
 let entry=winterTiles.get(tile)
 if(!entry||entry.ratio!==ratio||entry.size!==size){
  entry={ratio,size,tiles:new Map()}
  winterTiles.set(tile,entry)
 }
 const phase=dy*16+dx*4,pad=Math.ceil(9*ratio)
 let image=entry.tiles.get(phase)
 if(!image){
  image=document.createElement('canvas')
  image.width=image.height=Math.ceil(size*ratio)+2*pad+1
  const c=image.getContext('2d')!
  c.shadowColor=shade;c.shadowBlur=3*ratio
  c.drawImage(tile,pad+dx,pad+dy,size*ratio,size*ratio)
  entry.tiles.set(phase,image)
 }
 ctx.save();ctx.resetTransform();ctx.shadowBlur=0
 ctx.drawImage(image,left-pad,top-pad);ctx.restore()
}
