export function maskField({underground,mask,inner,w,h,step}){
 return underground?openingField(mask,inner,w,h,step):{field:signedField(mask,w,h,step)}
}

// Exact squared Euclidean transform on the local floor raster. Each pass
// takes the lower envelope of parabolas, independent of the search radius.
export function signedField(mask,w,h,step,metric=false){
 const n=Math.max(w,h),sites=new Int32Array(n),start=new Float64Array(n)
 const field=new Float32Array(w*h),f=new Float64Array(n),out=metric?new Float32Array(w*h):new Uint8Array(w*h)
 function line(offset,stride,length){
  let k=-1
  for(let q=0;q<length;q++){
   f[q]=field[offset+stride*q]
   if(!Number.isFinite(f[q]))continue
   let s=-Infinity
   while(k>=0){
    const v=sites[k]
    s=(f[q]-f[v])/(2*(q-v))+(q+v)/2
    if(s>start[k])break
    k--
   }
   k++;sites[k]=q;start[k]=k?s:-Infinity
  }
  if(k<0)return
  for(let q=0,j=0;q<length;q++){
   while(j<k&&start[j+1]<=q)j++
   const v=sites[j]
   field[offset+stride*q]=f[v]+(q-v)**2
  }
 }
 for(const seed of [1,0]){
  for(let i=0;i<mask.length;i++)field[i]=mask[i]===seed?0:Infinity
  for(let j=0;j<h;j++)line(j*w,1,w)
  for(let i=0;i<w;i++)line(i,w,h)
  for(let i=0;i<mask.length;i++)if(mask[i]!==seed){
   const d=Math.min(12,(Math.sqrt(field[i])-.5)*step)
   out[i]=metric?(seed?d:-d):Math.round(127.5+(seed?1:-1)*d*127.5/12)
  }
 }
 return out
}

// Only the zero crossing is rendered. Reconstruct it from a 2x2 survey
// raster, averaging signed distances (not colours) before quantisation.
// Keep the atlas footprint unchanged, including its one-texel tile gutter.
export function openingField(mask,inner,w,h,step){
 const distance=signedField(mask,w,h,step,true)
 const width=w/2,height=h/2
 const filter=(src,d,k)=>(
  src[d-3*k]+src[d+4*k]+7*(src[d-2*k]+src[d+3*k])+
  21*(src[d-k]+src[d+2*k])+35*(src[d]+src[d+k]))/128
 const rows=new Float32Array(width*h)
 for(let y=0;y<h;y++)for(let x=2;x<width-2;x++){
  rows[y*width+x]=filter(distance,y*w+2*x,1)
 }
 const field=new Uint8Array(width*height).fill(255)
 const islands=inner&&new Uint8Array(width*height)
 for(let y=2;y<height-2;y++)for(let x=2;x<width-2;x++){
  const j=y*width+x,k=2*y*w+2*x
  // Leave 30 cm between the projected walls and the terrain. Encode
  // only the narrow band at 1 cm per unit. The entry mask stays exact.
  const d=filter(rows,2*y*width+x,width)-.30
  field[j]=Math.round(Math.max(0,Math.min(255,127.5+100*d)))
  if(inner)islands[j]=Math.round((inner[k]+inner[k+1]+inner[k+w]+inner[k+w+1])/4)
 }
 return {field,islands}
}
