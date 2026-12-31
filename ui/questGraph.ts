import type {Status,Task} from './types.ts'

import {accepts,relationships} from './relations.ts'
import {stageNames,type Stage} from './relations.ts'
export {stageNames,type Stage}
export type Mode='all'|'ll'|'trader'|'clusters'|'matrix'
export const stageFilters=['active','available','locked','ended'] as const
type StageFilter=typeof stageFilters[number]
export type Filter={term:string;maps:string[];traders:string[];stages:StageFilter[]}
export const clean:Filter={term:'',maps:[],traders:[],stages:['active']}
export function stage(t:Task,get:(id:string)=>Status):Stage{
 const state=get(t.id)
 return state==='pending'?t.parents.every(p=>accepts(p,get(p.id)))?'available':'locked':state
}
// Only the journal groups statuses. Graph predicates and task labels still
// use the precise stage, including failures that can be restarted.
export function stageGroup(t:Task,s:Stage):StageFilter{
 if(s==='failed'&&t.restartable)return 'available'
 return s==='active'||s==='available'||s==='locked'?s:'ended'
}
export function stageLabel(t:Task,s:Stage){
 return s==='failed'&&t.restartable?'可重接':stageNames[s]
}
export function filtered(f:Filter){
 return !!(f.term.trim()||f.maps.length||f.traders.length||
  f.stages.length!==clean.stages.length||clean.stages.some(s=>!f.stages.includes(s)))
}
function inScope(t:Task,f:Filter,maps=t.maps){
 return (!f.traders.length||f.traders.includes(t.trader))&&(!f.maps.length||maps.some(m=>f.maps.includes(m)))
  &&(t.name+t.id+t.trader).toLowerCase().includes(f.term.trim().toLowerCase())
}
function includesStage(f:Filter,group:StageFilter){
 // Search bypasses only the status facet. Do not mutate the player's selection.
 return !!f.term.trim()||f.stages.includes(group)
}
export function matches(t:Task,f:Filter,get:(id:string)=>Status){
 return inScope(t,f)&&includesStage(f,stageGroup(t,stage(t,get)))
}
export function journalRows(tasks:Task[],f:Filter,get:(id:string)=>Status,regions?:(task:Task)=>string[]){
 const counts={active:0,available:0,locked:0,ended:0}
 const stagesById=new Map<string,Stage>()
 const list=tasks.filter(t=>{
  if(!inScope(t,f,regions?.(t)))return false
  const s=stage(t,get),group=stageGroup(t,s)
  stagesById.set(t.id,s)
  counts[group]++
  return includesStage(f,group)
 }).sort((a,b)=>Number(get(b.id)==='active')-Number(get(a.id)==='active'))
 return {list,counts,stagesById}
}
export const traders=['Prapor','Therapist','Skier','Peacekeeper','Mechanic','Ragman','Jaeger','Lightkeeper','Ref','BTR Driver','Fence']
// Only the display tier defaults to LL1. Keep raw requirements intact.
export const tier=(t:Task)=>t.ll||1
export function laneName(t:Task,mode:Mode){
 return mode==='ll'?'LL'+tier(t):t.trader
}
type Lane={name:string;y:number;h:number;count:number;first:string}
export const W=206,H=78,DX=286,DY=104
export type Cell={task:Task;x:number;y:number;component:number;lane?:string}
export type Viewport={x:number;y:number;scale:number}
export function zoomAt(v:Viewport,scale:number,x:number,y:number){
 scale=Math.min(1.65,Math.max(.01,scale))
 return {scale,x:x-(x-v.x)*scale/v.scale,y:y-(y-v.y)*scale/v.scale}
}
type Block={columns:Task[][];w:number;h:number;active:boolean;score:number;size:number}
type Choices=Map<string,Task[]>
type Priority={groups:Choices;active?:Set<string>;score?:(t:Task)=>number}
const aspect=1.9 // 995 × 520 and 2204 × 1160 after the journal chrome

// Stable barycentric sweeps in both directions keep siblings together, including
// at joins with several parents. Coordinates here are local to one component.
function orderLayers(columns:Task[][],parents:(t:Task)=>Task[],children:Map<string,Task[]>){
 const pos=new Map<Task,number>()
 const index=(col:Task[])=>col.forEach((t,i)=>pos.set(t,(i+.5)/col.length))
 columns.forEach(index)
 for(let pass=0;pass<4;pass++){
  const reverse=pass%2===1
  for(const col of reverse?columns.slice().reverse():columns){
   if(col.length<2)continue
   const score=new Map<Task,number>()
   for(const t of col){
    const ns=reverse?children.get(t.id)!:parents(t)
    score.set(t,ns.length?ns.reduce((s,u)=>s+pos.get(u)!,0)/ns.length:pos.get(t)!)
   }
   col.sort((a,b)=>score.get(a)!-score.get(b)!)
   index(col)
  }
 }
}

// Try a few nearby skyline widths. Keep each connected block intact and
// reserve a final row-major band for the (already sorted) isolated tasks.
function pack(blocks:Block[],solo:number){
 const area=blocks.reduce((sum,b)=>sum+b.w*b.h,solo)
 const ideal=Math.sqrt(area*aspect*DY/DX)
 const minWidth=Math.max(1,...blocks.map(b=>b.w))
 function place(limit:number){
  const skyline=Array<number>(limit).fill(0)
  let width=0
  const origins=blocks.map(({w,h})=>{
   let x=0,y=Infinity
   for(let start=0;start<=limit-w;start++){
    let top=0
    for(let i=start;i<start+w;i++)top=Math.max(top,skyline[i])
    if(top<y){x=start;y=top}
    if(!y)break
   }
   skyline.fill(y+h,x,x+w)
   width=Math.max(width,x+w)
   return {x,y}
  })
  const band=Math.max(...skyline)+(blocks.length&&solo ? .4 : 0)
  const rows=Math.ceil(solo/limit)
  width=Math.max(width,Math.min(solo,limit))
  const w=width*DX,h=(band+rows)*DY
  return {limit,origins,band,width,height:band+rows,cost:Math.max(w,h*aspect)+.05*(w+h*aspect)}
 }
 let best=place(Math.max(minWidth,Math.floor(ideal)-2))
 for(let n=best.limit+1;n<=Math.ceil(ideal)+3;n++){
  const candidate=place(n)
  if(candidate.cost<best.cost)best=candidate
 }
 return best
}
export function indexTasks(tasks:Task[]){
 const {table,groups:choices,conflicts}=relationships(tasks)
 const children=new Map(tasks.map(t=>[t.id,[] as Task[]]))
 const parents=(t:Task)=>t.parents.flatMap(p=>table.get(p.id)??[])
 for(const t of tasks)for(const p of parents(t))children.get(p.id)!.push(t)
 const singles=tasks.filter(t=>!parents(t).length&&!children.get(t.id)!.length&&!choices.has(t.id))
 return {tasks,table,choices,conflicts,children,parents,singles}
}

export function layout(tasks:Task[],mode:Mode="all",expanded=false,includeEdge?:(parent:Task,child:Task)=>boolean,priority?:Priority){
 const index=indexTasks(tasks),{table}=index
 // A projection must not turn an incomplete conflict network into a choice.
 const choices=new Map<string,Task[]>()
 for(const group of new Set((priority?.groups??index.choices).values())){
  if(group.every(t=>table.has(t.id)))for(const t of group)choices.set(t.id,group)
 }
 const peers=(t:Task)=>choices.get(t.id)??[t]
 const children=new Map(tasks.map(t=>[t.id,[] as Task[]]))
 const incoming=new Map<string,Task[]>()
 for(const child of tasks){
  const row:Task[]=[]
  for(const {id,status} of child.parents){
   if(status?.includes('active')&&choices.get(id)?.includes(child))continue
   const parent=table.get(id)
   if(!parent||includeEdge&&!includeEdge(parent,child))continue
   row.push(parent)
   children.get(id)!.push(child)
  }
  incoming.set(child.id,row)
 }
 const parents=(t:Task)=>incoming.get(t.id)??[]
 const seen=new Set<Task>(),parts:Task[][]=[]
 for(const t of tasks){
  if(seen.has(t))continue
  const part=new Set([t])
  for(const u of part){
   seen.add(u)
   for(const v of [...children.get(u.id)!,...parents(u),...peers(u)])part.add(v)
  }
  parts.push([...part])
 }
 const ranks=new Map<string,number>(),stack=new Set<string>()
 function rank(t:Task):number{
  if(ranks.has(t.id))return ranks.get(t.id)!
  if(stack.has(t.id))throw Error('任务前置循环 '+t.id)
  stack.add(t.id)
  const k=Math.max(-1,...peers(t).flatMap(parents).map(rank))+1
  ranks.set(t.id,k);stack.delete(t.id)
  return k
 }
 const groups:Block[]=[],singles:Task[]=[]
 for(const nodes of parts){
  if(nodes.length===1){rank(nodes[0]);singles.push(nodes[0]);continue}
  const layers:Task[][]=[]
  for(const t of nodes)(layers[rank(t)]??=[]).push(t)
  orderLayers(layers,parents,children)
  // A shared prerequisite can unlock an entire page of tasks at once.
  // Split broad layers without moving a child before any of its parents.
  const limit=Math.max(8,Math.ceil(Math.sqrt(nodes.length*DX/(aspect*DY))))
  const columns:Task[][]=[]
  for(const layer of layers){
   const ordinary=layer.filter(t=>!choices.has(t.id))
   for(const choice of new Set(layer.flatMap(t=>choices.has(t.id)?[choices.get(t.id)!]:[]))){
    columns.push([...choice].sort((a,b)=>parents(b).length-parents(a).length||a.id.localeCompare(b.id)))
   }
   if(ordinary.length){
    const size=Math.ceil(ordinary.length/Math.ceil(ordinary.length/limit))
    for(let i=0;i<ordinary.length;i+=size)columns.push(ordinary.slice(i,i+size))
   }
  }
  const active=nodes.some(t=>priority?.active?.has(t.id))
  const score=Math.max(0,...nodes.map(t=>priority?.score?.(t)??0))
  groups.push({columns,w:columns.length,h:Math.max(...columns.map(c=>c.length+(choices.has(c[0].id)?.36:0))),active,score,size:nodes.length})
 }
 if(priority?.active&&groups.some(g=>!g.active)){
  const live=singles.filter(t=>priority.active!.has(t.id))
  if(live.length){
   singles.splice(0,singles.length,...singles.filter(t=>!priority.active!.has(t.id)))
   for(const t of live)groups.push({columns:[[t]],w:1,h:1,active:true,score:0,size:1})
  }
 }
 groups.sort((a,b)=>Number(b.active)-Number(a.active)||b.score-a.score||(priority?.score?b.size-a.size:0)||b.h-a.h||b.w-a.w)
 const packed=pack(groups,singles.length)
 const cells=new Map<string,Cell>()
 groups.forEach(({columns,h},component)=>{
  const {x,y}=packed.origins[component]
  columns.forEach((col,i)=>{
   const start=y+(choices.has(col[0].id)?.34:0)+Math.floor((h-col.length)/2)
   col.forEach((task,j)=>cells.set(task.id,{task,x:(x+i)*DX,y:(start+j)*DY,component}))
  })
 })
 singles.forEach((task,i)=>cells.set(task.id,{task,component:groups.length+i,
  x:(i%packed.limit)*DX,y:(packed.band+Math.floor(i/packed.limit))*DY}))
 let {width,height}=packed
 const lanes:Lane[]=[]
 const sections:{name:string;x:number;w:number}[]=[]
 // Split crowded depths across consecutive columns. All LL blocks share the
 // same x origin across traders, while depth order stays local to each block.
 const slots=new Map<string,number>()
 const sectionDepth=new Map<string,number>()
 function localDepth(t:Task):number{
  if(sectionDepth.has(t.id))return sectionDepth.get(t.id)!
  const depth=1+Math.max(-1,...parents(t).filter(p=>tier(p)===tier(t)&&p.trader===t.trader).map(localDepth))
  sectionDepth.set(t.id,depth)
  return depth
 }
 const spans=new Map<number,number>()
 const offsets=new Map<number,number>()
 if(mode==='matrix'||mode==='ll'||mode==='trader'){
  const blocks=new Map<string,Task[]>()
  for(const t of tasks){
   const key=JSON.stringify([laneName(t,mode),mode==='matrix'?tier(t):0])
   if(!blocks.has(key))blocks.set(key,[])
   blocks.get(key)!.push(t)
  }
  for(const block of blocks.values()){
   const ll=mode==='matrix'?tier(block[0]):0
   const cap=ll>1?10:Math.max(4,Math.ceil(Math.sqrt(block.length*.65)))
   const byRank=new Map<number,Task[]>()
   for(const t of block){
    const n=ll>1?localDepth(t):rank(t)
    if(!byRank.has(n))byRank.set(n,[])
    byRank.get(n)!.push(t)
   }
   let x=0
   for(const [_,row] of [...byRank].sort(([a],[b])=>a-b)){
    row.sort((a,b)=>Number(!!children.get(a.id)?.length)-Number(!!children.get(b.id)?.length)||cells.get(a.id)!.y-cells.get(b.id)!.y)
    row.forEach((t,i)=>slots.set(t.id,x+Math.floor(i/cap)))
    x+=Math.ceil(row.length/cap)
   }
   spans.set(ll,Math.max(spans.get(ll)||0,x))
  }
  let x=0
  for(const ll of mode==='matrix'?[1,2,3,4]:[0]){
   const w=spans.get(ll)??1
   if(!w)continue
   if(mode==='matrix')sections.push({name:'LL'+ll,x:x*DX,w:w*DX})
   offsets.set(ll,x);x+=w
  }
 }
 if(mode!=='all'){
  const original=new Map(cells)
  cells.clear()
  let top=0
  width=0
  const band=(name:string,items:Task[],grid=false)=>{
   const columns:Task[][]=[]
   const order=items.slice().sort((a,b)=>rank(a)-rank(b)||original.get(a.id)!.y-original.get(b.id)!.y)
   for(const [index,t] of order.entries()){
    const col=grid?index%9:mode==='clusters'?rank(t):slots.get(t.id)!+offsets.get(mode==='matrix'?tier(t):0)!
    const slot=columns[col]??=[]
    cells.set(t.id,{...original.get(t.id)!,lane:name,x:col*DX,y:top+48+slot.length*DY})
    slot.push(t)
   }
   const h=50+Math.max(0,...Array.from(columns,c=>c?.length??0))*DY
   lanes.push({name,y:top,h,count:items.length,first:order[0]?.id||''})
   top+=h+14;width=Math.max(width,columns.length,...sections.map(s=>(s.x+s.w)/DX))
  }
  if(mode==='clusters'){
   groups.filter(g=>g.h*g.w>1).sort((a,b)=>b.columns.flat().length-a.columns.flat().length).forEach((g,i)=>{
    const first=g.columns[0][0]
    band('链 '+String(i+1).padStart(2,'0')+'  /  '+first.name,g.columns.flat())
   })
   if(expanded&&singles.length)band('独立任务',singles,true)
  }else{
   const names=mode==='ll'?['LL1','LL2','LL3','LL4']:traders
   for(const name of new Set([...names,...tasks.map(t=>laneName(t,mode))])){
    band(name,tasks.filter(t=>laneName(t,mode)===name))
   }
  }
  height=top/DY
 }
 const matrix=lanes.map(l=>sections.map(s=>Array.from(cells.values()).filter(c=>c.lane===l.name&&c.x>=s.x&&c.x<s.x+s.w).sort((a,b)=>a.x-b.x||a.y-b.y)))
 const edges=tasks.flatMap(t=>parents(t).map(p=>({
  a:cells.get(p.id)!,b:cells.get(t.id)!,status:t.parents.find(r=>r.id===p.id)!.status
 })))
 const frames=mode==='all'?[...new Set(choices.values())].map(group=>{
  const members=group.map(t=>cells.get(t.id)!).sort((a,b)=>a.y-b.y)
  return {members,x:members[0].x,y:members[0].y}
 }):[]
 function chain(id:string){
  const seen=new Set([id])
  for(const up of [true,false]){
   const todo=new Set([id])
   for(const key of todo){
    const t=table.get(key)
    if(t)for(const u of up?parents(t):children.get(key)!) {todo.add(u.id);seen.add(u.id)}
   }
  }
  return seen
 }
 return {cells,edges,frames,children,parents,index,width:width*DX,height:height*DY,lanes,singles,chain,mode,sections,matrix}
}
export function condition(states:string[],en=false){
 if(en)return states.map(k=>({complete:'completed',active:'active',failed:'failed'}[k]||k)).join(' or ')+' quest'
 return states.map(k=>({complete:'完成',active:'进行中',failed:'失败'}[k]||k)).join(' 或 ')
}
