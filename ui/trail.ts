import {type model} from './model.ts'
import type {Actor,Position} from './types.ts'

// Only actual position samples enter this layer. It does not read route segments.
export function observation(geo:ReturnType<typeof model>,p:Position):Actor{
 const floor=p.floor??geo.elevation(p)
 return {...p,floor,h:geo.height(floor,p.x,p.z),bid:p.bid??geo.byPoint([p.x,p.z])?.id??0}
}
export function appendTrail(points:Actor[],p:Actor){
 const last=points.at(-1)
 if(last&&last.x===p.x&&last.z===p.z&&last.floor===p.floor)return points
 return [...points.slice(-159),p]
}
export function visibleTrail(points:Actor[],enabled:boolean){return enabled?points:empty}
const empty:Actor[]=[]
