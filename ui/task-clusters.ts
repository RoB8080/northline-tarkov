import {across} from './marker-level.ts'
import {goalDone} from './objectives.ts'
import {hitGrid} from './overlay-cache.ts'
import type {Goal,Log} from './types.ts'
import type {Hit} from './overlay.ts'

export type TaskProjection<T>={sx:number;sy:number;bx:number;by:number;point:Goal;anchor:T}
type Group<T>={sx:number;sy:number;w:number;h:number;ghost:boolean;priority:boolean;rows:TaskProjection<T>[]}
const radius=28

// Use CSS pixels at the tip of the beacon, before moving labels to avoid
// other markers. A chain of short gaps must not swallow a distant objective.
export function clusterTasks<T>(points:TaskProjection<T>[],cuts?:ReadonlyMap<number,number>,global?:number){
 const grid=hitGrid<Group<T>>()
 for(const row of points){
  const {sx,sy,point:p}=row
  const ghost=across(p,cuts,global)
  const group=grid.nearby(sx,sy,radius,radius).find(g=>{
   const q=g.rows[0].point
   return p.task===q.task&&p.floor===q.floor&&!!p.preview===!!q.preview&&g.ghost===ghost&&
    g.rows.every(r=>(r.sx-sx)**2+(r.sy-sy)**2<radius*radius)
  })
  if(group){
   group.rows.push(row)
   group.priority||=!!p.priority
  }else grid.add({sx,sy,w:0,h:0,ghost,priority:!!p.priority,rows:[row]})
 }
 return grid.hits
}

export type TaskSource={goal?:Goal;members?:Goal[]}
export function taskFootprint(count:number){
 // The count badge ends at +5+width. Reserve the floor tag below as well.
 const width=6+6*('×'+count).length
 return {width,w:6+width,h:24}
}
export function taskPoints(a?:TaskSource){
 return a?.members??(a?.goal?[a.goal]:[])
}

export function coversMarker(t:Hit,x:number,y:number){
 const dx=x-t.sx,dy=y-t.sy
 if(Math.abs(dx)<=t.w&&Math.abs(dy)<=t.h)return true
 // Cluster badges and floor tags are already inside the reserved box.
 if(t.anchor?.members)return false
 return !!t.tag&&(t.ghost||!!t.anchor?.uid)&&dx>=t.w-24&&dx<=t.w+2&&dy>=t.h-12&&dy<=t.h+10||
  (t.anchor?.total??0)>1&&dx>=t.w-6&&dx<=t.w+16&&dy>=-t.h-8&&dy<=-t.h+6
}

// A shared objective may have several candidate positions. Keep each UID
// so feedback and location actions refer to the point actually chosen.
export function taskChoices(points:Goal[],log:Log,name:(task:string,fallback:string)=>string){
 return points.flatMap(point=>[...new Set(point.objectives)]
  .filter(id=>point.preview||!goalDone(log,point.task,id))
  .map(id=>({id,point,task:point.task,name:name(point.task,point.name)})))
}
