import {layout,stage,traders,type Stage} from './questGraph.ts'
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
export type Projection={graph:Graph;summary?:{remaining:number;level:number;ll:number;name:string};legend:{label:string;state:Stage;count:number}[];optional:number}
export function project(base:Graph,get:(id:string)=>Status,history:boolean,isolates:boolean,target?:string):Projection{
 const all=[...base.cells.values()].map(c=>c.task)
 const {parents,children}=base
 if(target){
  const root=base.cells.get(target)!.task
  const path=new Set([root])
  for(const t of path)for(const p of parents(t))path.add(p)
  const subset=[...path]
  const graph=layout(subset)
  return {graph,legend:[],optional:0,summary:{name:root.name,remaining:subset.filter(t=>t!==root&&get(t.id)!=='done').length,
   level:Math.max(1,...subset.map(t=>t.level||1)),ll:Math.max(1,...subset.map(t=>t.ll||1))}}
 }
 // Evaluate readiness against the complete DAG. Recompute components and
 // depths only after projecting the visible subgraph.
 const states=new Map(all.map(t=>[t,stage(t,get)]))
 const lonely=new Set(base.singles)
 const optional=base.singles.filter(t=>states.get(t)!=='active')
 const active=all.filter(t=>states.get(t)==='active')
 const available=all.filter(t=>!lonely.has(t)&&states.get(t)==='available')
 const core=new Set([...active,...available])
 const before=new Set([...core].flatMap(parents).filter(t=>states.get(t)==='done'))
 const after=new Set([...core].flatMap(t=>children.get(t.id)!).filter(t=>
  states.get(t)==='locked'&&parents(t).every(p=>core.has(p)||states.get(p)==='done')))
 const past=history?all.filter(t=>!lonely.has(t)&&!before.has(t)&&states.get(t)==='done'):[]
 const extra=isolates?optional:[]
 const legend:Projection['legend']=[
  {label:'完成历史',state:'done',count:past.length},
  {label:'直接前置',state:'done',count:before.size},
  {label:'进行中',state:'active',count:active.length},
  {label:'可接取',state:'available',count:available.length},
  {label:'下一跳',state:'locked',count:after.size},
  {label:'独立任务',state:'available',count:extra.length},
 ]
 const order:Stage[]=['active','available','locked','done']
 const visible=[...active,...available,...before,...after,...past,...extra]
 visible.sort((a,b)=>traders.indexOf(a.trader)-traders.indexOf(b.trader)||a.trader.localeCompare(b.trader)||
  order.indexOf(states.get(a)!)-order.indexOf(states.get(b)!)||a.id.localeCompare(b.id))
 // Two direct prerequisites may themselves belong to the same historical
 // chain. Only reconnect that history when explicitly requested.
 const graph=layout(visible,'all',false,(p,t)=>history||states.get(p)!=='done'||states.get(t)!=='done')
 return {graph,legend:legend.filter(l=>l.count),optional:optional.length}
}
