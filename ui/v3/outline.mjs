import {signedField} from './terrain.mjs'
import {exteriorRing} from './play.mjs'

// The decorative outline never becomes the playable mask. Close narrow bays
// in metres, not screen pixels, and simplify the closed exterior only.
function simplify(path,error){
 const out=[]
 function split(a,b){
  const [x,z]=path[a],dx=path[b][0]-x,dz=path[b][1]-z
  let worst=error*error,mid=-1
  for(let i=a+1;i<b;i++){
   const u=path[i][0]-x,v=path[i][1]-z
   const f=Math.min(1,Math.max(0,(u*dx+v*dz)/(dx*dx+dz*dz||1)))
   const d=(u-f*dx)**2+(v-f*dz)**2
   if(d>worst){worst=d;mid=i}
  }
  if(mid<0)out.push(path[a])
  else{split(a,mid);split(mid,b)}
 }
 split(0,path.length-1)
 return out
}

function boundaries(mask,w,x0,z0,step){
 const links=new Map(),loops=[]
 for(let p=0;p<mask.length;p++)if(mask[p]){
  if(!mask[p-w])links.set(p,p+1)
  if(!mask[p+1])links.set(p+1,p+w+1)
  if(!mask[p+w])links.set(p+w+1,p+w)
  if(!mask[p-1])links.set(p+w,p)
 }
 while(links.size){
  const start=links.keys().next().value
  let p=start,area=0
  const path=[]
  do{
   const q=links.get(p)
   if(q===undefined)break
   links.delete(p)
   area+=(p%w)*(q/w|0)-(q%w)*(p/w|0)
   path.push([x0+(p%w)*step,z0+(p/w|0)*step])
   p=q
  }while(p!==start)
  if(area>0&&p===start){path.push(path[0]);loops.push(path)}
 }
 return loops
}

export function frameRings(rings,mode,indoor){
 if(mode==='exact')return rings
 const points=rings.flat(),xs=points.map(p=>p[0]),zs=points.map(p=>p[1])
 const x=Math.min(...xs),X=Math.max(...xs),z=Math.min(...zs),Z=Math.max(...zs)
 const rectangle=[[[x,z],[X,z],[X,Z],[x,Z]]]
 if(mode==='rect')return rectangle
 const compact=indoor&&Math.max(X-x,Z-z)<450
 const radius=compact?Math.max(18,Math.min(X-x,Z-z)*.33):Math.max(9,Math.min(38,Math.min(X-x,Z-z)*.037))
 const step=Math.max(.32,Math.max(X-x,Z-z)/850)
 const tolerance=compact?Math.max(3,radius*.15):Math.max(step*1.6,radius*.081)
 const pad=radius+4*step,x0=x-pad,z0=z-pad
 const w=Math.ceil((X-x+2*pad)/step),h=Math.ceil((Z-z+2*pad)/step)
 const mask=new Uint8Array(w*h)
 for(const ring of rings){
  const rows=Array.from({length:h},()=>[])
  let [a,b]=ring.at(-1)
  for(const [u,v] of ring){
   for(let j=Math.ceil((Math.min(v,b)-z0)/step-.5);z0+(j+.5)*step<Math.max(v,b);j++){
    rows[j].push(Math.ceil((a+(z0+(j+.5)*step-b)*(u-a)/(v-b)-x0)/step-.5))
   }
   a=u;b=v
  }
  rows.forEach((row,j)=>{
   row.sort((a,b)=>a-b)
   for(let i=1;i<row.length;i+=2)mask.fill(1,j*w+row[i-1],j*w+row[i])
  })
 }
 // The EDT encodes +/-12. Give the dilation radius exactly ten units.
 const units=10*step/radius
 const by=signedField(mask,w,h,units)
 for(let i=0;i<mask.length;i++)mask[i]=Number(by[i]<=234)
 const back=signedField(mask,w,h,units)
 // Reserve the simplifier's error budget on the outside to protect thin tips.
 const limit=127.5-106.25*(1-(tolerance+step)/radius)
 for(let i=0;i<mask.length;i++)mask[i]=Number(back[i]<=limit)
 const loops=boundaries(mask,w,x0,z0,step)
 if(!loops.length)return rectangle
 const simple=loops.map(loop=>simplify(loop,tolerance)).filter(p=>p.length>=3)
 if(!simple.length)return rectangle
 // A museum base is one piece even for detached annexes.
 if(simple.length>1)return [exteriorRing({clip:simple.map(p=>[p]),borders:[]})]
 return simple
}
