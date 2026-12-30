// Extend only the measured perimeter heights to a small scalar grid. This is
// a woodworking guide, never a terrain mesh or a camera/picking surface.
export function elevationGuide(grid,sample){
 const {box,step,field,edge,w,heights}=grid
 const pitch=Math.max(.7,Math.max(box.z,box.w)/600)
 const cols=Math.ceil(box.z/pitch)+1,rows=Math.ceil(box.w/pitch)+1
 const values=new Float32Array(cols*rows),counts=new Uint16Array(values.length)
 const queue=new Int32Array(values.length)
 let next=0,last=0
 for(const p of edge){
  if(field[p]<=0||field[p]>step*15)continue
  const x=(p%w+.5)*step,z=((p/w|0)+.5)*step
  const i=Math.round(x/pitch)+Math.round(z/pitch)*cols
  const y=sample?.(box.x+x,box.y+z)??heights[p]
  if(!counts[i]++)queue[last++]=i
  values[i]+=y
 }
 for(let i=0;i<last;i++)values[queue[i]]/=counts[queue[i]]
 function extend(p,y){
  if(counts[p])return
  values[p]=y
  counts[p]=1
  queue[last++]=p
 }
 while(next<last){
  const i=queue[next++],y=values[i]
  if(i%cols)extend(i-1,y)
  if(i%cols<cols-1)extend(i+1,y)
  if(i>=cols)extend(i-cols,y)
  if(i+cols<values.length)extend(i+cols,y)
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
   // Three separable box passes approximate a Gaussian in world metres.
   const radius=Math.max(1,Math.round(metres/pitch))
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
