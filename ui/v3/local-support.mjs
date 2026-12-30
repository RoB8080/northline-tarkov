import * as T from 'three'
import clipping from 'polygon-clipping'

// All coordinates here are survey XYZ, before the scene reflection. Use the
// same planes, containment test and support ranking on CPU and GPU.
const step=2
const width=1024
function faces(polygon){
 const rings=polygon.map(r=>r.map(([x,z])=>new T.Vector2(x,z)))
 const indices=T.ShapeUtils.triangulateShape(rings[0],rings.slice(1))
 const flat=rings.flat()
 return indices.map(t=>t.map(i=>flat[i]))
}

// A merged survey can end at the foot of a ramp. Follow an upward-facing
// walkable triangle only from a surveyed vertex of matching height. Stop
// at the first level landing, never chain across other floors or facades.
export function rampSupports(level,index,rows){
 const extra=[],a=new T.Vector3(),b=a.clone(),c=a.clone(),cross=a.clone(),edge=a.clone()
 const key=v=>v.toArray().map(x=>Math.round(x*100)).join('/')
 for(const {i,g,mt} of rows){
  if(i.cut_floor!==index||!['stairs','floor','structure','wall'].includes(i.category))continue
  const p=g.attributes.position,ix=g.index.array,ramps=[],flats=[]
  for(let k=0;k<ix.length;k+=3){
   a.fromBufferAttribute(p,ix[k]).applyMatrix4(mt)
   b.fromBufferAttribute(p,ix[k+1]).applyMatrix4(mt)
   c.fromBufferAttribute(p,ix[k+2]).applyMatrix4(mt)
   cross.subVectors(b,a).cross(edge.subVectors(c,a))
   const area=cross.length()
   if(area<.5||cross.y<.8*area)continue
   const span=Math.max(a.distanceTo(b),a.distanceTo(c),b.distanceTo(c))
   const rise=Math.max(a.y,b.y,c.y)-Math.min(a.y,b.y,c.y)
   const flat=rise<.08
   if(flat?span>9:rise<.35||rise>4||area/span<.65)continue
   const verts=[a.clone(),b.clone(),c.clone()]
   const keys=verts.map(key)
   if(flat){flats.push({verts,keys});continue}
   let anchor,missing=false
   for(const v of verts){
    const h=level.support.at(v.x,v.z,v.y)
    if(!h)missing=true
    else if(Math.abs(h.floor_y-v.y)<.18)anchor=h
   }
   if(anchor&&missing)ramps.push({verts,keys,anchor})
  }
  const ends=new Map()
  function add(verts,anchor){
   const triangle=verts.map(v=>v.toArray())
   extra.push({...anchor,triangles_xyz:[triangle],footprint:[[verts.map(v=>[v.x,v.z])]]})
  }
  for(const {verts,keys,anchor} of ramps){
   add(verts,anchor)
   for(const k of keys)ends.set(k,anchor)
  }
  // A triangulated landing may fan out from a single shared corner.
  for(const {verts,keys} of flats){
   const shared=keys.find(k=>ends.has(k))
   if(shared)add(verts,ends.get(shared))
  }
 }
 return extra
}

export function supportField(patches){
 if(!patches?.length)return
 const planes=[]
 let minX=Infinity,minZ=Infinity,maxX=-Infinity,maxZ=-Infinity
 let bottom=Infinity,low=Infinity,top=-Infinity,ceiling=-Infinity
 function add(p,polygon,dx=0,dz=0,x=0,z=0,y=p.floor_y){
  for(const [a,b,c] of faces(polygon)){
   const u=b.x-a.x,v=b.y-a.y,r=c.x-a.x,s=c.y-a.y,d=u*s-v*r
   if(Math.abs(d)<1e-9)continue
   const base=y+dx*(a.x-x)+dz*(a.y-z)
   const offsets=[p.ceiling_y-p.floor_y,p.floor_cut_y-p.floor_y,p.permission??(p.low_cut_y-p.floor_y)]
   for(const q of [a,b,c]){
    minX=Math.min(minX,q.x);minZ=Math.min(minZ,q.y)
    maxX=Math.max(maxX,q.x);maxZ=Math.max(maxZ,q.y)
    const h=base+dx*(q.x-a.x)+dz*(q.y-a.y)
    bottom=Math.min(bottom,h);low=Math.min(low,h+offsets[2])
    top=Math.max(top,h+Math.min(offsets[0],offsets[1]))
    ceiling=Math.max(ceiling,h+offsets[0])
   }
   planes.push({a,b,c,data:[a.x,a.y,dx,dz,s/d,-r/d,-v/d,u/d,base,...offsets]})
  }
 }
 for(const p of patches){
  if(!p.triangles_xyz?.length){
   for(const poly of p.footprint)add(p,poly)
   continue
  }
  for(const [[x,y,z],[X,Y,Z],[u,v,w]] of p.triangles_xyz){
   const d=(X-x)*(w-z)-(Z-z)*(u-x)
   if(Math.abs(d)<1e-9)continue
   const dx=((Y-y)*(w-z)-(v-y)*(Z-z))/d,dz=((X-x)*(v-y)-(u-x)*(Y-y))/d
   // Clip measured triangles to the surveyed outline, including inner rings.
   for(const poly of clipping.intersection(p.footprint,[[[x,z],[X,Z],[u,w],[x,z]]]))add(p,poly,dx,dz,x,z,y)
  }
 }
 if(!planes.length)return
 const cols=1+Math.floor((maxX-minX)/step),rows=1+Math.floor((maxZ-minZ)/step)
 if(cols*rows>1e6)throw RangeError('Oversized local support field')
 const grid=new Array(cols*rows)
 const col=x=>Math.floor((x-minX)/step),row=z=>Math.floor((z-minZ)/step)
 for(const t of planes){
  const {a,b,c}=t
  const i=col(Math.min(a.x,b.x,c.x)),I=col(Math.max(a.x,b.x,c.x))
  const j=row(Math.min(a.y,b.y,c.y)),J=row(Math.max(a.y,b.y,c.y))
  for(let k=j;k<=J;k++)for(let m=i;m<=I;m++)(grid[k*cols+m]??=[]).push(t)
 }
 function at(x,z,y,allow=0){
  const i=col(x),j=row(z)
  if(i<0||j<0||i>=cols||j>=rows)return
  let result,best=Infinity
  for(const {data:t} of grid[j*cols+i]??[]){
   const dx=x-t[0],dz=z-t[1],u=t[4]*dx+t[5]*dz,v=t[6]*dx+t[7]*dz
   if(u<-.0001||v<-.0001||u+v>1.0001)continue
   const h=t[8]+dx*t[2]+dz*t[3],gap=y-h
   if(allow&&(!(allow&t[11])||gap<-.35||gap>t[9]))continue
   const score=Math.abs(gap)+(gap<-.35?10000:0)
   if(score>=best)continue
   best=score
   result={floor_y:h,ceiling_y:h+t[9],floor_cut_y:h+t[10],low_cut_y:h+t[11]}
  }
  return result
 }
 return {at,planes,grid,minX,minZ,cols,rows,bottom,low,top,ceiling}
}

// A pair of opposed short flights can cross a trench without changing
// storey. Use actual tread surfaces and both feet, never the stairs label
// alone: the same category also contains handrails and stairwell walls.
export function markWalkovers(levels,rows){
 const a=new T.Vector3(),b=a.clone(),c=a.clone(),u=a.clone(),v=a.clone()
 function scan({g,mt},visit){
  const p=g.attributes.position,ix=g.index.array
  for(let j=0;j<ix.length;j+=3){
   a.fromBufferAttribute(p,ix[j]).applyMatrix4(mt)
   b.fromBufferAttribute(p,ix[j+1]).applyMatrix4(mt)
   c.fromBufferAttribute(p,ix[j+2]).applyMatrix4(mt)
   if(Math.max(a.y,b.y,c.y)-Math.min(a.y,b.y,c.y)>.035)continue
   const area=u.subVectors(b,a).cross(v.subVectors(c,a)).y*.5
   if(area>.01&&visit(area))return true
  }
  return false
 }
 function supported(foot,y){
  const ray=new T.Ray(new T.Vector3(foot.x,y+.24,foot.z),new T.Vector3(0,-1,0))
  return rows.some(row=>{
   const {i}=row
   if(!['structure','floor'].includes(i.category)||i.cut_role!=='structure'||i.minY>y+.22||i.maxY<y-.22)return false
   const [x,,z]=i.aabb_min,[X,,Z]=i.aabb_max
   return foot.x>=x&&foot.x<=X&&foot.z>=z&&foot.z<=Z&&scan(row,()=>
    Math.abs(a.y-y)<.22&&!!ray.intersectTriangle(a,b,c,false,u))
  })
 }
 const flights=[]
 for(const row of rows){
  const {i}=row,l=levels[i.cut_floor]
  if(!l||i.category!=='stairs'||i.cut_role!=='structure'||i.shellSlot||
     Math.abs(i.minY-l.y)>.22||i.maxY<=l.low||i.maxY>Math.min(l.cut,l.y+1.8))continue
  const treads=new Map()
  scan(row,area=>{
   const h=Math.round((a.y+b.y+c.y)/.15)
   let t=treads.get(h)
   if(!t)treads.set(h,t={center:new T.Vector3(),area:0,faces:[]})
   t.center.addScaledVector(u.copy(a).add(b).add(c),area/3)
   t.area+=area
   t.faces.push(new T.Triangle(a.clone(),b.clone(),c.clone()))
  })
  const steps=[...treads.values()].filter(t=>t.area>=.10)
  for(const t of steps)t.center.divideScalar(t.area)
  steps.sort((a,b)=>a.center.y-b.center.y)
  if(steps.length<3)continue
  const foot=steps[0].center,top=steps.at(-1)
  if(foot.y>l.y+.32||top.center.y<i.maxY-.08||top.area<.35||
     steps.some((s,j)=>j&&(s.center.y-steps[j-1].center.y>.32||s.center.distanceTo(steps[j-1].center)>1.25)))continue
  const dir=new T.Vector2(top.center.x-foot.x,top.center.z-foot.z)
  if(dir.length()<.5)continue
  flights.push({i,foot,top,dir:dir.normalize()})
 }
 // A short stride across a narrow grate joint is valid. Keep the native
 // gap between the triangles, and use less than one tread of tolerance.
 function touches(t,s){
  return t.faces.some(r=>s.faces.some(q=>[r.a,r.b,r.c].some(p=>q.closestPointToPoint(p,u).distanceTo(p)<.22)))
 }
 for(const f of flights)for(const g of flights){
  if(f===g||f.i.walkover||g.i.walkover||f.i.cut_floor!==g.i.cut_floor||g.dir.dot(f.dir)>-.85||
     Math.abs(f.top.center.y-g.top.center.y)>.08||f.top.center.distanceTo(g.top.center)>1.6||
     !(touches(f.top,g.top)||touches(g.top,f.top)))continue
  const y=levels[f.i.cut_floor].y
  if(supported(f.foot,y)&&supported(g.foot,y))f.i.walkover=g.i.walkover=true
 }
}

// Two independent permissions: a climb can include thin stair plates
// marked overhead, but a hall can never bring back a suspended roof.
export function verticalPart(i){
 if(!i.building_id||i.cut_role==='interior_prop')return 0
 if(i.category==='stairs')return i.maxY-i.minY<=.45?2:1
 if(i.category==='floor'&&i.maxY-i.minY<=.45&&i.aabb_min){
  const [x,,z]=i.aabb_min,[X,,Z]=i.aabb_max
  if(Math.max(X-x,Z-z)<=4.5&&Math.min(X-x,Z-z)<=3)return 2
 }
 if(i.cut_role!=='structure')return 0
 if(i.category==='structure'||i.category==='wall')return 3
 return i.category==='column'||i.category==='pillar'?4:0
}

// Keep passage permissions separate from support heights. A tall shaft
// never becomes a floor, a proxy plane, or a reason to expose an upper deck.
export function verticalField(b,index){
 const ord=b.ordinals[index],next=b.ordinals[index+1],bands=[]
 function band(footprint,y,top,kind,landing=top){
  if(!footprint?.length||!Number.isFinite(y)||!Number.isFinite(top)||top<=y)return
  // Reuse the support texture's plane layout. The last relative component
  // is a permission bit (1 = flight, 2 = clear volume), not a lower cut.
  bands.push({footprint,floor_y:y,ceiling_y:top,floor_cut_y:landing,permission:kind})
 }
 for(const s of b.stair_spans??[]){
  if(s.from_ordinal===ord&&next!=null&&s.to_ordinal===next&&s.landing_y>s.base_y)
   band(s.footprint,s.base_y,s.upper_limit_y,1,s.landing_y)
 }
 for(const v of b.vertical_voids??[])if(v.ordinal===ord)band(v.footprint,v.floor_y,v.clear_top_y,2)
 if(!bands.length)return
 const f=supportField(bands)
 if(!f)return
 f.top=f.ceiling
 f.bounds=bands.flatMap(p=>p.footprint.map(([rim])=>{
  let x=Infinity,z=Infinity,X=-Infinity,Z=-Infinity
  for(const [a,c] of rim){x=Math.min(x,a);X=Math.max(X,a);z=Math.min(z,c);Z=Math.max(Z,c)}
  return {x,z,X,Z,min:p.floor_y-.35,max:p.ceiling_y,kind:p.permission}
 }))
 return f
}

// A cell contains references to exact triangles, not a rasterised maximum.
// One immutable float texture for the scene. Zero is the no-patches sentinel.
export function supportTexture(buildings){
 const data=[0,0,0,0]
 for(const b of buildings)for(const l of b.levels){
  for(const field of ['support','vertical']){
   const f=l[field]
   if(!f)continue
   const pointers=new Map()
   for(const t of f.planes){
    pointers.set(t,data.length/4)
    data.push(...t.data)
   }
   f.ref=l[field+'Ref']=data.length/4
   data.push(f.minX,f.minZ,f.cols,f.rows)
   const start=data.length
   data.length+=4*f.grid.length
   data.fill(0,start)
   f.grid.forEach((cell,i)=>{
    data[start+4*i]=data.length/4
    data[start+4*i+1]=cell.length
    // Spare components reject the wrong category and everything above
    // the highest permission before any per-triangle texture fetches.
    if(field==='vertical'){
     data[start+4*i+2]=cell.reduce((bits,t)=>bits|t.data[11],0)
     data[start+4*i+3]=cell.reduce((top,t)=>Math.max(top,t.data[8]+t.data[9]),-Infinity)
    }
    for(let k=0;k<cell.length;k+=4)for(let j=k;j<k+4;j++)data.push(pointers.get(cell[j])??0)
   })
  }
 }
 if(data.length===4)return null
 const height=Math.ceil(data.length/(4*width))
 if(height>4096)throw RangeError('Local support table too large')
 const pixels=new Float32Array(width*height*4)
 pixels.set(data)
 const texture=new T.DataTexture(pixels,width,height,T.RGBAFormat,T.FloatType)
 texture.needsUpdate=true
 return texture
}

export const supportGLSL=`
uniform highp sampler2D localSupport;
vec4 supportRow(int i){
 return texelFetch(localSupport,ivec2(i%1024,i/1024),0);
}
bool fieldAt(int ref,vec3 p,int allow,out vec4 limits){
 limits=vec4(0.);
 if(ref==0)return false;
 vec4 grid=supportRow(ref);
 ivec2 g=ivec2(floor((p.xz-grid.xy)/2.));
 if(any(lessThan(g,ivec2(0)))||any(greaterThanEqual(g,ivec2(grid.zw))))return false;
 vec4 bin=supportRow(ref+1+g.y*int(grid.z)+g.x);
 if(allow!=0&&((allow&int(bin.z))==0||p.y>bin.w))return false;
 ivec2 cell=ivec2(bin.xy);
 float best=1e8;
 vec4 ids;
 for(int i=0;i<cell.y;i++){
  if(i%4==0)ids=supportRow(cell.x+i/4);
  int k=int(ids[i%4]);
  vec4 a=supportRow(k),b=supportRow(k+1);
  vec2 d=p.xz-a.xy;
  float u=dot(b.xy,d),v=dot(b.zw,d);
  if(u<-.0001||v<-.0001||u+v>1.0001)continue;
  vec4 t=supportRow(k+2);
  float y=t.x+dot(a.zw,d),gap=p.y-y;
  if(allow!=0&&((allow&int(t.w))==0||gap<-.35||gap>t.y))continue;
  float score=abs(gap)+(gap<-.35?10000.:0.);
  if(score>=best)continue;
  best=score;
  limits=vec4(y,y+t.yzw);
 }
 return best<1e8;
}
bool supportAt(int ref,vec3 p,out vec4 limits){return fieldAt(ref,p,0,limits);}
`
