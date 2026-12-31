import type {Task,Log,Status,ItemKind,TaskPin} from './types.ts'
import {goalDone,type Objective} from './objectives.ts'
import {primaryMap} from './map-modes.ts'
import {journalRows,type Filter} from './questGraph.ts'

export type Assignment={task:Task;goals:Objective[]}
export type Briefing={key:string;rows:Assignment[];departures:Task[]}
export const anywhere='*'

export type GroupBy='map'|'trader'|'flat'
export type Group={key:string;tasks:Task[];brief?:Briefing}
export type Selection={key:string;id:string}
export const transit='@transit'

function assignments(tasks:Task[],log:Pick<Log,'objectives'>){
 const checked={objectives:new Set(log.objectives)}
 return new Map(tasks.map(task=>{
  const required=task.goals.filter(g=>!g.optional)
  const todo=required.filter(g=>!goalDone(checked,task.id,g.id))
  const route=required.some(g=>g.transit)
  const local=new Map<string,Objective[]>()
  for(const g of todo){
   for(const key of new Set(g.maps.length?g.maps.map(primaryMap):[anywhere])){
    const goals=local.get(key)??[]
    goals.push(g)
    local.set(key,goals)
   }
  }
  if(!local.size)local.set(anywhere,[])
  const start=task.transitChain?.[0]
  const departure=start&&todo.some(g=>g.transit?.from===start)?primaryMap(start):undefined
  return [task.id,{task,local,route,departure,review:required.length>0&&!todo.length}]
 }))
}

export function taskJournal(tasks:Task[],get:(id:string)=>Status,log:Pick<Log,'objectives'>,filter:Filter,by:GroupBy){
 const data=assignments(tasks,log)
 const maps=(task:Task)=>[...data.get(task.id)!.local.keys()]
 const journal=journalRows([...data.values()].map(x=>x.task),filter,get,maps)
 const groups=new Map<string,Group>(),review=new Set<string>()
 function section(key:string,brief=false){
  let group=groups.get(key)
  if(!group){
   group={key,tasks:[],brief:brief?{key,rows:[],departures:[]}:undefined}
   groups.set(key,group)
  }
  return group
 }
 for(const task of journal.list){
  const {route,local,departure,review:checked}=data.get(task.id)!
  const active=get(task.id)==='active'
  if(active&&checked)review.add(task.id)
  if(by!=='map'){section(by==='flat'?'flat':'trader:'+task.trader).tasks.push(task);continue}
  if(route&&!(checked&&active)){
   section(transit).tasks.push(task)
   if(active&&departure&&(!filter.maps.length||filter.maps.includes(departure)))section(departure,true).brief!.departures.push(task)
   continue
  }
  for(const [key,goals] of local){
   if(filter.maps.length&&!filter.maps.includes(key))continue
   const group=section(key,key!==anywhere)
   group.tasks.push(task)
   if(active&&goals.length)group.brief?.rows.push({task,goals})
  }
 }
 const rank=(g:Group)=>g.key===transit?-1:g.key===anywhere?2:g.brief&&!g.brief.rows.length?1:0
 const ordered=[...groups.values()].sort((a,b)=>rank(a)-rank(b)||(b.brief?.rows.length??0)-(a.brief?.rows.length??0)||
  b.tasks.length-a.tasks.length||a.key.localeCompare(b.key,'en'))
 const facets=new Map<string,number>()
 for(const {task} of data.values())for(const k of maps(task))facets.set(k,(facets.get(k)??0)+1)
 return {...journal,groups:ordered,review,facets}
}

export function resolveSelection(groups:Group[],wanted:Selection,search:boolean):Selection{
 const same=groups.find(g=>g.key===wanted.key)
 if(wanted.id){
  const has=(g:Group)=>g.tasks.some(t=>t.id===wanted.id)
  const group=same&&has(same)?same:groups.find(has)
  if(group)return {key:group.key,id:wanted.id}
 }else if(same?.brief)return wanted
 const first=!search&&groups.find(g=>g.brief&&(g.brief.rows.length||g.brief.departures.length))
 if(first)return {key:first.key,id:''}
 const group=groups.find(g=>g.tasks.length)
 return {key:group?.key??'',id:group?.tasks[0]?.id??''}
}

type SupplySource={taskId:string;name:string;count:number;goals:{goalId:string;count:number}[]}
export type Supply={kind:ItemKind;ids:string[];labels:string[];count:number;sources:Map<string,SupplySource>;inMapPickup:boolean;pin?:TaskPin}
export const itemKind=(goal:Objective):ItemKind=>goal.questItem?'quest':'regular'

// Only search this task's outstanding objectives. Map variants share one journal group.
export function pendingPickup(goals:Objective[],goal:Objective,map:string){
 if(!goal.questItem)return
 return goals.find(g=>g.type==='findQuestItem'&&g.questItem===goal.questItem&&g.maps.some(k=>primaryMap(k)===primaryMap(map)))
}
function idsOf(v:unknown):string[]{
 if(Array.isArray(v))return v.flatMap(idsOf)
 if(typeof v==='string')return [v]
 if(v&&typeof v==='object'&&'id' in v&&typeof v.id==='string')return [v.id]
 return []
}

export function supplies(group:Briefing){
 const keys=new Map<string,{id:string;label:string;sources:Set<string>}>(),items=new Map<string,Supply>(),gear:Assignment[]=[]
 function add(task:Task,goal:Objective,goals:Objective[],ids:string[],labels:string[]){
  const count=goal.count||1,kind=itemKind(goal)
  if(goal.questItem)ids=[goal.questItem]
  // Alternative items form one requirement, never one purchase per variant.
  if(!ids.length)return
  const key=kind+':'+[...new Set(ids)].sort().join('|')
  const row:Supply=items.get(key)??{kind,ids,labels,count:0,sources:new Map(),inMapPickup:false}
  if(kind==='quest'){
   const pickup=pendingPickup(goals,goal,group.key)
   if(!row.pin||pickup)row.pin={taskId:task.id,goalId:pickup?.id??goal.id}
   if(pickup)row.inMapPickup=true
  }
  row.count+=count
  const source:SupplySource=row.sources.get(task.id)??{taskId:task.id,name:task.name,count:0,goals:[]}
  source.goals.push({goalId:goal.id,count})
  source.count+=count
  row.sources.set(task.id,source)
  items.set(key,row)
 }
 for(const {task,goals} of group.rows){
  const restricted:Objective[]=[]
  // Include checked goals in coverage, but never put their keys back in the bag.
  const assigned=task.goals.filter(g=>g.maps.some(m=>primaryMap(m)===group.key))
  const covered=new Set(assigned.flatMap(g=>idsOf(g.requiredKeys)))
  const coveredLabels=new Set(assigned.flatMap(g=>g.keys))
  function addKey(id:string,label:string){
   const key=id||'name:'+label
   const row=keys.get(key)??{id,label,sources:new Set<string>()}
   row.sources.add(task.name)
   keys.set(key,row)
  }
  for(const g of goals){
   const keyIds=idsOf(g.requiredKeys)
   if(keyIds.length)keyIds.forEach((id,i)=>addKey(id,g.keys[i]??''))
   else g.keys.forEach(label=>addKey('',label))
   if(g.type==='mark')add(task,g,goals,idsOf(g.markerItem),[])
   // A handoff in a specific raid needs the quest item, unlike a trader turn-in.
   if(g.type==='plantItem'||g.type==='plantQuestItem'||(g.type==='giveQuestItem'&&g.maps.length))
    add(task,g,goals,g.itemIds,g.items)
   if(g.type==='useItem'){
    const alternatives=idsOf(g.useAny)
    add(task,g,goals,alternatives.length?alternatives:g.itemIds,g.items)
   }
   if([g.wearing,g.notWearing,g.usingWeapon,g.usingWeaponMods].some(v=>idsOf(v).length))restricted.push(g)
  }
  for(const [i,set] of task.keys.entries()){
   if(primaryMap(set.map)!==group.key)continue
   const ids=idsOf(task.neededKeys?.[i]?.keys)
   set.items.forEach((label,j)=>{
    const id=ids[j]
    if(id ? !covered.has(id) : !coveredLabels.has(label))addKey(id??'',label)
   })
  }
  if(restricted.length)gear.push({task,goals:restricted})
 }
 return {keys,items:[...items.values()],gear}
}
