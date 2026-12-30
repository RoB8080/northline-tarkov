// Extend only the measured perimeter heights to a small scalar grid. This is
// a woodworking guide, never a terrain mesh or a camera/picking surface.
export function elevationGuide(grid,sample){
 const {box,step,paths}=grid
 const pitch=Math.max(.7,Math.max(box.z,box.w)/600)
 const cols=Math.ceil(box.z/pitch)+1,rows=Math.ceil(box.w/pitch)+1
 const values=new Float32Array(cols*rows),counts=new Uint16Array(values.length)
 const queue=new Int32Array(values.length)
 // Resample each closed survey by arc length. A dense run of short survey
 // edges must not give a local pothole more weight than a long straight.
 const loops=paths.map(path=>{
  const length=path.at(-1)[0],n=Math.ceil(length/step),spacing=length/n
  const cells=new Int32Array(n),ys=new Float32Array(n)
  for(let i=0,j=1;i<n;i++){
   const s=i*spacing
   while(s>path[j][0])j++
   const a=path[j-1],b=path[j],t=(s-a[0])/(b[0]-a[0])
   const x=a[1]+(b[1]-a[1])*t,z=a[2]+(b[2]-a[2])*t
   cells[i]=Math.round((x-box.x)/pitch)+Math.round((z-box.y)/pitch)*cols
   ys[i]=sample?.(x,z)??a[3]+(b[3]-a[3])*t
  }
  return {cells,ys,spacing}
 })
 let last
 function seed(sigma){
  last=0
  counts.fill(0)
  values.fill(0)
  for(const {cells,ys,spacing} of loops){
   // Periodic Gaussian, including the seam where the survey started.
   const n=ys.length,r=Math.ceil(3.5*sigma/spacing)
   const weights=Float64Array.from({length:r+1},(_,k)=>Math.exp(-.5*(k*spacing/sigma)**2))
   const total=2*weights.reduce((a,b)=>a+b)-1
   for(let i=0;i<n;i++){
    let y=ys[i]
    for(let k=1,left=i,right=i;k<=r;k++){
     if(--left<0)left=n-1
     if(++right===n)right=0
     y+=weights[k]*(ys[left]+ys[right])
    }
    const p=cells[i]
    if(!counts[p]++)queue[last++]=p
    values[p]+=y/total
   }
  }
  for(let i=0;i<last;i++)values[queue[i]]/=counts[queue[i]]
 }
 function extend(p,y){
  if(counts[p])return
  values[p]=y
  counts[p]=1
  queue[last++]=p
 }
 function spread(){
  let next=0
  while(next<last){
   const i=queue[next++],y=values[i]
   if(i%cols)extend(i-1,y)
   if(i%cols<cols-1)extend(i+1,y)
   if(i>=cols)extend(i-cols,y)
   if(i+cols<values.length)extend(i+cols,y)
  }
 }
 const out=new Float32Array(values.length),tmp=new Float32Array(values.length)
 let previous
 function blur(src,dst,lines,length,stride,gap,r){
  for(let l=0;l<lines;l++){
   const start=l*gap
   let sum=r*src[start]
   for(let j=-r;j<length;j++){
    sum+=src[start+Math.min(length-1,j+r)*stride]
    if(j>0)sum-=src[start+Math.max(0,j-r-1)*stride]
    if(j>=0)dst[start+j*stride]=sum/(2*r+1)
   }
  }
 }
 return metres=>{
  if(previous!==metres){
   seed(metres)
   spread()
   // Blend across the width as well, so the closest edge can change at
   // a concave corner without creating a diagonal ridge in the wood.
   const radius=Math.max(1,Math.round(Math.min(10,metres*.5)/pitch))
   for(let i=0;i<3;i++){
    blur(i?out:values,tmp,rows,cols,1,cols,radius)
    blur(tmp,out,cols,rows,cols,1,radius)
   }
   previous=metres
  }
  return (x,z)=>{
   const u=Math.min(cols-1.001,Math.max(0,(x-box.x)/pitch))
   const v=Math.min(rows-1.001,Math.max(0,(z-box.y)/pitch))
   const p=(v|0)*cols+(u|0),a=u%1,b=v%1
   return (out[p]*(1-a)+out[p+1]*a)*(1-b)+(out[p+cols]*(1-a)+out[p+cols+1]*a)*b
  }
 }
}
