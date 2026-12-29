import type {Goal,Log,State,Task} from './types.ts'
import descriptions from './objective-text.json' with {type:'json'}

export type Objective=Task['goals'][number]
export type ObjectiveControls={verified:Log;toggleGoal:(id:string,task:string)=>void}
export function description(id:string,en:boolean){
 return (descriptions as Record<string,string[]>)[id]?.[en?1:0]
}

export function materials(g:Objective,en:boolean,translate:(v:string)=>string){
 return g.items.map((name,i)=>description(g.itemIds[i]+' Name',en)??translate(name))
}

export function toggleObjective(state:State,verified:Log,id:string,task?:string){
 if(verified.objectives.includes(id))return state
 const checked=state.checked??[]
 const key=task?task+':'+id:id
 return {...state,checked:checked.includes(id)||checked.includes(key)?checked.filter(v=>v!==id&&v!==key):[...checked,key]}
}
export function goalDone(log:{objectives:string[]|ReadonlySet<string>},task:string,id:string){
 const ids=log.objectives,key=task+':'+id
 return Array.isArray(ids)?ids.includes(id)||ids.includes(key):ids.has(id)||ids.has(key)
}
export const outstanding=(log:Log,p:Goal)=>!p.objectives.length||p.objectives.some(id=>!goalDone(log,p.task,id))
export function effectiveLog(log:Log,checked?:string[]){
 return checked?.length?{...log,objectives:[...new Set([...log.objectives,...checked])]}:log
}

export function atPoint(point:Goal,goals:Goal[]){
 return [point,...goals.filter(g=>g.uid!==point.uid&&g.floor===point.floor&&
  Math.hypot(g.x-point.x,g.z-point.z,g.y-point.y)<=2)]
}

export function cardPosition(x:number,y:number,half:number,width:number,height:number,left:number,right:number,bottom:number){
 const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(n,max))
 const near=x+half+12,far=x-half-width-12
 const side=near+width<=right?near:far>=left?far:x<(left+right)/2?near:far
 const vertical=side===near&&side+width>right||side===far&&side<left
 const top=vertical?(y+24+height<=bottom?y+24:y-24-height):y-46
 return {left:clamp(side,left,right-width),top:clamp(top,76,bottom-height)}
}
