import type {Site} from './sections.ts'
import type {Feature} from './types.ts'

// Approximate the apparent height of a vertical extension as a fraction
// of the visible span at the camera target. Preserve the playable volume.
export function fadeBand(range:number,pitch:number,fov:number,exterior=false){
 const span=2*range*Math.tan(fov*Math.PI/360)/Math.max(.01,Math.cos(pitch*Math.PI/180))
 return exterior?[1e6,1e6+1]:[Math.max(10,.055*span),Math.max(20,.14*span)]
}

export function towerBases(sites:Site[]){
 const bases=new Map<number,number>()
 for(const site of sites){
  const y=site.playable_top_y??Math.max(...site.levels.flatMap(l=>[l.ceiling_y,...l.ceiling_patches?.map(p=>p.y)??[]]))
  if(site.covers?.some(faces=>faces.some(tri=>tri.some(p=>p[1]>y+20))))bases.set(site.id,y)
 }
 return bases
}

// Older binary batches merged adjacent low/mid/full walls. Recover only
// surveyed low/mid vertices using both endpoints and their real altitudes.
export function softenSills(features:Feature[],spans:[number,number][],positions:Float32Array,tint:Float32Array){
 const levels=new Map<number,Map<number,number>>()
 for(const f of features){
  const gain=(f.kind==='low_wall'||f.kind==='half_wall') ? .48 : f.kind==='mid_wall' ? .72 : 1
  if(gain===1)continue
  for(const [x,z,u,v,lo,hi] of f.profile??[]){
   for(const [a,b] of [[x,z],[u,v]]){
    const key=Math.round(a*1000)*1e7+Math.round(b*1000)
    let column=levels.get(key)
    if(!column)levels.set(key,column=new Map())
    column.set(Math.round(lo*1000),gain)
    column.set(Math.round(hi*1000),gain)
   }
  }
 }
 if(!levels.size)return
 function at(i:number){
  const col=levels.get(-Math.round(positions[i]*1000)*1e7+Math.round(positions[i+2]*1000))
  return col?.get(Math.round(positions[i+1]*1000))??1
 }
 for(const [start,end] of spans)for(let i=start*3;i<end*3;i+=9){
  const gain=Math.max(at(i),at(i+3),at(i+6))
  if(gain<1)for(let j=i;j<i+9;j++)tint[j]*=gain
 }
}
