import * as T from 'three'

// Keep a lake or sloping river above its bed at a shoreline cut. Index
// crossings by Z, so a map with many water planes needs no full polygon scan.
export function waterline(surfaces){
 const rows=new Map()
 for(const {footprint,y,plane_y_xz} of surfaces)for(const polygon of footprint){
  const plane=plane_y_xz?[...plane_y_xz]:[0,0,y]
  for(const ring of polygon){
   let [a,b]=ring.at(-1)
   for(const [x,z] of ring){
    if(z!==b){
     const edge={lo:Math.min(z,b),hi:Math.max(z,b),a,b,slope:(x-a)/(z-b)}
     for(let j=Math.floor(edge.lo/4);j<=Math.floor(edge.hi/4);j++){
      let row=rows.get(j)
      if(!row)rows.set(j,row=new Map())
      if(!row.has(plane))row.set(plane,[])
      row.get(plane).push(edge)
     }
    }
    a=x;b=z
   }
  }
 }
 return (x,z,ground)=>{
  const row=rows.get(Math.floor(z/4))
  if(row)for(const [[u,v,y],edges] of row){
   let inside=false
   for(const e of edges)if(z>=e.lo&&z<e.hi&&x<e.a+(z-e.b)*e.slope)inside=!inside
   if(inside)ground=Math.max(ground??-Infinity,u*x+v*z+y)
  }
  return ground
 }
}

// Two distance fields in quarter cells. A wet survey contact authorizes
// the extension, nearby exposed water limits it on the dry side of a bend.
// Only the combined R8 weight is uploaded. The survey SDF stays immutable.
function spread(mask,w,barrier){
 // A row boundary must never connect the left and right sides.
 for(let y=w;y<mask.length-w;y+=w)for(let p=y+1;p<y+w-1;p++)if(!barrier?.(p))
  mask[p]=Math.min(mask[p],mask[p-1]+4,mask[p-w]+4,mask[p-w-1]+6,mask[p-w+1]+6)
 for(let y=mask.length-2*w;y>=w;y-=w)for(let p=y+w-2;p>y;p--)if(!barrier?.(p))
  mask[p]=Math.min(mask[p],mask[p+1]+4,mask[p+w]+4,mask[p+w-1]+6,mask[p+w+1]+6)
}
export function shoreContact({w,h,data,step,box},water,end,ground){
 const mask=new Uint8Array(w*h).fill(255),wet=mask.slice()
 const limit=T.DataUtils.toHalfFloat((end+2*step)/25.5)
 const bank=T.DataUtils.toHalfFloat(1.2/25.5)
 for(let p=0;p<mask.length;p++){
  const abs=data[p]&0x7fff
  if(abs>limit||((data[p]&0x8000)&&abs>bank))continue
  const x=box.x+(p%w+.5)*step,z=box.y+((p/w|0)+.5)*step
  const y=water(x,z)
  if(!Number.isFinite(y)||ground?.(x,z)>y+2)continue
  wet[p]=0
  if(abs<=bank)mask[p]=0
 }
 spread(wet,w)
 // On a quay or rocky apron the survey can stop several metres short
 // of the actual shoreline. Bridge this gap only with DEM-validated
 // exposed water. Without height data require direct survey contact.
 if(ground)for(let p=0;p<mask.length;p++){
  if((data[p]&0x7fff)<=bank&&wet[p]*step*.25<=18)mask[p]=0
 }
 spread(mask,w)
 for(let p=0;p<mask.length;p++){
  if((data[p]&0x7fff)>limit||mask[p]===255){mask[p]=0;continue}
  const d=T.DataUtils.fromHalfFloat(data[p])*25.5
  // 4:6 chamfer overestimates Euclidean distance by at most sqrt(1.25).
  const gap=mask[p]*step*.25-1.12*d
  const contact=1-T.MathUtils.smoothstep(gap,1.2,6)
  // The sum stays nearly constant on the path from the survey to the
  // sea, but grows twice as fast on a dry spur pointing away from it.
  const bankDistance=wet[p]*step*.25
  const apron=ground?1-T.MathUtils.smoothstep(d+bankDistance,14,22):0
  const shore=Math.max(apron,1-T.MathUtils.smoothstep(bankDistance,3,7))
  mask[p]=Math.round(255*contact*shore)
 }
 return mask
}

// A camera DEM fallback is not a surface. For mesh-only cells, use the
// same transformed triangles as the colour pass, not the instance box.
export function visualSupport(land,water,plan){
 const tiles=new Map(),key=(x,z)=>Math.floor(x/16)*65536+Math.floor(z/16)
 const a=new T.Vector3(),b=a.clone(),c=a.clone(),hit=a.clone(),ray=new T.Ray()
 ray.direction.set(0,-1,0)
 let indexed=false
 function index(){
  indexed=true
  if(!plan)return
  for(const group of [plan.chunks,plan.facades,plan.repeated])for(const rows of group)for(const row of rows){
   const {aabb_min:lo,aabb_max:hi}=row.i
   if(row.i.category==='water')continue
   for(let i=Math.floor(lo[0]/16);i<=Math.floor(hi[0]/16);i++)
    for(let j=Math.floor(lo[2]/16);j<=Math.floor(hi[2]/16);j++){
     const k=i*65536+j
     if(!tiles.has(k))tiles.set(k,[])
     tiles.get(k).push(row)
    }
  }
 }
 return (x,z)=>{
  if(!land.queryOnly&&land.bounds.draw_terrain!==false&&Number.isFinite(land.surface?.(x,z)))return true
  if(Number.isFinite(water(x,z)))return true
  if(!indexed)index()
  for(const {i,g,mt} of tiles.get(key(x,z))??[]){
   const lo=i.aabb_min,hi=i.aabb_max
   if(x<lo[0]||x>hi[0]||z<lo[2]||z>hi[2])continue
   ray.origin.set(x,hi[1]+1,z)
   const pos=g.attributes.position,ix=g.index.array
   for(let k=0;k<ix.length;k+=3){
    a.fromBufferAttribute(pos,ix[k]).applyMatrix4(mt)
    b.fromBufferAttribute(pos,ix[k+1]).applyMatrix4(mt)
    c.fromBufferAttribute(pos,ix[k+2]).applyMatrix4(mt)
    if(ray.intersectTriangle(a,b,c,false,hit))return true
   }
  }
  return false
 }
}

// Four-connected exterior of the survey + supported coastal band. Keep
// the survey field immutable: only the existing R8 colour texture changes.
export function visualMask({w,h,step,data,box},coast,{start,end},supported){
 const n=w*h,weight=new Uint8Array(n),state=new Uint8Array(n)
 const survey=1,shore=2,exterior=3
 const exists=p=>supported(box.x+(p%w+.5)*step,box.y+((p/w|0)+.5)*step)
 for(let p=0;p<n;p++){
  if(!data[p]||(data[p]&0x8000))state[p]=survey
  if(!coast||coast[p]<=.08*255)continue
  const d=T.DataUtils.fromHalfFloat(data[p])*25.5
  if(d>=end)continue
  if(d>0){
   if(!exists(p))continue
   state[p]=shore
  }
  const contact=T.MathUtils.smoothstep(coast[p]/255,.08,.92)
  weight[p]=Math.round(255*contact*(1-T.MathUtils.smoothstep(d,start,end)))
 }
 const queue=new Uint32Array(n)
 let tail=0
 function visit(p){
  if(state[p]===0){state[p]=exterior;queue[tail++]=p}
 }
 for(let x=0;x<w;x++){visit(x);visit(n-w+x)}
 for(let z=0;z<n;z+=w){visit(z);visit(z+w-1)}
 for(let head=0;head<tail;head++){
  const p=queue[head],x=p%w
  if(x)visit(p-1)
  if(x+1<w)visit(p+1)
  if(p>=w)visit(p-w)
  if(p<n-w)visit(p+w)
 }
 // Measure the fade back from the true exterior. Otherwise a fully lit
 // lake centre would still have a dark ring around it. Reuse BFS memory.
 const distance=new Uint8Array(queue.buffer,0,n)
 for(let p=0;p<n;p++){
  distance[p]=state[p]===exterior?0:255
  if(!state[p]&&exists(p))weight[p]=255
 }
 if(coast){
  // Do not leak exterior fog through solid land or a full-colour bank.
  spread(distance,w,p=>state[p]===survey||weight[p]===255)
  for(let p=0;p<n;p++)if(state[p]===shore){
   // Discount the chamfer error so straight open coasts keep their
   // original analytic 10–28 m ramp, even on oblique edges.
   const depth=Math.max(0,distance[p]*.25/1.12-1)*step
   weight[p]=Math.max(weight[p],Math.round(255*T.MathUtils.smoothstep(depth,0,end-start)))
  }
 }
 return weight
}

// Metric distance to the union of the surveyed outer rings. Interior courtyards
// are part of the model. Round offsets can merge nearby islands without mitres,
// self intersections or a convex hull stretching over concave bays.
const band=34
export function perimeter(rings,surface,accelerator){
 const fogOnly=!surface
 const points=rings.flat()
 const xs=points.map(p=>p[0]),zs=points.map(p=>p[1])
 const x0=Math.min(...xs)-band-4,z0=Math.min(...zs)-band-4
 const width=Math.max(...xs)+band+4-x0,depth=Math.max(...zs)+band+4-z0
 const step=Math.max(.56,Math.max(width,depth)/1580)
 const w=Math.ceil(width/step)+1,h=Math.ceil(depth/step)+1
 const field=new Float32Array(w*h).fill(360)
 const heights=new Float32Array(fogOnly?0:w*h)
 const kernel=fogOnly&&accelerator?.(w*h)
 const near=(kernel?kernel.near:new Float32Array(w*h)).fill(360)
 const atX=i=>x0+i*step,atZ=j=>z0+j*step
 const samplesY=[],paths=[]
 let low=Infinity
 for(const ring of rings){
  const path=[]
  let arc=0
  const rows=Array.from({length:h},()=>[])
  let [a,b]=ring.at(-1)
  for(const [x,z] of ring){
   const dx=x-a,dz=z-b,len=Math.hypot(dx,dz)
   if(!len)continue
   for(let j=Math.ceil((Math.min(b,z)-z0)/step);atZ(j)<Math.max(b,z);j++)
    rows[j].push((a+(atZ(j)-b)*dx/dz-x0)/step)
   // Limit the temporary work even for long diagonal survey edges.
   const pieces=Math.ceil(len/band),samples=Math.ceil(len/step)
   const tops=fogOnly?null:Array.from({length:samples+1},(_,i)=>{
    const y=surface(a+dx*i/samples,b+dz*i/samples)
    if(i||!path.length)path.push([arc+len*i/samples,a+dx*i/samples,b+dz*i/samples,y])
    samplesY.push(y)
    low=Math.min(low,y)
    return y
   })
   arc+=len
   for(let k=0;k<pieces;k++){
    const ax=a+dx*k/pieces,bz=b+dz*k/pieces
    const start=Math.ceil((Math.min(ax,ax+dx/pieces)-band-x0)/step)
    const end=Math.floor((Math.max(ax,ax+dx/pieces)+band-x0)/step)
    const bottom=Math.floor((Math.max(bz,bz+dz/pieces)+band-z0)/step)
    const top=Math.ceil((Math.min(bz,bz+dz/pieces)-band-z0)/step)
    if(kernel){
     if(start<0||end>=w||top<0||bottom>=h)throw RangeError('Fog scan outside grid')
     kernel.scan(w,x0,z0,step,a,b,dx,dz,len*len,start,end,top,bottom,band*band)
     continue
    }
    for(let j=top;j<=bottom;j++){
     const v=atZ(j)-b
     for(let i=start;i<=end;i++){
      const u=atX(i)-a,t=Math.min(1,Math.max(0,(u*dx+v*dz)/(len*len)))
      const ds=(u-t*dx)**2+(v-t*dz)**2,p=j*w+i
      if(ds>band*band||ds>=(near[p]*.1)**2)continue
      const d=Math.sqrt(ds)*10
      if(d>=near[p])continue
      near[p]=d
      if(!tops)continue
      const l=Math.min(samples-1,Math.floor(t*samples))
      heights[p]=T.MathUtils.lerp(tops[l],tops[l+1],t*samples-l)
     }
    }
   }
   a=x;b=z
  }
  if(arc>0)paths.push(path)
  rows.forEach((row,j)=>{
   row.sort((a,b)=>a-b)
   for(let i=1;i<row.length;i+=2)field.fill(0,j*w+Math.ceil(row[i-1]),j*w+Math.ceil(row[i]))
  })
 }
 const stride=Math.ceil(w/8),tiles=new Uint16Array(stride*Math.ceil(h/8)).fill(360)
 const edge=[]
 for(let j=0;j<h;j++)for(let i=0;i<w;i++){
  const p=j*w+i,t=(j>>3)*stride+(i>>3)
  // Keep the sign through interpolation: clamping the inner half to zero
  // displaces a straight isocontour on each crossing of the sample grid.
  field[p]=field[p]?near[p]:-near[p]
  if(fogOnly)continue
  if(field[p]<tiles[t])tiles[t]=Math.max(0,field[p])
  if(i&&j&&i<w-1&&j<h-1&&near[p]<band*10&&(field[p]>0||near[p]<=step*16))edge.push(p)
 }
 const box=new T.Vector4(x0-step/2,z0-step/2,w*step,h*step)
 if(fogOnly)return {field,w,h,step,box}
 // Reject only boxes whose entire footprint lies outside. Scene X is reflected.
 function outside({min,max},margin){
  const left=Math.max(0,Math.floor((-max.x-x0)/step-1)>>3)
  const right=Math.min(stride-1,Math.ceil((-min.x-x0)/step+1)>>3)
  const top=Math.max(0,Math.floor((min.z-z0)/step-1)>>3)
  const bottom=Math.min((h-1)>>3,Math.ceil((max.z-z0)/step+1)>>3)
  for(let z=top;z<=bottom;z++)for(let x=left;x<=right;x++)
   if(tiles[z*stride+x]<=margin*10+1)return false
  return true
 }
 // Use a low shoreline quantile, robust to a stray missing DEM sample.
 samplesY.sort((a,b)=>a-b)
 const level=samplesY[Math.floor(.035*samplesY.length)]-.45
 return {field,w,h,step,box,low,level,heights,paths,edge:Int32Array.from(edge),outside}
}

// Sample in metres, including the half-cell origin shared with the shader.
export function distanceAt({box,step,field,w,h},x,z){
 const u=(x-box.x)/step-.5,v=(z-box.y)/step-.5
 if(u<0||u>=w-1||v<0||v>=h-1)return 25.5
 const p=(v|0)*w+(u|0),a=u%1,b=v%1
 return ((field[p]*(1-a)+field[p+1]*a)*(1-b)+(field[p+w]*(1-a)+field[p+w+1]*a)*b)*.1
}

// Round the decorative perimeter in plan, independently from the playable
// cut. Smooth only the outside turns; limit inward motion at convex tips.
export function finishFrame(grid,source,inner=false){
 const {field,w,step,edge}=grid
 const smooth=field.slice(),scratch=field.slice()
 const sigma=inner ? .86 : 1.65
 const radius=Math.ceil(2.4*sigma/step),weights=[]
 for(let k=-radius;k<=radius;k++)weights.push(Math.exp(-.5*(k*step/sigma)**2))
 const sum=weights.reduce((a,b)=>a+b)
 for(let k=0;k<weights.length;k++)weights[k]/=sum
 function blur(src,dst,stride,limit){
  for(const p of edge){
   if(field[p]>limit)continue
   let v=0
   for(let k=0;k<weights.length;k++)v+=weights[k]*src[p+(k-radius)*stride]
   dst[p]=v
  }
 }
 blur(field,scratch,1,215)
 blur(scratch,smooth,w,185)
 // Reclaim the simplifier's exterior allowance on long straight runs.
 // Smooth union with the original survey keeps every protrusion protected.
 for(const p of edge){
  if(inner){
   // Soften the contact in plan without pulling the measured cut inward.
   // At a convex tip keep the larger of the two footprints.
   smooth[p]=Math.min(field[p],smooth[p])
   continue
  }
  smooth[p]=Math.min(field[p]+2,smooth[p])
  if(!source||field[p]<0)continue
  const x=grid.box.x+(p%w+.5)*step,z=grid.box.y+((p/w|0)+.5)*step
  const actual=distanceAt(source,x,z)*10
  const inset=Math.min(23,step*32)*T.MathUtils.smoothstep(field[p],0,35)
  const proposed=smooth[p]+inset
  const blend=Math.max(0,1-Math.abs(proposed-actual)/14)
  smooth[p]=Math.min(proposed,actual)-3.5*blend*blend
 }
 return {...grid,field:smooth}
}

// Intersect every perimeter cell with a metric contour. Non-overlapping
// triangles share a diagonal, including in narrow bays and disconnected islands.
function walkBand({edge,w,field,step},min,max,visit){
 function tri(a,b,c){
  const lo=Math.min(field[a],field[b],field[c])/10,hi=Math.max(field[a],field[b],field[c])/10
  if(hi>=min&&lo<max)visit(a,b,c,lo,hi)
 }
 for(const p of edge){
  if(field[p]>10*(max+step*1.5))continue
  tri(p,p+w,p+1);tri(p+1,p+w,p+w+1)
 }
}

export function surveyOutline(grid,height,margin){
 const {w,box,step,field}=grid,points=[],cut=margin*10
 // Ignore pockets entirely surrounded by merged survey regions.
 const open=new Uint8Array(field.length),queue=new Int32Array(field.length)
 let next=0,last=0
 function add(i){
  if(!open[i]&&field[i]>=cut){queue[last++]=i;open[i]=1}
 }
 add(0)
 while(next<last){
  const i=queue[next++]
  if(i%w)add(i-1)
  if(i%w<w-1)add(i+1)
  if(i>=w)add(i-w)
  if(i+w<field.length)add(i+w)
 }
 // Follow the union instead of bridging gaps between disconnected surveys.
 walkBand(grid,margin,margin,(a,b,c)=>{
  if(!open[a]&&!open[b]&&!open[c])return
  function cross(i,j){
   if((field[i]<cut)===(field[j]<cut))return
   const f=(cut-field[i])/(field[j]-field[i])
   const x=box.x+(T.MathUtils.lerp(i%w,j%w,f)+.5)*step
   const z=box.y+(T.MathUtils.lerp(i/w|0,j/w|0,f)+.5)*step
   points.push(-x,height(x,z)+.25,z)
  }
  cross(a,b);cross(b,c);cross(c,a)
 })
 return points
}

// Walk complete outer loops instead of projecting a planar UV over a corner.
// Endpoints are duplicated by triangle clipping. Give each side segment its
// own UV pair, including the two sides of the texture seam at the origin.
function unwrap(positions,walls){
 const uv=new Float32Array(positions.length/3*2),links=new Map()
 function key(i){
  return Math.round(positions[3*i]*1e4)+','+Math.round(positions[3*i+2]*1e4)
 }
 for(const wall of walls){
  for(const i of [wall[0],wall[1]]){
   const k=key(i)
   if(!links.has(k))links.set(k,[])
   links.get(k).push(wall)
  }
 }
 for(const first of walls){
  if(first.done)continue
  const ids=[]
  let wall=first,start=key(first[0]),length=0
  while(wall){
   wall.done=true
   const i=key(wall[0])===start?0:1
   const a=wall[i],b=wall[1-i]
   uv[2*a]=uv[2*wall[2+i]]=length
   length+=Math.hypot(positions[3*a]-positions[3*b],positions[3*a+2]-positions[3*b+2])
   uv[2*b]=uv[2*wall[3-i]]=length
   ids.push(...wall)
   start=key(b)
   wall=links.get(start).find(edge=>!edge.done)
  }
  for(const i of ids)uv[i*2+1]=length
 }
 return new T.BufferAttribute(uv,2)
}

// Extend the measured perimeter coordinates across the board. Separate
// charts let a rectangular outside frame surround a recessed inner contour.
// A short segment tree keeps this linear in the number of drawn samples
// up to the logarithmic nearest-edge search. Never pair loops by index.
function chart(positions,walls,arc){
 function build(list){
  let x0=Infinity,z0=Infinity,x1=-Infinity,z1=-Infinity
  for(const [a,b] of list){
   x0=Math.min(x0,positions[a*3],positions[b*3])
   x1=Math.max(x1,positions[a*3],positions[b*3])
   z0=Math.min(z0,positions[a*3+2],positions[b*3+2])
   z1=Math.max(z1,positions[a*3+2],positions[b*3+2])
  }
  const node={x0,x1,z0,z1}
  if(list.length<=10)node.list=list
  else{
   const axis=x1-x0>z1-z0?0:2
   list.sort((a,b)=>positions[a[0]*3+axis]-positions[b[0]*3+axis])
   const m=list.length>>1
   node.a=build(list.slice(0,m))
   node.b=build(list.slice(m))
  }
  return node
 }
 const tree=build(walls)
 let x,z,best,s,length
 function gap({x0,x1,z0,z1}){
  return Math.max(x0-x,0,x-x1)**2+Math.max(z0-z,0,z-z1)**2
 }
 function nearest(node){
  if(node.list){
   for(const [a,b] of node.list){
    const u=positions[3*a],v=positions[3*a+2]
    const dx=positions[3*b]-u,dz=positions[3*b+2]-v
    const f=T.MathUtils.clamp(((x-u)*dx+(z-v)*dz)/(dx*dx+dz*dz||1),0,1)
    const d=(x-u-f*dx)**2+(z-v-f*dz)**2
    if(d>=best)continue
    best=d
    s=T.MathUtils.lerp(arc.getX(a),arc.getX(b),f)
    length=arc.getY(a)
   }
  }else{
   let {a,b}=node
   if(gap(a)>gap(b))[a,b]=[b,a]
   nearest(a)
   if(gap(b)<best)nearest(b)
  }
 }
 return (i,data,k)=>{
  x=positions[3*i];z=positions[3*i+2]
  best=Infinity;s=length=0
  nearest(tree)
  data[k]=s
  data[k+1]=length
  return Math.sqrt(best)
 }
}

function boardCoordinates(g,positions,profile,walls,lip,outer){
 const arc=unwrap(positions,walls)
 const inner=chart(positions,walls.filter(([i])=>profile[2*i+1]===-4),arc)
 const outermost=chart(positions,walls.filter(([i])=>profile[2*i+1]===.5),arc)
 const axes=new Float32Array(lip.length*4),widths=new Float32Array(lip.length*2)
 for(let i=0;i<lip.length;i++){
  const v=profile[2*i+1],k=4*i
  if(v===1){
   const a=inner(i,axes,k)
   const d=outermost(i,axes,k+2)
   widths[2*i]=lip[i]>16?a:Math.max(0,lip[i])
   // The field is truncated away from the border of a wide rectangular base.
   widths[2*i+1]=outer-profile[2*i]>16?d:Math.max(0,outer-profile[2*i])
  }else{
   axes[k]=axes[k+2]=arc.getX(i)
   axes[k+1]=axes[k+3]=arc.getY(i)
  }
 }
 g.setAttribute('arc',arc)
 g.setAttribute('axes',new T.BufferAttribute(axes,4))
 g.setAttribute('widths',new T.BufferAttribute(widths,2))
}

// Topology is independent of elevation: surveyed earth above/below a level
// shoulder, a four-segment fillet, then a fascia down to a common base.
export function rimGeometry(grid,{margin,rimWidth,skirtDepth,bevel,rimElevation},floor,surface,source=grid){
 const {box,w,step,field}=grid
 const top=source.level+rimElevation,outer=margin+rimWidth
 const base=Math.min(source.low,floor,top)-skirtDepth
 // Equal angle samples round the upper edge through a full quarter circle.
 const breaks=Array.from({length:4},(_,i)=>outer-bevel*(1-Math.sin(i*Math.PI/8)))
 const positions=[],profile=[],indices=[],walls=[],vertices=new Map()
 const lip=[],insideBreaks=breaks.map(d=>outer-d).reverse()
 // The whole frame uses the same contact line, in every elevation mode.
 // Insert the wall 6 cm into the cut, independently of local depressions.
 const contactLine=surface===null?-.08:margin-.06
 const survey=i=>lip[i]+contactLine
 function vertex(x,y,z,d,v,s=distanceAt(source,x,z)-contactLine){
  const id=positions.length/3
  positions.push(x,y,z)
  profile.push(d,v)
  lip.push(s)
  return id
 }
 function point(p){
  let id=vertices.get(p)
  if(id===undefined){
   const d=field[p]/10
   id=vertex(box.x+(p%w+.5)*step,top,box.y+((p/w|0)+.5)*step,d,1)
   vertices.set(p,id)
  }
  return id
 }
 const distance=i=>profile[2*i]
 function contact(id,y){
  const x=positions[id*3],z=positions[id*3+2]
  return vertex(x,(surface?.(x,z)??y)+.015,z,distance(id),-1)
 }
 function clip(poly,d,keepOuter,wall=false,read=keepOuter?survey:distance){
  const out=[],ends=[]
  let a=poly.at(-1)
  for(const b of poly){
   const da=read(a),db=read(b)
   if((da<d)!==(db<d)){
    const f=(d-da)/(db-da)
    const coord=k=>T.MathUtils.lerp(positions[3*a+k],positions[3*b+k],f)
    const depth=read===distance?d:T.MathUtils.lerp(distance(a),distance(b),f)
    const id=vertex(coord(0),top,coord(2),depth,1,T.MathUtils.lerp(lip[a],lip[b],f))
    out.push(id);ends.push(id)
   }
   if((db>=d)===keepOuter)out.push(b)
   a=b
  }
  if(wall&&ends.length===2){
   const inside=keepOuter
   // Separate side vertices at the UV seam. Every quad is an exact
   // vertical extrusion of its own two endpoints to the common base.
   const [l,r]=ends.map(i=>vertex(positions[3*i],top,positions[3*i+2],d,inside?-4:.5))
   const bottom=i=>vertex(positions[i*3],base,positions[i*3+2],d,inside?-5:0)
   const L=bottom(l),R=bottom(r)
   walls.push([l,r,L,R])
   indices.push(l,r,L,r,R,L)
  }
  return out
 }
 function face(poly){
  for(let i=2;i<poly.length;i++)indices.push(poly[0],poly[i-1],poly[i])
 }
 // Only cap the vertical section. Never add horizontal ground beyond
 // the terrain in the game package, even in the adjustable margin.
 function cutEarth(a,b,c){
  const {field,heights,w,box,step}=source
  const ends=[]
  let i=c
  for(const j of [a,b,c]){
   const da=field[i]/10,db=field[j]/10
   if((da<margin)!==(db<margin)){
    const f=(margin-da)/(db-da)
    const x=box.x+(T.MathUtils.lerp(i%w,j%w,f)+.5)*step
    const z=box.y+(T.MathUtils.lerp(i/w|0,j/w|0,f)+.5)*step
    const end=vertex(x,base,z,margin,-2)
    const start=contact(end,T.MathUtils.lerp(heights[i],heights[j],f))
    ends.push(start,end)
   }
   i=j
  }
  if(ends.length){
   const [l,L,r,R]=ends
   walls.push([l,r,L,R])
   indices.push(l,L,r,r,L,R)
  }
 }
 if(surface!==null)walkBand(source,margin,margin,cutEarth)
 const fromLip=i=>lip[i]
 function plank(a,b,c){
  const lo=Math.min(field[a],field[b],field[c])*.1,hi=Math.max(field[a],field[b],field[c])*.1
  if(lo>=outer)return
  let poly=[point(a),point(b),point(c)]
  const da=survey(poly[0]),db=survey(poly[1]),dc=survey(poly[2])
  if(Math.max(da,db,dc)<contactLine)return
  if(Math.min(da,db,dc)<contactLine)poly=clip(poly,contactLine,true,true)
  if(hi>=outer)poly=clip(poly,outer,false,true)
  // Split the contact into equal-angle strips before the outer fillet.
  const near=Math.min(da,db,dc)-contactLine,far=Math.max(da,db,dc)-contactLine
  if(near<bevel&&far>=insideBreaks[0])for(const limit of insideBreaks){
   if(near>=limit||far<limit)continue
   face(clip(poly,limit,false,false,fromLip))
   poly=clip(poly,limit,true,false,fromLip)
  }
  if(hi>=breaks[0])for(const limit of breaks){
   if(lo>=limit||hi<limit)continue
   face(clip(poly,limit,false))
   poly=clip(poly,limit,true)
  }
  face(poly)
 }
 // Reject interior tiles before allocating vertices. Wide, uninterrupted wood
 // (e.g. rectangular bases) uses a fan with a shared full-resolution border.
 const size=8,reach=size*step*.75
 for(let j=0;j<grid.h-1;j+=size)for(let i=0;i<w-1;i+=size){
  const endX=Math.min(i+size,w-1),endZ=Math.min(j+size,grid.h-1)
  const x=(i+endX)>>1,z=(j+endZ)>>1,p=z*w+x
  const d=distanceAt(source,box.x+(x+.5)*step,box.y+(z+.5)*step)
  if(d<contactLine-reach||field[p]*.1>outer+reach+step)continue
  if(d>contactLine+bevel+reach&&field[p]*.1<breaks[0]-reach-step&&endX-i===size&&endZ-j===size){
   const center=point(p)
   function fan(a,b){indices.push(center,point(a),point(b))}
   for(let k=0;k<size;k++){
    const left=i+(j+k)*w,right=left+size,top=i+k+j*w,bottom=top+size*w
    fan(left,left+w);fan(right+w,right);fan(top+1,top);fan(bottom,bottom+1)
   }
  }else for(let y=j;y<endZ;y++)for(let x=i;x<endX;x++){
   const q=y*w+x
   plank(q,q+w,q+1);plank(q+1,q+w,q+w+1)
  }
 }
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.Float32BufferAttribute(positions,3))
 g.setAttribute('rim',new T.Float32BufferAttribute(profile,2))
 boardCoordinates(g,positions,profile,walls,lip,outer)
 // Horizontal displacement in radius units is sin(theta). Interpolating
 // its paired cosine in the shader keeps the two quarter rounds tangent.
 const facing=new Float32Array(lip.length*2)
 for(let i=0;i<lip.length;i++){
  const tag=profile[i*2+1]
  const x=positions[3*i],z=positions[3*i+2]
  const inner=tag<0||(tag===1&&lip[i]<bevel)
  if(inner||profile[2*i]>=breaks[0]-.001){
   const field=inner?source:grid,h=field.step
   const dx=distanceAt(field,x+h,z)-distanceAt(field,x-h,z)
   const dz=distanceAt(field,x,z+h)-distanceAt(field,x,z-h)
   const scale=(inner?-1:1)/(Math.hypot(dx,dz)||1)
   facing[i*2]=dx*scale
   facing[i*2+1]=dz*scale
  }
  lip[i]=tag===1?T.MathUtils.clamp(1-lip[i]/bevel,0,1):Number(tag<0)
 }
 g.setAttribute('facing',new T.BufferAttribute(facing,2))
 g.setAttribute('innerArc',new T.Float32BufferAttribute(lip,1))
 g.setIndex(indices)
 return {g,base,outer,top}
}
