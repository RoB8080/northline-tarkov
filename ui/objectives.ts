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

// Keep the action and qualifiers. Some translations add spaces inside an item name.
export function inlineItemTitle(title:string,name:string){
 if(!name.trim())return title
 const compact=(s:string)=>s.replace(/\s/g,'').toLowerCase()
 const suffix=compact(name)
 if(!compact(title).endsWith(suffix))return title
 let start=title.length
 while(start>0&&compact(title.slice(start)).length<suffix.length)start--
 // A suffix inside a word is not an item reference (e.g. "wire" in "tripwire").
 if(/[a-z0-9]/i.test(title.charAt(start-1))&&/^[a-z0-9]/i.test(name))return title
 return title.slice(0,start).trimEnd()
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

export function cardPosition(x:number,y:number,half:number,width:number,height:number,left:number,right:number,bottom:number){
 const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(n,max))
 const near=x+half+12,far=x-half-width-12
 const side=near+width<=right?near:far>=left?far:x<(left+right)/2?near:far
 const vertical=side===near&&side+width>right||side===far&&side<left
 const top=vertical?(y+24+height<=bottom?y+24:y-24-height):y-46
 return {left:clamp(side,left,right-width),top:clamp(top,76,bottom-height)}
}
