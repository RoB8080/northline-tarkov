import type {Vec} from './types.ts'

type Edge=[Vec,Vec]
type Span={start:number;end:number;a:Vec;b:Vec}
// Metres. Keep adjacent lanes and grade-separated crossings independent.
const cell=8,offset=1.8,height=1.1

function point(a:Vec,b:Vec,t:number):Vec{
 if(t<=0)return a
 if(t>=1)return b
 const p=[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]
 if(a[3]!=null&&b[3]!=null)p[3]=a[3]+(b[3]-a[3])*t
 return p
}

// Project a previously drawn edge onto the candidate. Only subtract the
// common interval: sampled splines rarely share vertices, even in reverse.
function overlap(p:Vec,q:Vec,a:Vec,b:Vec):Span|undefined{
 const dx=q[0]-p[0],dz=q[1]-p[1],len=dx*dx+dz*dz
 const u=b[0]-a[0],v=b[1]-a[1],dot=u*dx+v*dz
 if(!dot||dot*dot<.9*len*(u*u+v*v))return
 const t=((a[0]-p[0])*dx+(a[1]-p[1])*dz)/len
 const step=dot/len
 const start=Math.max(0,Math.min(t,t+step)),end=Math.min(1,Math.max(t,t+step))
 if(end-start<1e-6)return
 function match(s:number){
  const x=point(p,q,s),y=point(a,b,(s-t)/step)
  if(Math.hypot(x[0]-y[0],x[1]-y[1])>offset)return
  if(x[3]!=null&&y[3]!=null&&Math.abs(x[3]-y[3])>height)return
  return y
 }
 const left=match(start),right=match(end)
 if(left&&right)return {start,end,a:left,b:right}
}

// Build only on a route change. Index complete legs after clipping so a
// bend never consumes itself. Attach surviving branches to the retained path.
function merge(roads:{path:Vec[]}[],snap:boolean){
 const grid=new Map<string,Edge[]>(),result:Edge[]=[]
 function cells(a:Vec,b:Vec,pad:number,visit:(key:string)=>void){
  const X=Math.floor((Math.max(a[0],b[0])+pad)/cell),Z=Math.floor((Math.max(a[1],b[1])+pad)/cell)
  for(let x=Math.floor((Math.min(a[0],b[0])-pad)/cell);x<=X;x++)
   for(let z=Math.floor((Math.min(a[1],b[1])-pad)/cell);z<=Z;z++)visit(x+','+z)
 }
 for(const {path} of roads){
  const first=result.length
  let join:Vec|undefined
  for(let i=1;i<path.length;i++){
   const p=path[i-1],q=path[i]
   if(p[0]===q[0]&&p[1]===q[1])continue
   const spans:Span[]=[],seen=new Set<Edge>()
   cells(p,q,offset,key=>{
    for(const edge of grid.get(key)??[]){
     if(seen.has(edge))continue
     seen.add(edge)
     const span=overlap(p,q,...edge)
     if(span)spans.push(span)
    }
   })
   spans.sort((a,b)=>a.start-b.start||b.end-a.end)
   let at=0,from:Vec=join??p
   join=undefined
   const length=Math.hypot(q[0]-p[0],q[1]-p[1])
   for(const {start,end,a,b} of spans){
    if(end<=at)continue
    if((start-at)*length>.05)result.push([from,snap?a:point(p,q,start)])
    else if(snap&&!at&&result.length>first&&result.at(-1)![1]===p)result.at(-1)![1]=a
    at=end;from=snap?b:point(p,q,end)
   }
   if(!at||(1-at)*length>.05)result.push([from,q])
   else join=from
  }
  for(let i=first;i<result.length;i++){
   const edge=result[i]
   if(edge[0]===edge[1])continue
   cells(...edge,0,key=>{
    if(!grid.has(key))grid.set(key,[])
    grid.get(key)!.push(edge)
   })
  }
 }
 return result.filter(([p,q])=>p[0]!==q[0]||p[1]!==q[1])
}

export function roadUnion(roads:{path:Vec[]}[]){
 // Snapping a branch onto the trunk can create a final short retrace.
 // Clip those edges without moving their endpoints again.
 const joined=merge(roads,true)
 return merge(joined.map(path=>({path})),false)
}

// Keep the original direction of each surviving edge. Distance sampling
// is independent of spline node density and the camera's refresh rate.
export function directionSamples(edges:Edge[]){
 const markers:Edge[]=[]
 let remaining=32
 for(const edge of edges){
  const [a,b]=edge
  remaining-=Math.hypot(b[0]-a[0],b[1]-a[1])
  if(remaining<=0){
   markers.push(edge)
   remaining=64
  }
 }
 return markers
}
