import {box,contains,deck} from './model.ts'
import type {World,Vec,NavConfig,Feature,Edge,Source} from './types.ts'
import type {model} from './model.ts'
type Portal={to:number;line:Vec[];kind:string;weight:number;source:Source}
const dist=(a:Vec,b:Vec)=>Math.hypot(a[0]-b[0],a[1]-b[1],deck(a[2]??1)-deck(b[2]??1))
const length=(path:Vec[])=>path.slice(1).reduce((sum,p,i)=>sum+dist(path[i],p),0)
const center=(f:Feature)=>{const [x,z,r,b]=box(f.rings.flat());return [(x+r)/2,(z+b)/2]}
const floorOf=(f:Feature)=>f.level===-1||f.level===2?1:2
const steps=[[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,1],[1,-1],[-1,-1]]
function trace(ring:Vec[],step:number,draw:(x:number,z:number)=>void){
 for(let j=1;j<ring.length;j++){
  const p=ring[j-1],q=ring[j],n=Math.max(1,Math.ceil(dist(p,q)/step))
  for(let k=0;k<=n;k++)draw(p[0]+(q[0]-p[0])*k/n,p[1]+(q[1]-p[1])*k/n)
 }
}

// Grid values are integer travel costs per metre. Zero cells are impassable.
// A wall may be thinner than a 25 cm cell. Test the original outline as
// well as raster occupancy, allowing the overlap at a stair landing.
function wallTest(features:Feature[]){
 const walls:{a:Vec;b:Vec;left:number;right:number;top:number;bottom:number}[]=[],landings:Vec[][]=[]
 for(const f of features){
  if(f.kind==='stairs')landings.push(...f.rings)
  if(f.kind!=='floor')continue
  for(const ring of f.rings)for(let i=1;i<ring.length;i++){
   const a=ring[i-1],b=ring[i]
   walls.push({a,b,left:Math.min(a[0],b[0]),right:Math.max(a[0],b[0]),top:Math.min(a[1],b[1]),bottom:Math.max(a[1],b[1])})
  }
 }
 const side=(a:Vec,b:Vec,p:Vec)=>(b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0])
 return (p:Vec,q:Vec)=>{
  const l=Math.min(p[0],q[0]),r=Math.max(p[0],q[0]),t=Math.min(p[1],q[1]),b=Math.max(p[1],q[1])
  for(const w of walls){
   if(w.left>r||w.right<l||w.top>b||w.bottom<t)continue
   if(side(p,q,w.a)*side(p,q,w.b)<-1e-9&&side(w.a,w.b,p)*side(w.a,w.b,q)<-1e-9){
    const u=side(w.a,w.b,p),v=side(w.a,w.b,q),k=u/(u-v)
    const pt=[p[0]+(q[0]-p[0])*k,p[1]+(q[1]-p[1])*k]
    if(!landings.some(ring=>contains(pt,ring)))return true
   }
  }
  return false
 }
}
export class Grid{
 x:number;z:number;scale:number;w:number;h:number;cost:Uint8Array;offset:number;end:number;floor:number;bid:number;blocked?:ReturnType<typeof wallTest>
 constructor(frame:Vec,scale:number,floor:number,bid:number,offset:number){
  const [x,z,r,b]=frame
  this.x=Math.floor(x)-3;this.z=Math.floor(z)-3;this.scale=scale
  this.w=Math.ceil((r-this.x+3)*scale)+1;this.h=Math.ceil((b-this.z+3)*scale)+1
  this.cost=new Uint8Array(this.w*this.h);this.offset=offset;this.end=offset+this.cost.length
  this.floor=floor;this.bid=bid
 }
 at(x:number,z:number){
  const i=Math.round((x-this.x)*this.scale),j=Math.round((z-this.z)*this.scale)
  return i<0||i>=this.w||j<0||j>=this.h?-1:j*this.w+i
 }
 pos(i:number){return [this.x+i%this.w/this.scale,this.z+Math.floor(i/this.w)/this.scale,this.floor]}
 nearest([x,z]:Vec,radius=2){
  let best=Infinity,key=-1
  const u=this.at(x,z)
  if(u<0)throw Error('outside '+[x,z,this.bid])
  if(this.cost[u])return this.offset+u
  for(let d=Math.ceil(radius*this.scale),a=-d;a<=d;a++)for(let b=-d;b<=d;b++){
   const k=u+a+b*this.w
   if(!this.cost[k]||Math.abs(k%this.w-u%this.w)>d)continue
   const l=dist([x,z,this.floor],this.pos(k))
   if(l<=radius&&l<best){best=l;key=this.offset+k}
  }
  if(key<0)throw Error('unmapped '+[this.bid,this.floor,x,z])
  return key
 }
 fill(rings:Vec[][],value:number){
  // Even/odd scanline fill keeps compound paths and holes.
  const [,t,,b]=box(rings.flat())
  for(let y=Math.ceil((t-this.z)*this.scale);y<=(b-this.z)*this.scale;y++){
   const z=this.z+y/this.scale,xs=[]
   for(const ring of rings)for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    const a=ring[i],q=ring[j]
    if((a[1]>z)!==(q[1]>z))xs.push((a[0]+(q[0]-a[0])*(z-a[1])/(q[1]-a[1])-this.x)*this.scale)
   }
   xs.sort((a,b)=>a-b)
   for(let i=0;i+1<xs.length;i+=2)this.cost.fill(value,y*this.w+Math.ceil(xs[i]),y*this.w+Math.ceil(xs[i+1]))
  }
 }
 stroke(rings:Vec[][],value:number,r=0){
  for(const ring of rings)trace(ring,.17/this.scale,(x,z)=>{
   const k=this.at(x,z)
   if(k<0)return
   if(!r){this.cost[k]=value;return}
   for(let i=-r;i<=r;i++)for(let j=-r;j<=r;j++){
    const a=k+i+j*this.w
    if(i*i+j*j<=r*r&&this.cost[a])this.cost[a]=value
   }
  })
 }
}

export class Heap{
 a:{k:number;h:number;g:number}[]=[]
 push(k:number,h:number,g:number){
  const a=this.a;let i=a.length
  while(i){const j=(i-1)>>1;if(a[j].h<=h)break;a[i]=a[j];i=j}
  a[i]={k,h,g}
 }
 pop(){
  const a=this.a,first=a[0],last=a.pop()!
  if(a.length){
   let i=0
   while(2*i+1<a.length){
    let j=i*2+1
    if(j+1<a.length&&a[j+1].h<a[j].h)j++
    if(a[j].h>=last.h)break
    a[i]=a[j];i=j
   }
   a[i]=last
  }
  return first
 }
}

export function network(data:World,geo:ReturnType<typeof model>,cfg:NavConfig){
 const fs=data.features,grids:Grid[]=[],layers=new Map<string,Grid>(),portals=new Map<number,Portal[]>(),stairLinks:{source:Source;line:Vec[]}[]=[]
 const add=(bounds:Vec,scale:number,floor:number,bid:number)=>{
  const g=new Grid(bounds,scale,floor,bid,grids.at(-1)?.end||0)
  grids.push(g);layers.set(bid+':'+floor,g);return g
 }
 const outside=add(cfg.frame||[-375,-310,705,245],cfg.scale||1,1,0)
 const layer=(bid:number,floor:number)=>layers.get(bid+':'+floor)!
 const get=(k:number)=>grids.find(g=>g.end>k)!
 const pos=(k:number)=>{const g=get(k);return g.pos(k-g.offset)}
 function link(from:number,to:number,kind:string,via:Vec[]=[],source:Source=null){
  const line=[pos(from),...via,pos(to)]
  const weight=length(line)*(kind==='bridge'?1:kind==='stairs'?1.42:1.1)
  const put=(a:number,b:number,line:Vec[])=>{
   if(!portals.has(a))portals.set(a,[])
   portals.get(a)!.push({to:b,line,kind,weight,source})
  }
  put(from,to,line);put(to,from,[...line].reverse())
  if(kind==='stairs')stairLinks.push({source,line})
 }
 const waters=fs.filter(f=>f.kind==='water')
 const wet=(pt:Vec)=>waters.some(f=>f.rings.reduce((hit,r)=>hit!==contains(pt,r),false))
 if(cfg.raster){
  let i=0
  for(const run of cfg.raster){const end=i+Math.floor(run/16);outside.cost.fill(run%16,i,end);i=end}
  if(i!==outside.cost.length)throw Error('Invalid grid dimensions')
 }else{
 for(const f of fs)if(f.kind==='land')outside.fill(f.rings,13)
 for(const f of fs){
  if(f.kind.startsWith('surface_'))outside.fill(f.rings,/asphalt|paving/.test(f.kind)?10:13)
  if(f.kind.startsWith('road_'))outside.stroke(f.rings,f.kind.includes('gravel')?11:10,
   f.kind.endsWith('large')?5:f.kind.endsWith('medium')?4:2)
 }
 for(const f of fs){
  if(['building','water'].includes(f.kind))outside.fill(f.rings,0)
  if(['building','water','fence','map_border'].includes(f.kind))outside.stroke(f.rings,0)
 }
 // Shore polygons have unlabelled gaps. Explicit crossings are the only edges
 // between banks; a road texture alone can never turn a water cell walkable.
 if(Number.isFinite(cfg.bankDivider))for(let j=0;j<outside.h;j++)outside.cost[outside.at(cfg.bankDivider!,outside.z+j/outside.scale)]=0
 }
 if(cfg.bridge){
  const {feature,minX,maxX}=cfg.bridge
  const road=data.author==='Northline'?fs.find(f=>f.group==='Surface/bridge')!:fs[feature]
  if(road.kind!=='road_tarmac road_large')throw Error('missing bridge centreline')
  const via=road.rings[0].filter(([x])=>x>=minX&&x<=maxX).map(([x,z])=>[x,z,1])
  if(!via.some(wet)||wet(via[0])||wet(via.at(-1)!))throw Error('bridge does not span water')
  link(outside.nearest(via[0]),outside.nearest(via.at(-1)!),'bridge',via,fs.indexOf(road))
 }
 for(const [type,list] of [['shortcut',cfg.links],['ford',cfg.fords]] as const)for(const {a,b} of list){
  const u=outside.nearest(a),v=outside.nearest(b)
  if(type==='shortcut'&&(pos(u)[0]-cfg.bankDivider!)*(pos(v)[0]-cfg.bankDivider!)<=0)throw Error('unverified crossing')
  trace([pos(u),pos(v)],.1,(x,z)=>{if(wet([x,z]))throw Error('no shortcut across water')})
  link(u,v,type)
 }
 const factory=data.key?.endsWith('factory')
 const indoor=fs.filter(f=>f.level&&f.bid&&!((['customs','shoreline','interchange','ground-zero','ground-zero-21','streets-of-tarkov'].includes(data.key))&&f.tower))
 const dorms=data.key==='customs'&&data.author==='Northline'
 if(dorms)indoor.push(...fs.filter(f=>f.tower==='dorm3'||f.tower==='dorm2').filter(f=>f.level&&f.bid&&f.kind!=='cover'))
 const stairs=indoor.filter(f=>f.kind==='stairs'||f.kind==='shaft')
 const bids=new Set(stairs.map(f=>f.bid).concat(cfg.stairs.map(s=>s.bid)))
 if(data.key==='the-labyrinth')bids.add(1)
 for(const bid of bids){
  const features=indoor.filter(f=>f.bid===bid)
  for(const floor of new Set(features.map(f=>f.level))){
   const floorFeatures=features.filter(f=>f.level===floor)
   const outline=geo.buildings[bid-1].ring
   const area=add(box([...outline,...floorFeatures.flatMap(f=>f.rings.flat())]),dorms?6:factory||data.key?.startsWith('the-lab')?4:[19,27,37,51].includes(bid)?4:2,floor,bid)
   if(!dorms&&!factory&&!data.key?.startsWith('the-lab'))area.blocked=wallTest(floorFeatures)
   const floors=floorFeatures.filter(f=>f.kind==='floor')
   if(!floors.length&&floor===1)area.fill([outline],12)
   for(const f of floors)area.fill(f.rings,11)
   for(const f of features.filter(f=>(f.kind==='stairs'||f.kind==='shaft')&&(f.level===floor||
     f.upperLevel===floor||(f.connect==='B1:1F'&&floor===1)||(f.connect==='1F:2F'&&floor===2))))area.fill(f.rings,12)
   for(const f of floorFeatures)if(['walls','full_wall','low_wall','mid_wall','half_wall'].includes(f.kind)){
     area.fill(f.rings,0)
     area.stroke(f.rings,0)
   }
  }
 }
 function stair(bid:number,lo:number,hi:number,a:Vec,b:Vec,src:Source){
  let u=layer(bid,lo),v=layer(bid,hi)
  link(u.nearest(a,1),v.nearest(b,1),'stairs',[],src)
 }
 for(const f of stairs.filter(f=>f.connect)){
  const p=center(f)
  // L-shaped flights may have a solid central core. Choose only walkable cells inside the flight.
  const landing=(g:Grid)=>{
   const [l,t,r,b]=box(f.rings.flat())
   let best=-1,score=Infinity
   for(let x=Math.ceil(l*g.scale);x<=r*g.scale;x++)for(let z=Math.ceil(t*g.scale);z<=b*g.scale;z++){
    const pt=[x/g.scale,z/g.scale],i=g.at(pt[0],pt[1])
    if(!g.cost[i]||!f.rings.reduce((inside,r)=>inside!==contains(pt,r),false))continue
    const d=dist(pt,p)
    if(d<score){score=d;best=i}
   }
   if(best<0)throw Error('No accessible landing at '+p)
   return g.offset+best
  }
  link(landing(layer(f.bid,f.level)),landing(layer(f.bid,f.upperLevel??(f.connect==='B1:1F'?1:2))),'stairs',[],fs.indexOf(f))
 }
 for(const f of stairs.filter(f=>!f.connect&&f.level!==1)){
  const lower=stairs.find(g=>g.bid===f.bid&&g.level===floorOf(f)&&dist(center(f),center(g))<.45)
  if(!lower){if(cfg.generic)continue;throw Error('unpaired landing '+fs.indexOf(f))}
  const ring=f.rings[0],c=center(f)
  const longest=ring.slice(1).map((q,i)=>[ring[i],q]).sort(([p,q],[a,b])=>dist(a,b)-dist(p,q))[0]
  const end=(t:number)=>c.map((n,i)=>n+(longest[1][i]-longest[0][i])*t)
  const id=fs.indexOf(f)
  const dir=([489,498,499,500].includes(id)?-1:1)
  stair(f.bid,lower.level,f.level,end(-.37*dir),end(.37*dir),[fs.indexOf(lower),id])
 }
 for(const s of cfg.stairs)stair(s.bid,s.lower,s.upper,s.a,s.b,s.note)
 for(const [bid,x,z,u,v] of cfg.portals)link(outside.nearest([x,z],3),layer(bid,1).nearest([u,v],3),'door',[],bid)
 for(const {bid,floor,a,b,note} of cfg.landings){
  const g=layer(bid,floor)
  link(g.nearest(a,.4),g.nearest(b,.4),'landing',[],note)
 }
 if(data.key==='woods')for(const f of fs.filter(a=>a.kind==='access'&&a.level===-1)){
  const floors=fs.filter(a=>a.bid===f.bid&&a.level===-1&&a.kind==='floor')
  const g=add(box(floors.flatMap(a=>a.rings.flat())),4,-1,f.bid)
  for(const floor of floors)g.fill(floor.rings,11)
  for(const wall of fs.filter(a=>a.bid===f.bid&&a.level===-1&&(a.kind==='walls'||a.kind.endsWith('_wall'))))g.fill(wall.rings,0)
  const [lo,hi]=f.rings[0]
  link(g.nearest(lo,5),outside.nearest(hi,6),'stairs',[],fs.indexOf(f))
 }
 const total=grids.at(-1)!.end
 // Retain the A* frontier per destination. A fixed admissible potential keeps
 // each closed node final even when subsequent player queries move the end.
 function search(start:number,first:number){
 const scores=new Float64Array(total),prev=new Int32Array(total),visited=new Uint8Array(total)
  const target=pos(first),queue=new Heap()
  scores.fill(Infinity);visited.fill(0);scores[start]=0;queue.push(start,0,0)
  function relax(k:number,next:number,cost:number){
   const g=scores[k]+cost
   if(visited[next]||scores[next]<=g)return
   scores[next]=g;prev[next]=k
   queue.push(next,g+dist(pos(next),target),g)
  }
  return (goal:number)=>{
  while(!visited[goal]&&queue.a.length){
   const {k,g}=queue.pop()
   if(g!==scores[k]||visited[k])continue
   visited[k]=1
   const grid=get(k),c=grid.cost,i=k-grid.offset,w=grid.w
   for(const [dx,dz] of steps){
    const j=i+dx+dz*w
    if(!c[j]||visited[j+grid.offset]||(dx&&dz&&(!c[i+dx]||!c[i+dz*w])))continue
    if(grid.blocked?.(grid.pos(i),grid.pos(j)))continue
    relax(k,j+grid.offset,(c[i]+c[j])*(dx&&dz?Math.SQRT2:1)/(20*grid.scale))
   }
   for(const edge of portals.get(k)||[])relax(k,edge.to,edge.weight)
  }
  if(!visited[goal])return null
  const route=[]
  for(let k=goal;k!==start;k=prev[k]){
   const a=prev[k],edge=portals.get(a)?.find(e=>e.to===k)
   const grid=get(k)
   if(edge)route.push({kind:edge.kind,line:edge.line,source:edge.source,bid:grid.bid||get(a).bid})
   else route.push({kind:grid.bid?'inside':'walk',line:[pos(a),pos(k)],bid:grid.bid})
  }
  return {weight:scores[goal],edges:route.reverse()}
 }
 }
 const path=(start:number,goal:number)=>search(start,goal)(goal)
 return {path,search,total,layer,wet,stairLinks,pos,outside,portals}
}

// Fixed origin, optional fixed exit. Solve the open weighted tour on the
// A* metric closure, retaining both traversal cost and geometric metres.
export function order(matrix:number[][],n:number,exit:boolean){
 const memo=new Map<string,{cost:number;order:number[]}>()
 function visit(last:number,mask:number):{cost:number;order:number[]}{
  if(!mask)return {cost:exit?matrix[last][n+1]:0,order:exit?[n+1]:[]}
  const key=last+':'+mask
  if(memo.has(key))return memo.get(key)!
  let best={cost:Infinity,order:[] as number[]}
  for(let i=1;i<=n;i++)if(mask&(1<<(i-1))){
   const tail=visit(i,mask^(1<<(i-1))),cost=matrix[last][i]+tail.cost
   if(cost<best.cost)best={cost,order:[i,...tail.order]}
  }
  memo.set(key,best)
  return best
 }
 if(n>14)throw Error('Tour exceeds local exact solver limit')
 return visit(0,(1<<n)-1)
}
// String-pull only through passable cells on the same floor. At a diagonal
// corner require both orthogonal neighbours, exactly as in the grid search.
function straighten(line:Vec[],grid:Grid){
 function clear(a:Vec,b:Vec){
  if(grid.blocked?.(a,b))return false
  let i=grid.at(a[0],a[1]),j=grid.at(b[0],b[1])
  const dx=Math.round((b[0]-a[0])*grid.scale),dz=Math.round((b[1]-a[1])*grid.scale)
  const stepX=Math.sign(dx),stepZ=Math.sign(dz)*grid.w
  let x=1,z=1
  while(i!==j){
   const delta=x*Math.abs(dz)-z*Math.abs(dx)
   if(!delta&&(!grid.cost[i+stepX]||!grid.cost[i+stepZ]))return false
   if(delta<=0){x+=2;i+=stepX}
   if(delta>=0){z+=2;i+=stepZ}
   if(!grid.cost[i])return false
  }
  return true
 }
 const out=[line[0]]
 for(let i=0;i<line.length-1;){
  let j=i+1,walk=dist(line[i],line[j])
  while(j+1<line.length){
   walk+=dist(line[j],line[j+1])
   if(walk>dist(line[i],line[j+1])*1.09||!clear(line[i],line[j+1]))break
   j++
  }
  out.push(line[j]);i=j
 }
 return out
}
export function compact(edges:Edge[],nav:ReturnType<typeof network>){
 const runs:Edge[]=[]
 for(const e of edges){
  let last=runs.at(-1)
  if(!last||!['walk','inside'].includes(e.kind)||last.kind!==e.kind){
   last={kind:e.kind,bid:e.bid,source:e.source,line:[e.line[0]]}
   runs.push(last)
  }
  for(const pt of e.line.slice(1)){
   const v=last.line,p=v.at(-1)!,q=v.at(-2)
   if(dist(p,pt)<.00001)continue
   if(q&&['walk','inside'].includes(e.kind)&&Math.abs(dist(q,p)+dist(p,pt)-dist(q,pt))<1e-8)v.pop()
   v.push(pt)
  }
 }
 for(const run of runs)if(run.kind==='walk'||run.kind==='inside'){
  run.line=straighten(run.line,nav.layer(run.bid,run.line[0][2]))
 }
 return runs
}
