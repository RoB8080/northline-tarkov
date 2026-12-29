import * as T from 'three'

const size=1024
let tile
// A periodic, offscreen surface map. R stores albedo along the selected
// heartwood palette, GB the bump slopes and A the satin roughness. Filtering
// all four together keeps the pores from sparkling as the camera moves.
function growth(){
 let state=175123
 const random=()=>((state=Math.imul(1664525,state)+1013904223>>>0)/4294967296)
 function noise(nx,ny){
  const values=Float32Array.from({length:nx*ny},()=>random()-.5)
  return (x,y)=>{
   x*=nx;y*=ny
   const a=Math.floor(x),b=Math.floor(y)
   const i=a&(nx-1),j=(a+1)&(nx-1),k=(b&(ny-1))*nx,l=((b+1)&(ny-1))*nx
   let u=x-a,v=y-b
   u*=u*(3-2*u);v*=v*(3-2*v)
   return (1-v)*(values[k+i]*(1-u)+values[k+j]*u)+v*(values[l+i]*(1-u)+values[l+j]*u)
  }
 }
 // Quarter-cut stock: straight longitudinal fibres with less than one
 // texel of drift. No concentric rings or large-scale colour variation.
 const warp=noise(2,8),lines=noise(4,128),grain=noise(16,512),vessel=noise(128,512)
 const pixels=new Uint8Array(size*size*4),relief=new Float32Array(size*size)
 const sat=x=>Math.max(0,Math.min(1,x))
 for(let j=0;j<size;j++)for(let i=0;i<size;i++){
  const x=i/size,y=j/size,k=j*size+i
  const s=y+.001*warp(x,y)
  const a=lines(x,s),b=grain(x,s),c=vessel(x,s)
  const pore=sat((c+.27*b-.285)*6)
  const value=.51+.43*a+.36*b+.1*c-.09*pore+.026*(random()-.5)
  relief[k]=.12*a+.2*b-.21*pore
  pixels[k*4]=Math.round(255*sat(value))
  pixels[k*4+3]=Math.round(255*sat(.65+.08*pore-.1*b+.05*(random()-.5)))
 }
 for(let j=0;j<size;j++)for(let i=0;i<size;i++){
  const k=j*size+i
  const u=relief[j*size+((i-1)&(size-1))]-relief[j*size+((i+1)&(size-1))]
  const v=relief[(k-size)&(size*size-1)]-relief[(k+size)&(size*size-1)]
  pixels[k*4+1]=Math.round(127.5+127.5*u)
  pixels[k*4+2]=Math.round(127.5+127.5*v)
 }
 return pixels
}

export function walnutMap(){
 tile??=growth()
 const tex=new T.DataTexture(tile,size,size)
 tex.wrapS=tex.wrapT=T.RepeatWrapping
 tex.minFilter=T.LinearMipmapLinearFilter
 tex.magFilter=T.LinearFilter
 tex.generateMipmaps=true
 tex.anisotropy=4
 tex.needsUpdate=true
 return tex
}
