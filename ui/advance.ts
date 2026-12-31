import {layout,indexTasks,stage,stageGroup,stageNames,traders,type Stage} from './questGraph.ts'
import {accepts,completed,excluded} from './relations.ts'
import type {Task,Status} from './types.ts'

export type Levels={pmc?:number;ll:Record<string,number>;standing?:number}
export function checks(t:Task,v:Levels){
 const gates=(t.gates||[]).map(g=>{
  const ll=g.type==='level'
  const actual=ll?v.ll[g.trader]:v.standing
  const pass=actual===undefined?null:g.op==='>='?actual>=g.value:g.op==='<'?actual<g.value:g.op==='<='?actual<=g.value:null
  const label=ll?'LL'+g.value:'声望'+g.op+g.value
  return {label,pass,description:g.trader+' '+label+'  /  当前 '+(actual??'未设置')}
 })
 if(!gates.some(g=>g.label.startsWith('LL')))gates.unshift({label:'LL1',pass:true,description:'无额外商人等级要求，默认归入 LL1'})
 return [{label:'Lv.'+(t.level||1),pass:v.pmc===undefined?null:v.pmc>=(t.level||1),description:'PMC 等级要求 '+(t.level||1)+'  /  当前 '+(v.pmc??'未设置')},...gates]
}
type Graph=ReturnType<typeof layout>
type Index=ReturnType<typeof indexTasks>
type Options={levels?:Levels;all?:boolean;match?:Set<string>;pin?:string}
export type Projection={graph:Graph;summary?:{remaining:number;level:number;ll:number;name:string};legend:{label:string;state:Stage;count:number}[];optional:number;hidden?:number;filtered?:boolean}
export function project(input:Index|Graph,get:(id:string)=>Status,history:boolean,isolates:boolean,target?:string,options:Options={}):Projection{
 const base='index' in input?input.index:input
 const {tasks:all,parents,children,choices}=base
 const states=new Map(all.map(t=>[t,stage(t,get)]))
 const done=(t:Task)=>completed(get(t.id))
 const related=(t:Task)=>choices.get(t.id)??[t]
 if(target){
  const root=base.table.get(target)!
  const path=new Set([root])
  for(const t of path)for(const p of parents(t)){
   if(!excluded(get(p.id))&&get(p.id)!=='failed')path.add(p)
  }
  const subset=[...path]
  const graph=layout(subset,'all',false,undefined,{groups:choices})
  return {graph,legend:[],optional:0,summary:{name:root.name,remaining:subset.filter(t=>t!==root&&!done(t)).length,
   level:Math.max(1,...subset.map(t=>t.level||1)),ll:Math.max(1,...subset.map(t=>t.ll||1))}}
 }
 const lonely=new Set(base.singles)
 const optional=base.singles.filter(t=>states.get(t)!=='active')
 const active=all.filter(t=>states.get(t)==='active')
 const available=all.filter(t=>!lonely.has(t)&&stageGroup(t,states.get(t)!)==='available')
 const unlocked=(t:Task)=>checks(t,options.levels??{ll:{}}).every((g,i)=>g.pass===true||i===0&&g.pass===null&&t.level<=1)
 const score=(t:Task)=>children.get(t.id)!.filter(u=>!excluded(get(u.id))&&!done(u)).length
 const recovery=(t:Task)=>t.parents.some(r=>r.status.includes('failed')&&accepts(r,get(r.id))&&!completed(get(r.id)))
 const ranked=available.filter(t=>unlocked(t)&&(score(t)||recovery(t)))
  .sort((a,b)=>Number(recovery(b))-Number(recovery(a))||score(b)-score(a)||a.id.localeCompare(b.id))
 // Bound suggestions, never truncate evidence or explicit search results.
 const suggested=options.all?available:ranked.slice(0,active.length?1:4)
 const filtered=!!options.match
 const core=new Set(filtered?all.filter(t=>options.match!.has(t.id)):[...active,...suggested])
 const pin=options.pin&&base.table.get(options.pin)
 if(pin)core.add(pin)
 const visible=new Set<Task>()
 for(const seed of core){
  for(const t of related(seed)){
   visible.add(t)
   for(const p of parents(t))if(filtered||done(p)||get(p.id)==='failed'||get(p.id)==='branchSettled'||seed===pin)visible.add(p)
   for(const c of children.get(t.id)!){
    if(filtered||seed===pin||(!excluded(get(c.id))&&!done(c)&&parents(c).every(p=>core.has(p)||accepts(c.parents.find(r=>r.id===p.id)!,get(p.id)))))visible.add(c)
   }
  }
 }
 if(!filtered){
  if(history)for(const t of all)if(!lonely.has(t)&&done(t))visible.add(t)
  if(isolates)for(const t of optional)visible.add(t)
 }
 for(const t of visible)for(const u of related(t))visible.add(u)
 const rows=[...visible].sort((a,b)=>traders.indexOf(a.trader)-traders.indexOf(b.trader)||a.trader.localeCompare(b.trader)||a.id.localeCompare(b.id))
 const graph=layout(rows,'all',false,(p,t)=>filtered||history||!done(p)||!done(t),{
  groups:choices,active:new Set(active.map(t=>t.id)),score
 })
 const counts=new Map<Stage,number>()
 for(const t of visible){
  const s=states.get(t)!
  counts.set(s,(counts.get(s)??0)+1)
 }
 const legend=[...counts].map(([state,count])=>({label:stageNames[state],state,count}))
 return {graph,legend,optional:optional.length,filtered,hidden:available.filter(t=>!visible.has(t)).length}
}
