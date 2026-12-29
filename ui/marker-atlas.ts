// Paged DPR-native sprite cache. A fixed three-page budget bounds task text,
// portraits and counts even when the filters or map change repeatedly.
type Context=CanvasRenderingContext2D
type Tile={page:Page;x:number;y:number;width:number;height:number}
const side=1024
class Page {
 readonly ctx:Context
 keys:string[]=[]
 x=0
 y=0
 row=0
 constructor(){
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=side
  this.ctx=canvas.getContext('2d')!
 }
 reserve(width:number,height:number){
  if(this.x+width>side){this.y+=this.row;this.x=this.row=0}
  if(this.y+height>side)return false
  this.row=Math.max(this.row,height)
  return true
 }
}
class Atlas {
 readonly pages:Page[]=[]
 readonly tiles=new Map<string,Tile>()
 ratio=0
 allocate(key:string,width:number,height:number){
  let page=this.pages.at(-1)
  if(!page?.reserve(width,height)){
   if(this.pages.length===3){
    page=this.pages.shift()!
    for(const k of page.keys)this.tiles.delete(k)
    page.keys.length=0
    page.x=page.y=page.row=0
    page.ctx.clearRect(0,0,side,side)
   }else page=new Page()
   this.pages.push(page)
   page.reserve(width,height)
  }
  const tile={page,x:page.x,y:page.y,width,height}
  page.x+=width
  page.keys.push(key)
  this.tiles.set(key,tile)
  return tile
 }
}

let caches=new WeakMap<Context,Atlas>()
if(typeof document!=='undefined')document.fonts?.addEventListener('loadingdone',()=>{caches=new WeakMap()})
export function markerAtlas(ctx:Context,ratio:number){
 let atlas=caches.get(ctx)
 if(!atlas||atlas.ratio!==ratio){
  atlas=new Atlas()
  atlas.ratio=ratio
  caches.set(ctx,atlas)
 }
 return atlas
}

// One physical texel per output pixel. Snap only the blit, never the
// collision geometry or the camera projection. This also bounds the number
// of entries independently of OS scaling and subpixel camera motion.
export function stamp(ctx:Context,atlas:Atlas,variant:string,sx:number,sy:number,rx:number,ry:number,paint:(c:Context)=>void){
 const r=atlas.ratio,x=Math.round(sx*r),y=Math.round(sy*r)
 const w=Math.ceil(rx*r)+2,h=Math.ceil(ry*r)+2
 let tile=atlas.tiles.get(variant)
 if(!tile){
  if(2*w>side||2*h>side){
   ctx.save();ctx.translate(sx,sy);paint(ctx);ctx.restore()
   return
  }
  tile=atlas.allocate(variant,w*2,h*2)
  const c=tile.page.ctx
  c.save()
  c.beginPath();c.rect(tile.x,tile.y,tile.width,tile.height);c.clip()
  c.setTransform(r,0,0,r,tile.x+w,tile.y+h)
  c.textBaseline='middle';c.textAlign='center';c.font='bold 12px "Microsoft YaHei UI",sans-serif'
  paint(c)
  c.restore()
 }
 ctx.drawImage(tile.page.ctx.canvas,tile.x,tile.y,tile.width,tile.height,
  (x-w)/r,(y-h)/r,tile.width/r,tile.height/r)
}
