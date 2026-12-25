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
// at load time. Lower floors and props must already be coloured before the
// next wall depth prepass. Keep the ground painter pass between B1 and 1F.
export function storeyBatches(info:Float32Array,ground:number,ranges:[number,number][]){
 const count=info.length/2
 const wall=new Uint8Array(count)
 for(const [a,b] of ranges){
  if(a<ground||a>=b||b>count||a%3||b%3)throw Error('Invalid wall span')
  wall.fill(1,a,b)
 }
 const bins=new Map<number,{level:number;wall:boolean;size:number;indices:Uint32Array}>()
 for(let i=ground;i<count;i+=3){
  const level=info[2*i],key=level*4+wall[i]
  let bin=bins.get(key)
  if(!bin){
   bin={level,wall:!!wall[i],size:0,indices:new Uint32Array(0)}
   bins.set(key,bin)
  }
  bin.size+=3
 }
 for(const bin of bins.values()){bin.indices=new Uint32Array(bin.size);bin.size=0}
 for(let i=ground;i<count;i+=3){
  const bin=bins.get(info[2*i]*4+wall[i])!
  for(let j=i;j<i+3;j++)bin.indices[bin.size++]=j
 }
 return [...bins].sort(([a],[b])=>a-b).map(([,bin],i)=>({
  ...bin,order:bin.level<0?-3.9+i*.05:-1.95+i*.05
 }))
}

// Cull contiguous triangle clusters without adding a draw call per shelf.
// Preserve source order for blending. The same compact index is used by both passes.
export function clusterIndex(src:Uint32Array,positions:Float32Array){
 const blocks:{start:number;end:number;left:number;right:number;near:number;far:number;base:number;top:number;visible:boolean}[]=[]
 for(let start=0;start<src.length;start+=96){
  const end=Math.min(src.length,start+96)
  let left=Infinity,near=Infinity,right=-Infinity,far=-Infinity,top=-Infinity,base=Infinity
  for(let i=start;i<end;i++){
   const p=3*src[i]
   left=Math.min(left,positions[p]);right=Math.max(right,positions[p])
   base=Math.min(base,positions[p+1]);top=Math.max(top,positions[p+1])
   near=Math.min(near,positions[p+2]);far=Math.max(far,positions[p+2])
  }
  // Include possible lowered vertices when a storey is cut.
  blocks.push({start,end,left,right,base:base-20,top,near,far,visible:true})
 }
 const indices=src.slice()
 return {indices,update(planes:readonly {normal:{x:number;y:number;z:number};constant:number}[]){
  let changed=false
  for(const b of blocks){
   let visible=true
   for(const {normal:{x,y,z},constant} of planes){
    if(x*(x>0?b.right:b.left)+y*(y>0?b.top:b.base)+z*(z>0?b.far:b.near)+constant<-.001){
     visible=false;break
    }
   }
   if(b.visible!==visible){changed=true;b.visible=visible}
  }
  if(!changed)return null
  let n=0
  for(const b of blocks)if(b.visible){
   indices.set(src.subarray(b.start,b.end),n)
   n+=b.end-b.start
  }
  return n
 }}
}
