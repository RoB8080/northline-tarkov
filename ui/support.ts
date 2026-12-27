import * as T from 'three'
import {distance,ringsOf,type Site} from './sections.ts'
export type XZ=[number,number]
const apron=(kind:string)=>kind==='opening_apron'||kind==='entrance_apron'
type Rings=XZ[][]
type XYZ=[number,number,number]
export interface Layers{
 building_sections?:import('./sections.ts').Sections
 street?:Record<'1F'|'ramp'|'B1',[XYZ,XYZ,XYZ][][]>
 structures?:[string,number,number,Rings[],string][]
 fences?:[string,[number,number,number,number][],string,('rail'|'plinth')?][]
 // Draw-only subdivision by original slope index, [safe faces, mine faces].
 bridge_paint?:Record<number,[[XYZ,XYZ,XYZ][],[XYZ,XYZ,XYZ][]]>
 surface_owners?:Record<number,[string,number]>
 surface_spans?:[number,number,string][]
 plates:[number,Rings[]][]
 slopes:[XYZ,XYZ,XYZ][]
 solids:[string,number,number,Rings[]][]
 skirts:[string,number,number,Rings][]
 portals:[string,string][]
}
function triangles(paths:Rings[],emit:(a:XZ,b:XZ,c:XZ)=>void){
 for(const poly of paths){
  const loops=poly.map(r=>r.map(([x,z])=>new T.Vector2(x,z)))
  if(!loops[0]?.length)continue
  const faces=T.ShapeUtils.triangulateShape(loops[0],loops.slice(1)),points=loops.flat().map(v=>v.toArray())
  for(const [i,j,k] of faces)emit(points[i],points[j],points[k])
 }
}
// Keep separate stacked surfaces at the same XZ. Missing street data must never
// select the native terrain thirty metres below the city.
export function supports(m:Layers,water?:[string,XYZ[][]][]){
 const array:number[]=[],bins=new Map<number,number[]>()
 const key=(x:number,z:number)=>x*65536+z
 function add(a:XYZ,b:XYZ,c:XYZ){
  const i=array.length
  array.push(...a,...b,...c)
  for(let x=Math.floor(Math.min(a[0],b[0],c[0])/12);x<=Math.floor(Math.max(a[0],b[0],c[0])/12);x++)
   for(let z=Math.floor(Math.min(a[2],b[2],c[2])/12);z<=Math.floor(Math.max(a[2],b[2],c[2])/12);z++){
    const k=key(x,z),l=bins.get(k)??[];l.push(i);bins.set(k,l)
   }
 }
 for(const [y,paths] of m.plates)triangles(paths,([x,z],[u,v],[s,t])=>add([x,y,z],[u,y,v],[s,y,t]))
 const slopeStart=array.length
 for(const [a,b,c] of m.slopes)add(a,b,c)
 // Street triangles replace the coarser support drawing, but keep it for gaps in queries.
 const streetStart=array.length
 if(m.street)for(const band of ['1F','ramp'] as const)
  for(const group of m.street[band])for(const tri of group)add(...tri)
 const basementStart=array.length
 if(m.street)for(const group of m.street.B1)for(const tri of group)add(...tri)
 // Some flooded tunnel segments have only a surveyed water surface.
 // Use it for B1 focus in deck gaps without duplicating its transparent draw.
 const waterStart=array.length
 if(water)for(const [,faces] of water)for(const [a,b,c] of faces)add(a,b,c)
 function support(x:number,z:number,near?:number,floor?:number){
  let streetHit=false
  let value:number|undefined
  for(const i of bins.get(key(Math.floor(x/12),Math.floor(z/12)))??[]){
   if(i>=waterStart&&(floor!==-1||value!=null))continue
   if(floor!=null&&m.street){
    if(floor<0?i>=streetStart&&i<basementStart:i<streetStart||i>=basementStart)continue
   }else if(near==null&&i>=basementStart)continue
   const X=array[i],Z=array[i+2],dx=x-X,dz=z-Z
   const a=array[i+3]-X,b=array[i+5]-Z,c=array[i+6]-X,d=array[i+8]-Z,det=a*d-b*c
   if(Math.abs(det)<1e-8)continue
   const u=(dx*d-dz*c)/det,v=(a*dz-b*dx)/det
   if(u< -1e-8||v< -1e-8||u+v>1+1e-8)continue
   if(i>=streetStart&&!streetHit){streetHit=true;value=undefined}
   const y=array[i+1]*(1-u-v)+array[i+4]*u+array[i+7]*v
   if(value==null||(near==null?y>value:Math.abs(y-near)<Math.abs(value-near)))value=y
  }
  return value
 }
 // A surveyed slope is always queryable, but must have just one owner
 // in the draw buffers. Send approaches to the painted deck and frames,
 // shells and raised platforms to the solid obstacle pass.
 let deck=m.street?array.slice(streetStart,basementStart):array
 if(!m.street&&m.surface_spans?.length){
  const solid=new Uint8Array(m.slopes.length)
  for(const [first,count,kind] of m.surface_spans)if(!apron(kind))solid.fill(1,first,first+count)
  deck=array.filter((_,i)=>i<slopeStart||!solid[Math.floor((i-slopeStart)/9)])
 }
 return {support,array:deck,basement:array.slice(basementStart,waterStart)}
}
export function obstacles(m:Layers,sample:(x:number,z:number)=>number|undefined,sites:Site[]=[]){
 const pos:number[]=[],colors:number[]=[],parts:[number,string,string][]=[]
 const color=new T.Color(),ids:number[]=[],vertices=new Map<string,number>()
 function put([x,z]:XZ,y:number){
  const key=x+','+z+','+y
  let id=vertices.get(key)
  if(id==null){
   id=pos.length/3;vertices.set(key,id)
   pos.push(-x,y,z);colors.push(color.r,color.g,color.b)
  }
  ids.push(id)
 }
 function side(a:XZ,b:XZ,low:number,l:number,h:number){
  put(a,low);put(b,low);put(b,h);put(b,h);put(a,l);put(a,low)
 }
 // Plinths belong to the ground floor even where their vertices descend
 // below B1 on a slope. Never share their vertices across owners.
 const spans:number[][]=[],warnings:[number,number][]=[]
 const owners=new Map(sites.map(site=>[site.key,site.id]))
 let lastOwner:string|undefined
 for(const [id,h,low,edges] of m.skirts){
  if(id!==lastOwner){vertices.clear();lastOwner=id}
  const start=pos.length/3,owner=owners.get(id)
  parts.push([ids.length/3,'skirt',id])
  color.set('#534e42')
  for(const line of edges)for(let j=1;j<line.length;j++)side(line[j-1],line[j],low,h,h)
  if(owner)spans.push([start,pos.length/3,owner,1])
 }
 m.solids.forEach(([kind,low,top,paths],i)=>{
  vertices.clear();parts.push([ids.length/3,kind,String(i+1)])
  const hard=kind==='hard'
  const height=(q:XZ)=>{
   if(hard)return top
   const ground=sample(...q)
   return ground==null?top:Math.min(top,Math.max(low+.1,ground+.2+(top-ground)*.42))
  }
  color.set(hard?'#55564f':'#484941')
  triangles(paths,(a,b,c)=>{
   const center:XZ=[(a[0]+b[0]+c[0])/3,(a[1]+b[1]+c[1])/3]
   const peak=hard?top:Math.min(top,height(center)+Math.min(1.2,(top-low)*.23))
   for(const [p,q] of [[a,b],[b,c],[c,a]]){
    put(p,height(p));put(q,height(q));put(center,peak)
   }
  })
  vertices.clear();color.set(hard?'#3d403b':'#343631')
  for(const poly of paths)for(const line of poly)for(let j=1;j<line.length;j++){
   const a=line[j-1],b=line[j]
   side(a,b,low,height(a),height(b))
  }
 })
 // World altitudes already include the terrain. Never apply the DEM twice.
 const caps=new Map<string,import('./sections.ts').Cap>()
 const structures=[...m.structures??[]]
 for(const s of [...m.building_sections?.surfaces??[],...m.building_sections?.shells_and_caps??[]]){
  const id=s.surface_id??s.id??'cap-'+caps.size
  caps.set(id,s)
  const rings=ringsOf(s.footprint??s.polygon) as XZ[][]
  if(rings.length&&!structures.some(a=>a[4]===id))structures.push(['shell',s.bottom_y,s.top_y,[rings],id])
 }
 for(const [kind,low,top,paths,id] of structures){
  const cap=caps.get(id),ring=paths[0]?.[0]??[],start=pos.length/3
  const center=ring.reduce((p,q)=>({x:p.x+q[0]/ring.length,z:p.z+q[1]/ring.length}),{x:0,z:0})
  const site=cap?sites.find(s=>s.key===cap.building_id):m.building_sections?undefined:
   ['warehouse','cover','bunker','guard','shell'].includes(kind)?sites.find(s=>distance(s,center)===0&&top>s.levels[0].floor_y+1.2):undefined
  const shell=!!site||kind==='bunker'||kind==='warehouse'||kind==='shell'
  vertices.clear();parts.push([ids.length/3,kind,id])
  color.set(({station:'#978976',warehouse:'#847764',helicopter:'#697653',portal:'#746853',
   tank:'#697067',vehicle:'#626655',platform:'#64615b',cover:'#706d61'} as Record<string,string>)[kind]??'#817c6d')
  if(shell)color.set('#ebe4cd')
  triangles(paths,(a,b,c)=>{put(a,top);put(b,top);put(c,top)})
  vertices.clear()
  if(shell)color.set('#717576')
  else color.multiplyScalar(.59)
  for(const poly of paths)for(const line of poly)for(let i=1;i<line.length;i++)side(line[i-1],line[i],low,top,top)
  if(site){
   const upper=cap?.top_y??top
   const threshold=site.levels.find(l=>upper<=l.floor_y+.05)?.ordinal??99
   spans.push([start,pos.length/3,site.id,cap?.is_cap?99:threshold])
  }
 }
 // Surveyed decks and open frames use the existing double-sided obstacle batch.
 for(const [first,count,kind] of m.surface_spans??[]){
  if(!m.street&&apron(kind))continue
  const start=pos.length/3
  vertices.clear();parts.push([ids.length/3,kind,String(first)])
  color.set(kind==='bridge'||kind==='raised_deck'?'#777569':'#a09c90')
  const mines:[XYZ,XYZ,XYZ][]=[]
  for(let i=first;i<first+count;i++){
   const split=kind==='bridge'&&m.bridge_paint?.[i]
   if(split){
    for(const tri of split[0])for(const [x,y,z] of tri)put([x,z],y)
    mines.push(...split[1])
   }else for(const [x,y,z] of m.slopes[i])put([x,z],y)
  }
  // Do not stack a decal over the original deck or interpolate across its seam.
  if(mines.length){
   vertices.clear()
   const from=pos.length/3
   for(const tri of mines)for(const [x,y,z] of tri)put([x,z],y)
   warnings.push([from,pos.length/3])
  }
  const owner=m.surface_owners?.[first],bid=owner&&owners.get(owner[0])
  if(owner&&bid)spans.push([start,pos.length/3,bid,owner[1]])
 }
 for(const [kind,profile,id,feature] of m.fences??[]){
  vertices.clear();parts.push([ids.length/3,feature??'wall_'+kind,id])
  const rail=feature==='rail'
  color.set(rail?'#91978f':feature==='plinth'?'#55544e':kind==='low_wall'||kind==='half_wall'?'#535a59':kind==='mid_wall'?'#61686a':'#717576')
  const fixed=({low_wall:.68,half_wall:.68,mid_wall:1.40,full_wall:2.8} as Record<string,number>)[kind]
  for(let i=1;i<profile.length;i++){
   const [x,z,y,h0]=profile[i-1],[u,v,t,k0]=profile[i]
   const h=fixed??h0,k=fixed??k0
   const len=Math.hypot(u-x,v-z)
   if(len<.001)continue
   const half=rail?.045:.12
   const dx=(v-z)*half/len,dz=(x-u)*half/len
   const lowA=rail?y+h-.09:y-.12,lowB=rail?t+k-.09:t-.12
   if(rail){
    const steps=Math.ceil(len/2.5)
    for(let j=i===1?0:1;j<=steps;j++){
     const f=j/steps,px=x+(u-x)*f,pz=z+(v-z)*f,base=y+(t-y)*f,top=base+h+(k-h)*f
     side([px+dx,pz+dz],[px-dx,pz-dz],base,top,top)
     side([px-dz,pz+dx],[px+dz,pz-dx],base,top,top)
    }
   }
   const a:XZ=[x+dx,z+dz],b:XZ=[u+dx,v+dz],c:XZ=[x-dx,z-dz],d:XZ=[u-dx,v-dz]
   for(const [l,r] of [[a,b],[c,d]]){
    put(l,lowA);put(r,lowB);put(l,y+h)
    put(r,lowB);put(r,t+k);put(l,y+h)
   }
   put(a,y+h);put(c,y+h);put(b,t+k);put(b,t+k);put(c,y+h);put(d,t+k)
   if(i===1)side(a,c,lowA,y+h,y+h)
   if(i===profile.length-1)side(b,d,lowB,t+k,t+k)
  }
 }
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.Float32BufferAttribute(pos,3))
 g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
 const section=new Float32Array(pos.length/3*2)
 for(const [a,b,id,l] of spans)for(let i=a;i<b;i++){section[i*2]=id;section[i*2+1]=l}
 g.setAttribute('section',new T.BufferAttribute(section,2))
 if(warnings.length){
  const hazard=new Uint8Array(pos.length/3)
  for(const [from,to] of warnings)hazard.fill(1,from,to)
  g.setAttribute('deckMine',new T.BufferAttribute(hazard,1))
 }
 g.setIndex(ids)
 g.userData.parts=parts
 return g
}
