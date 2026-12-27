import {Box3,Ray,Vector3} from 'three'
import {contains} from './model.ts'
import type {Site} from './sections.ts'
import type {Vec} from './types.ts'

type Point={x:number;y:number;z:number}
type Volume={sealedAt?:Site['levels'][number]['sealedAt'];site:Site;bounds:Box3;polygon?:Vec[][];triangles?:Vec[][]}

// Level footprints are multipolygons. Older packs also use a single contour.
function polygons(raw:unknown,fallback:Vec[][]):Vec[][][]{
 if(!Array.isArray(raw)||!raw.length)return fallback.map(r=>[r])
 if(typeof raw[0]?.[0]==='number')return [[raw]]
 if(typeof raw[0]?.[0]?.[0]==='number')return [raw]
 return raw
}

// Intersect the roof plane first, then the facades within the storey's Y
// interval. The box alone would falsely pick rotated corners and courtyards.
function prism(ray:Ray,bounds:Box3,polygon:Vec[][],limit:number){
 const o=ray.origin,d=ray.direction
 const start=Math.max(0,(bounds.max.y-o.y)/d.y),end=Math.min(limit,(bounds.min.y-o.y)/d.y)
 if(start>end)return Infinity
 const p=[o.x+d.x*start,o.z+d.z*start]
 if(contains(p,polygon[0])&&!polygon.some((r,i)=>i>0&&contains(p,r)))return start
 let nearest=Infinity
 for(const ring of polygon){
  let a=ring[ring.length-1]
  for(const b of ring){
   const ex=b[0]-a[0],ez=b[1]-a[1],det=d.x*ez-d.z*ex
   if(Math.abs(det)>1e-10){
    const x=a[0]-o.x,z=a[1]-o.z,t=(x*ez-z*ex)/det,u=(x*d.z-z*d.x)/det
    if(t>=start&&t<=end&&u>=0&&u<=1)nearest=Math.min(nearest,t)
   }
   a=b
  }
 }
 return nearest
}

export function focusRay(sites:Site[]){
 const volumes:Volume[]=[]
 const a=new Vector3(),b=new Vector3(),c=new Vector3(),hit=new Vector3(),ray=new Ray()
 for(const site of sites){
  if(!site.levels.some(l=>l.ordinal>0))continue
  for(const l of site.levels){
   if(l.ordinal<1||!(l.ceiling_y>l.floor_y))continue
   const bottom=Math.min(l.floor_y,...l.floor_patches?.map(p=>p.y)??[])
   const top=Math.max(l.ceiling_y,...l.ceiling_patches?.map(p=>p.y)??[])
   for(const polygon of polygons(l.footprint,site.rings)){
    if(!polygon[0]?.length)continue
    const bounds=new Box3()
    for(const [x,z] of polygon[0])bounds.expandByPoint(a.set(x,bottom,z))
    bounds.max.y=top
    volumes.push({site,bounds,polygon,sealedAt:l.sealedAt})
   }
  }
  // Keep the original roof/upper mesh even while the renderer hides it.
  for(const triangles of site.covers??[]){
   const bounds=new Box3()
   for(const face of triangles)for(const p of face)bounds.expandByPoint(a.fromArray(p))
   volumes.push({site,bounds,triangles})
  }
 }
 return (eye:Point,target:Point,only?:Site)=>{
  ray.origin.copy(eye)
  ray.direction.copy(target).sub(ray.origin)
  if(ray.direction.y>=-1e-8)return
  let limit=ray.direction.length(),nearest:Site|undefined
  ray.direction.normalize()
  for(const {site,bounds,polygon,triangles,sealedAt} of volumes){
   if(only&&site!==only||!ray.intersectsBox(bounds))continue
   let t=Infinity
   if(polygon)t=prism(ray,bounds,polygon,limit)
   else if(triangles)for(const [v,w,q] of triangles){
    if(ray.intersectTriangle(a.fromArray(v),b.fromArray(w),c.fromArray(q),false,hit))
     t=Math.min(t,hit.distanceTo(ray.origin))
   }
   if(t<limit){
    ray.at(t,hit)
    if(sealedAt?.(hit.x,hit.z,hit.y))continue
    limit=t;nearest=site
   }
  }
  return nearest
 }
}
