import * as T from 'three'

// The gold line, not the padded navigation mask, defines the playable XZ ring.
// Index crossings by Z so that the fragment test never scans the whole map.
export const rows=256
export function appendRim(data,ring,uniform){
 const z0=Math.min(...ring.map(p=>p[1])),z1=Math.max(...ring.map(p=>p[1]))
 if(!Number.isFinite(z0)||!(z1>z0)){uniform.set(0,0,0,0);return}
 const bins=Array.from({length:rows},()=>[]),scale=rows/(z1-z0)
 const bin=z=>Math.min(rows-1,Math.max(0,Math.floor((z-z0)*scale)))
 let a=ring.at(-1)
 for(const b of ring){
  if(a[0]!==b[0]||a[1]!==b[1]){
   const edge=[...a,...b]
   const hi=Math.min(rows-1,bin(Math.max(a[1],b[1]))+1)
   for(let j=Math.max(0,bin(Math.min(a[1],b[1]))-1);j<=hi;j++)bins[j].push(edge)
  }
  a=b
 }
 const start=data.length
 uniform.set(start/4,z0,scale,z1)
 data.push(...new Array(4*rows).fill(0))
 bins.forEach((list,j)=>{
  data[start+j*4]=data.length/4
  for(const e of list)data.push(...e)
  data[start+j*4+1]=data.length/4
 })
}

// A point on a prop can project past the HUD line even when its foot is
// inside the world ring. Scan-convert the actual raised line at pixel centres
// into short lists of X intervals. Changes only with camera or viewport.
export function scanRim(points,vp,w,h,lines){
 for(const line of lines)line.length=0
 const m=vp.elements
 // Clip the closed loop against the eye plane before division. Connecting
 // consecutive exit/entry pairs preserves parity even on a shallow orbit.
 const near=1e-5
 let firstX,firstY,lastX,lastY
 function vertex(x,y){
  if(firstX===undefined){firstX=x;firstY=y}
  else if(lastY!==y){
   const lo=Math.max(0,Math.ceil(Math.min(lastY,y)-.5))
   const hi=Math.min(h,Math.ceil(Math.max(lastY,y)-.5))
   for(let j=lo;j<hi;j++)lines[j].push(lastX+(x-lastX)*((j+.5-lastY)/(y-lastY)))
  }
  lastX=x;lastY=y
 }
 let ax,ay,aw
 for(let i=0;i<points.length;i+=3){
  const x=points[i],y=points[i+1],z=points[i+2]
  const bx=m[0]*x+m[4]*y+m[8]*z+m[12],by=m[1]*x+m[5]*y+m[9]*z+m[13],bw=m[3]*x+m[7]*y+m[11]*z+m[15]
  if(i%6===0){ax=bx;ay=by;aw=bw;continue}
  if((aw>=near)!==(bw>=near)){
   const t=(near-aw)/(bw-aw)
   vertex(((ax+t*(bx-ax))/near+1)*w*.5,((ay+t*(by-ay))/near+1)*h*.5)
  }
  if(bw>=near)vertex((bx/bw+1)*w*.5,(by/bw+1)*h*.5)
 }
 if(firstX!==undefined)vertex(firstX,firstY)
 for(const a of lines)a.sort((a,b)=>a-b)
}
export function screenRim(u,points){
 const vp=new T.Matrix4(),last=new T.Matrix4()
 let width=0,lines=[],tex
 function update(camera,w,h,outline=points){
  vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
  if(points===outline&&w===width&&h===lines.length&&last.equals(vp))return
  points=outline;last.copy(vp);width=w
  if(lines.length!==h)lines=Array.from({length:h},()=>[])
  scanRim(points,vp,w,h,lines)
  const stride=1+Math.ceil(Math.max(...lines.map(a=>a.length))/4)
  if(!tex||tex.image.width<stride||tex.image.height!==h){
   tex?.dispose()
   const n=Math.max(8,stride)
   tex=new T.DataTexture(new Float32Array(n*h*4),n,h,T.RGBAFormat,T.FloatType)
   u.zoneScreen.value=tex
  }
  const {data,width:n}=tex.image
  for(let j=0;j<h;j++){
   const a=lines[j],k=j*n*4
   data[k]=a.length
   data.set(a,k+4)
  }
  tex.needsUpdate=true
 }
 return {update,dispose:()=>tex?.dispose()}
}
