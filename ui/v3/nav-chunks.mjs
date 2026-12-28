// Assign whole triangles once. AABB bounds include vertices crossing a cell
// boundary, not just centroids. The shader still clips exact building masks.
export function partitionNav({xyz,index}){
 const bins=new Map(),owners=new Uint32Array(index.length/3)
 for(let i=0;i<index.length;i+=3){
  const a=index[i]*3,b=index[i+1]*3,c=index[i+2]*3
  const x=Math.floor((xyz[a]+xyz[b]+xyz[c])/192)
  const z=Math.floor((xyz[a+2]+xyz[b+2]+xyz[c+2])/192)
  const y=Math.floor((xyz[a+1]+xyz[b+1]+xyz[c+1])/24)
  const key=x+','+z+','+y
  let bin=bins.get(key)
  if(!bin){
   bin={id:bins.size,start:0,count:0,min:[Infinity,Infinity,Infinity],max:[-Infinity,-Infinity,-Infinity]}
   bins.set(key,bin)
  }
  owners[i/3]=bin.id
  bin.count+=3
  for(let j=0;j<3;j++){
   bin.min[j]=Math.min(bin.min[j],xyz[a+j],xyz[b+j],xyz[c+j])
   bin.max[j]=Math.max(bin.max[j],xyz[a+j],xyz[b+j],xyz[c+j])
  }
 }
 const chunks=[...bins.values()],ordered=new index.constructor(index.length)
 let offset=0
 for(const bin of chunks){bin.start=offset;offset+=bin.count;bin.count=0}
 for(let i=0;i<index.length;i+=3){
  const bin=chunks[owners[i/3]],to=bin.start+bin.count
  ordered[to]=index[i];ordered[to+1]=index[i+1];ordered[to+2]=index[i+2]
  bin.count+=3
 }
 return {xyz,index:ordered,chunks}
}
