import {layout,stage,W,H,DY,type Cell} from './questGraph.ts'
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
export type Projection={graph:Graph;summary?:{remaining:number;level:number;ll:number;name:string};columns:{x:number;label:string;count:number}[]}
export function project(base:Graph,get:(id:string)=>Status,history:boolean,isolates:boolean,target?:string):Projection{
 const all=[...base.cells.values()].map(c=>c.task)
 const cells=new Map<string,Cell>()
 const columns:Projection['columns']=[]
 const {parents,children}=base
 const dx=320
 const edgesFor=()=>base.edges.flatMap(({a,b})=>{
  const from=cells.get(a.task.id),to=cells.get(b.task.id)
  return from&&to?[{a:from,b:to}]:[]
 })
 if(target){
  const root=base.cells.get(target)!.task
  const path=new Set([root])
  for(const t of path)for(const p of parents(t))path.add(p)
  const subset=[...path]
  const graph=layout(subset)
  return {graph,columns,summary:{name:root.name,remaining:subset.filter(t=>t!==root&&get(t.id)!=='done').length,
   level:Math.max(1,...subset.map(t=>t.level||1)),ll:Math.max(1,...subset.map(t=>t.ll||1))}}
 }
 const lonely=new Set(base.singles)
 const core=all.filter(t=>!lonely.has(t)&&['active','available'].includes(stage(t,get)))
 const first=new Set(core)
 const before=new Set(core.flatMap(parents).filter(t=>get(t.id)==='done'))
 const after=new Set(core.flatMap(t=>children.get(t.id)!).filter(t=>!first.has(t)&&get(t.id)==='pending'&&parents(t).every(p=>first.has(p)||get(p.id)==='done')))
 const related=(t:Task)=>children.get(t.id)!.filter(u=>after.has(u))
 core.sort((a,b)=>Number(get(b.id)==='active')-Number(get(a.id)==='active')||related(b).length-related(a).length)
 const past=history?all.filter(t=>!lonely.has(t)&&!before.has(t)&&get(t.id)==='done'):[]
 const layers=new Map<number,Task[]>()
 for(const t of past){
  const rank=base.cells.get(t.id)!.x
  if(!layers.has(rank))layers.set(rank,[])
  layers.get(rank)!.push(t)
 }
 const groups=[...layers].sort(([a],[b])=>a-b).map(([,ts])=>ts)
 const offset=groups.length*dx
 let cursor=0
 const ys=new Map<Task,number>()
 for(const t of core){
  const rows=Math.max(1,parents(t).filter(u=>before.has(u)).length,related(t).length)
  ys.set(t,cursor+(rows-1)/2)
  cursor+=rows
 }
 function column(ts:Task[],x:number,label:string,links?:(t:Task)=>Task[]){
  const slots=new Set<number>()
  const near=(t:Task)=>links?.(t).flatMap(u=>ys.has(u)?[ys.get(u)!]:[])||[]
  const center=(t:Task)=>{const ns=near(t);return ns.length?ns.reduce((a,b)=>a+b)/ns.length:0}
  const sorted=links?ts.slice().sort((a,b)=>center(a)-center(b)):ts
  columns.push({x,label,count:ts.length})
  sorted.forEach((t,i)=>{
   let row=ys.get(t)??i
   if(links){
    const mid=Math.round(center(t))
    row=mid
    for(let n=1;slots.has(row)||row<0;n++)row=mid+(n%2?-1:1)*Math.ceil(n/2)
   }
   slots.add(row)
   cells.set(t.id,{...base.cells.get(t.id)!,x,y:row*DY})
  })
 }
 groups.forEach((ts,i)=>column(ts,i*dx,'完成历史'))
 column([...before],offset,'直接前置',t=>children.get(t.id)!)
 column(core,offset+dx,'进行中 / 可接取')
 column([...after],offset+dx*2,'下一跳',parents)
 if(isolates)column(base.singles,offset+dx*3,'独立任务')
 const width=columns.at(-1)!.x+W
 const height=Math.max(H,...Array.from(cells.values(),c=>c.y+H))
 return {graph:{...base,cells,edges:edgesFor(),width,height},columns}
}
