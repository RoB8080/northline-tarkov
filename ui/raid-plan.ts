import type {Task,Log,Status} from './types.ts'
import {goalDone,type Objective} from './objectives.ts'

export type Assignment={task:Task;goals:Objective[]}
export type Briefing={key:string;rows:Assignment[];departures:Task[]}
export const anywhere='*'

// A route is an assignment in its own right, never a collection of independent raids.
export function raidPlan(tasks:Task[],get:(id:string)=>Status,log:Pick<Log,'objectives'>,available?:ReadonlySet<string>){
 const checked={objectives:new Set(log.objectives)}
 const sections=new Map<string,Briefing>()
 const routes:Task[]=[],review:Task[]=[]
 function section(key:string){
  let group=sections.get(key)
  if(!group){group={key,rows:[],departures:[]};sections.set(key,group)}
  return group
 }
 for(const task of tasks){
  if(get(task.id)!=='active')continue
  const required=task.goals.filter(g=>!g.optional)
  if(!required.length)continue
  const todo=required.filter(g=>!goalDone(checked,task.id,g.id))
  if(!todo.length){review.push(task);continue}
  if(required.some(g=>g.transit)){
   routes.push(task)
   const start=task.transitChain?.[0]
   if(start&&todo.some(g=>g.transit?.from===start))section(start).departures.push(task)
   continue
  }
  const local=new Map<string,Objective[]>()
  for(const g of todo)for(const map of new Set(g.maps.length?g.maps:[anywhere])){
   if(available&&map!==anywhere&&!available.has(map))continue
   const group=local.get(map)??[]
   group.push(g)
   local.set(map,group)
  }
  for(const [key,goals] of local)section(key).rows.push({task,goals})
 }
 const groups=[...sections.values()].sort((a,b)=>Number(a.key===anywhere)-Number(b.key===anywhere)||
  b.rows.length-a.rows.length||b.departures.length-a.departures.length||a.key.localeCompare(b.key,'en'))
 return {groups,routes,review}
}

type Supply={ids:string[];labels:string[];count:number}
function idsOf(v:unknown):string[]{
 if(Array.isArray(v))return v.flatMap(idsOf)
 if(typeof v==='string')return [v]
 if(v&&typeof v==='object'&&'id' in v&&typeof v.id==='string')return [v.id]
 return []
}

export function supplies(group:Briefing){
 const keys=new Map<string,string>(),items=new Map<string,Supply>(),gear:Assignment[]=[]
 function add(ids:string[],labels:string[],count:number){
  // Alternative items form one requirement, never one purchase per variant.
  if(!ids.length)return
  const key=[...new Set(ids)].sort().join('|')
  const row=items.get(key)
  if(row)row.count+=count
  else items.set(key,{ids,labels,count})
 }
 for(const {task,goals} of group.rows){
  const restricted:Objective[]=[]
  for(const g of goals){
   const keyIds=idsOf(g.requiredKeys)
   g.keys.forEach((label,i)=>keys.set(label,keyIds[i]??''))
   if(g.type==='mark')add(idsOf(g.markerItem),[],g.count||1)
   if(g.type==='plantItem'||g.type==='plantQuestItem')add(g.itemIds,g.items,g.count||1)
   if(g.type==='useItem')add(idsOf(g.useAny).length?idsOf(g.useAny):g.itemIds,g.items,g.count||1)
   if([g.wearing,g.notWearing,g.usingWeapon,g.usingWeaponMods].some(v=>idsOf(v).length))restricted.push(g)
  }
  for(const [i,set] of task.keys.entries()){
   if(set.map!==group.key)continue
   const ids=idsOf(task.neededKeys?.[i]?.keys)
   set.items.forEach((label,j)=>keys.set(label,ids[j]??keys.get(label)??''))
  }
  if(restricted.length)gear.push({task,goals:restricted})
 }
 return {keys,items:[...items.values()],gear}
}
