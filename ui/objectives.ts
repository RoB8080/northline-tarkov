import type {Goal,Log,State,Task} from './types.ts'
import descriptions from './objective-text.json' with {type:'json'}
import {names} from './map-names.ts'
import {english} from './i18n.ts'
import {mapModes,modeLabel} from './map-modes.ts'

export function taskMapName(id:string,en:boolean){
 if(id==='the-lab-dark')return en?'The Lab (Dark)':'实验室（暗场）'
 if(id==='ground-zero-tutorial')return en?'Ground Zero (Tutorial)':'中心区（教学）'
 const name=names[id]??id
 return en?english(name):name
}

// Compare raw mode IDs. A generic place name cannot identify the standard
// mode when the task also covers its alternate but the objective does not.
export function goalMapHint(taskMaps:readonly string[],goalMaps:readonly string[],text:string,en:boolean){
 const task=new Set(taskMaps),goal=new Set(goalMaps)
 if(!goal.size||task.size===goal.size&&[...goal].every(id=>task.has(id)))return ''
 const labels=[...goal].map(id=>{
  const name=taskMapName(id,en)
  const alternate=id==='the-lab'?'the-lab-dark':mapModes(id)[1]
  if(!alternate||!task.has(alternate)||goal.has(alternate))return name
  const qualifier=id==='the-lab'?(en?'Standard':'常规'):modeLabel(id,en)
  return en?name+' ('+qualifier+')':name+'（'+qualifier+'）'
 })
 const title=text.toLowerCase()
 const mentioned=labels.every(name=>{
  const key=name.toLowerCase()
  if(!key)return false
  if(!en)return title.includes(key)
  // "The Labyrinth" must not count as "The Lab".
  for(let i=title.indexOf(key);i>=0;i=title.indexOf(key,i+key.length)){
   if(!/[a-z0-9]/.test(title.charAt(i-1)+title.charAt(i+key.length)))return true
  }
  return false
 })
 return mentioned?'':labels.join(en?', ':'、')
}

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
// A log can close a task without reporting any completed objective IDs.
export function currentGoal(goals:readonly Goal[],pin?:Goal){
 return pin&&goals.find(g=>!g.preview&&g.uid===pin.uid&&g.task===pin.task)
}

export function pointIndex(points:readonly Pick<Goal,'uid'>[],uid?:string,step:-1|0|1=0){
 const index=Math.max(0,points.findIndex(p=>p.uid===uid))
 return points.length?(index+step+points.length)%points.length:0
}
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
