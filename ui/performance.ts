import {Box3,Vector3} from 'three'

export const pixelRatio=(dpr:number,mini=false)=>Math.min(dpr,mini?1:1.5)

// No idle timer. Only a pending animation or a new invalidation can request a frame.
export function demandFrames(tick:(t:number)=>void,limited:()=>boolean,clock=window){
 let raf=0,timer=0,last=-Infinity,disposed=false
 const run=(t:number)=>{
  raf=0
  if(disposed)return
  const remaining=50-(t-last)
  if(limited()&&remaining>.1){
   timer=clock.setTimeout(()=>{timer=0;request()},Math.ceil(remaining))
   return
  }
  last=t;tick(t)
 }
 function request(){
  if(disposed||raf)return
  if(timer){
   if(limited())return
   clock.clearTimeout(timer);timer=0
  }
  raf=clock.requestAnimationFrame(run)
 }
 return {request,dispose(){disposed=true;clock.clearTimeout(timer);clock.cancelAnimationFrame(raf)}}
}

type Plane={normal:{x:number;y:number;z:number};constant:number}
export function intersects(b:Box3,planes:readonly Plane[]){
 for(let i=0;i<planes.length;i++){
  const {normal:{x,y,z},constant}=planes[i]
  if(x*(x>0?b.max.x:b.min.x)+y*(y>0?b.max.y:b.min.y)+z*(z>0?b.max.z:b.min.z)+constant<-.001)return false
 }
 return true
}

export type Projection={eye:Vector3;pixels:number}
export function detailVisible(center:Vector3,radius:number,view:Projection,shown:boolean){
 const threshold=shown?3:4
 // Sphere diameter in CSS pixels, with a 1 px hysteresis band.
 return center.distanceToSquared(view.eye)<=radius*radius*(1+(view.pixels/threshold)**2)
}
type BatchOptions={trim?:Float32Array;parts?:[number,string,string][];details?:Int32Array;faces?:boolean}
type Cell={box:Box3;visible:boolean}
type Run={start:number;end:number;box:Box3;cell:Cell;visible:boolean;center?:Vector3;radius:number;shown:boolean}

// Keep source order for painter layers. A grid cell owns runs of triangles,
// never clipped geometry. Cell bounds include every vertex and both wall poses.
export function clusterIndex(src:Uint32Array,positions:Float32Array,options:BatchOptions={}){
 const cells=new Map<string,Cell>(),runs:Run[]=[]
 const {trim,parts,details}=options
 const point=new Vector3()
 let part=0
 for(let start=0;start<src.length;){
  const box=new Box3()
  let end=Math.min(src.length,start+192),detail=false
  if(parts?.length){
   while(part+1<parts.length&&parts[part+1][0]*3<=start)part++
   end=part+1<parts.length?parts[part+1][0]*3:src.length
   detail=['rock','vehicle','prop'].includes(parts[part][1])
  }else if(details){
   const id=details[src[start]]
   detail=id!==0
   if(detail)end=src.length
   for(let i=start+3;i<end;i+=3)if(details[src[i]]!==id){end=i;break}
  }
  for(let i=start;i<end;i++){
   const v=src[i]
   point.fromArray(positions,v*3)
   box.expandByPoint(point)
   if(trim?.[v]){point.y-=trim[v];box.expandByPoint(point)}
  }
  box.getCenter(point)
  const key=Math.floor(point.x/128)+','+Math.floor(point.z/128)
  let cell=cells.get(key)
  if(!cell){cell={box:new Box3(),visible:true};cells.set(key,cell)}
  cell.box.union(box)
  runs.push({start,end,box,cell,visible:true,center:detail?point.clone():undefined,radius:detail?point.distanceTo(box.max):0,shown:true})
  start=end
 }
 const indices=src.slice()
 const faces=options.faces?new Uint32Array(src.length/3):undefined
 if(faces)for(let i=0;i<faces.length;i++)faces[i]=i
 return {indices,faces,update(planes:readonly Plane[],view?:Projection){
  let changed=false
  for(const c of cells.values())c.visible=intersects(c.box,planes)
  for(const run of runs){
   let visible=run.cell.visible&&intersects(run.box,planes)
   if(visible&&view&&run.center)visible=run.shown=detailVisible(run.center,run.radius,view,run.shown)
   if(run.visible!==visible){changed=true;run.visible=visible}
  }
  if(!changed)return null
  let n=0,first=-1
  // Copy contiguous visible spans in bulk. The raycaster sees compact face
  // numbers, while exported annotations retain stable source triangle IDs.
  for(let i=0;i<=runs.length;i++){
   if(i<runs.length&&runs[i].visible){
    if(first<0)first=runs[i].start
   }else if(first>=0){
    const end=runs[i-1].end
    indices.set(src.subarray(first,end),n)
    if(faces)for(let j=0;j<(end-first)/3;j++)faces[n/3+j]=first/3+j
    n+=end-first;first=-1
   }
  }
  return n
 }}
}
