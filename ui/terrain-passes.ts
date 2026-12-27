// Vertex order inside the flat pass is the painter order from the source SVG.
// Draw underground first so that the flat pass can cover it without writing depth.
export function terrainPasses(info:Float32Array,ground:number){
 const total=info.length/2
 if(ground<0||ground>total||ground%3||total%3)throw Error('Invalid terrain ranges')
 const passes=[]
 if(ground)passes.push({start:0,count:ground,order:-2,depth:false})
 for(let start=ground;start<total;){
  const underground=info[start*2]<0
  let end=start+3
  while(end<total&&(info[end*2]<0)===underground)end+=3
  passes.push({start,count:end-start,order:underground?-3:-1,depth:true})
  start=end
 }
 return passes.sort((a,b)=>a.order-b.order)
}

export type WallBatch={
  level:number
  wall:boolean
  order:number
  indices:Uint32Array
}

// Each vertex belongs to one triangle in the flat mesh. Regroup by level once
// at load time. Keep the ground painter pass between B1 and 1F.
export function storeyBatches(info:Float32Array,ground:number,ranges:[number,number][],stairs:[number,number][]=[],towers?:ReadonlyMap<number,number>){
 const count=info.length/2
 const wall=new Uint8Array(count)
 for(const [a,b] of ranges){
  if(a<ground||a>=b||b>count||a%3||b%3)throw Error('Invalid wall span')
  wall.fill(1,a,b)
 }
 for(const [a,b] of stairs){
  if(a<ground||a>=b||b>count||a%3||b%3||wall.subarray(a,b).some(Boolean))throw Error('Invalid solid stair span')
  wall.fill(2,a,b)
 }
 // Keep the tall cover subset separate from slabs, stairs and wall caps.
 if(towers?.size)for(let i=ground;i<count;i+=3){
  if(!wall[i]&&info[i*2]%1===.5&&towers.has(info[i*2+1]))wall[i]=3
 }
 const bins=new Map<number,{level:number;wall:boolean;solid:boolean;tower:boolean;size:number;indices:Uint32Array}>()
 for(let i=ground;i<count;i+=3){
  const level=info[2*i],key=level*8+wall[i]
  let bin=bins.get(key)
  if(!bin){
   bin={level,wall:wall[i]===1,solid:wall[i]===2,tower:wall[i]===3,size:0,indices:new Uint32Array(0)}
   bins.set(key,bin)
  }
  bin.size+=3
 }
 for(const bin of bins.values()){bin.indices=new Uint32Array(bin.size);bin.size=0}
 for(let i=ground;i<count;i+=3){
  const bin=bins.get(info[2*i]*8+wall[i])!
  for(let j=i;j<i+3;j++)bin.indices[bin.size++]=j
 }
 return [...bins].sort(([a],[b])=>a-b).map(([,bin],i)=>({
  ...bin,order:bin.level<0?-3.9+i*.05:-1.95+i*.05
 }))
}

export {clusterIndex} from './performance.ts'

type WallAttribute={getX(i:number):number;getY(i:number):number;getZ(i:number):number;setY(i:number,y:number):unknown}
// Nominal storey heights do not account for a sloping deck above a basement.
// Check both sides of kerbs and deck joins. A long wall edge can cross a lower slab.
export function capBasementWalls(pos:WallAttribute,info:Pick<WallAttribute,'getX'>,
 walls:[number,number][],cuts:[number,number,number,number][],
 support:(x:number,z:number,near:number,floor:number)=>number|undefined,trim:Float32Array){
 let range=0
 for(const [start,end,base,amount] of cuts){
  while(range<walls.length&&walls[range][1]<=start)range++
  if(!walls[range]||start<walls[range][0]||end>walls[range][1]||info.getX(start)>=0)continue
  const nominal=base+amount+1.12,cover=.04 // allow for deck thickness and interpolation across kerbs
  for(let i=start;i<end;i++){
   const y=pos.getY(i)
   if(y<=base+.05)continue
   const x=-pos.getX(i),z=pos.getZ(i)
   let ceiling=support(x,z,base,1)
   for(const [dx,dz] of [[.26,0],[-.26,0],[0,.26],[0,-.26]]){
    const h=support(x+dx,z+dz,base,1)
    if(h!=null&&h>base+.05&&(ceiling==null||h<ceiling))ceiling=h
   }
   if(ceiling==null||ceiling<=base+.05||ceiling>=nominal+cover)continue
   const capped=Math.min(y,Math.max(base+.01,ceiling-cover-(nominal-y)))
   pos.setY(i,capped)
   trim[i]=Math.max(0,trim[i]-(y-capped))
  }
 }
}
