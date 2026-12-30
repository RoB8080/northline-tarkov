import type {Status,Task} from './types.ts'

export type Stage='active'|'available'|'locked'|'done'
export type Mode='all'|'ll'|'trader'|'clusters'|'matrix'
export type Filter={term:string;maps:string[];traders:string[];stages:Stage[]}
export const clean:Filter={term:'',maps:[],traders:[],stages:['active','available']}
export function stage(t:Task,get:(id:string)=>Status):Stage{
 const state=get(t.id)
 return state==='pending'?t.parents.every(p=>get(p.id)==='done'||(get(p.id)==='active'&&p.status.includes('active')))?'available':'locked':state
}
export function matches(t:Task,f:Filter,get:(id:string)=>Status){
 return (!f.traders.length||f.traders.includes(t.trader))&&(!f.maps.length||t.maps.some(m=>f.maps.includes(m)))&&f.stages.includes(stage(t,get))
  &&(t.name+t.id+t.trader).toLowerCase().includes(f.term.trim().toLowerCase())
}
export const traders=['Prapor','Therapist','Skier','Peacekeeper','Mechanic','Ragman','Jaeger','Lightkeeper','Ref','BTR Driver','Fence']
// Only the display tier defaults to LL1. Keep raw requirements intact.
export const tier=(t:Task)=>t.ll||1
export function laneName(t:Task,mode:Mode){
 return mode==='ll'?'LL'+tier(t):t.trader
}
type Lane={name:string;y:number;h:number;count:number;first:string}
export const W=206,H=78,DX=270,DY=104
export type Cell={task:Task;x:number;y:number;component:number;lane?:string}
export type Viewport={x:number;y:number;scale:number}
export function zoomAt(v:Viewport,scale:number,x:number,y:number){
 scale=Math.min(1.65,Math.max(.01,scale))
 return {scale,x:x-(x-v.x)*scale/v.scale,y:y-(y-v.y)*scale/v.scale}
}
// Pack connected components into shelves. Filtering changes emphasis, never
// reorders the world under the user's pointer or loses off-filter ancestors.
export function layout(tasks:Task[],mode:Mode="all",expanded=false){
 const table=new Map(tasks.map(t=>[t.id,t]))
 const children=new Map(tasks.map(t=>[t.id,[] as Task[]]))
 for(const child of tasks)for(const {id} of child.parents)children.get(id)?.push(child)
 const parents=(t:Task)=>t.parents.flatMap(p=>table.get(p.id)??[])
 const seen=new Set<Task>(),parts:Task[][]=[]
 for(const t of tasks){
  if(seen.has(t))continue
  const part=new Set([t])
  for(const u of part){
   seen.add(u)
   for(const v of [...children.get(u.id)!,...parents(u)])part.add(v)
  }
  parts.push([...part])
 }
 const ranks=new Map<string,number>(),stack=new Set<string>()
 function rank(t:Task):number{
  if(ranks.has(t.id))return ranks.get(t.id)!
  if(stack.has(t.id))throw Error('任务前置循环 '+t.id)
  stack.add(t.id)
  const k=Math.max(-1,...parents(t).map(rank))+1
  ranks.set(t.id,k);stack.delete(t.id)
  return k
 }
 const groups=parts.map(nodes=>{
  const columns:Task[][]=[]
  for(const t of nodes)(columns[rank(t)]??=[]).push(t)
  return {columns,w:columns.length,h:Math.max(...columns.map(c=>c.length))}
 }).sort((a,b)=>b.h-a.h||b.w-a.w)
 const cols=Math.ceil(Math.sqrt(groups.reduce((s,c)=>s+c.w*c.h,0)*.69))
 const cells=new Map<string,Cell>()
 let x=0,y=0,height=0,width=0
 groups.forEach(({columns,w,h},component)=>{
  if(x&&x+w>cols){x=0;y+=height+.42;height=0}
  columns.forEach((col,i)=>{
   const avg=(t:Task)=>{
    const prev=parents(t).map(p=>cells.get(p.id)!.y)
    return prev.reduce((s,v)=>s+v,0)/Math.max(prev.length,1)
   }
   col.sort((a,b)=>avg(a)-avg(b))
   col.forEach((t,j)=>cells.set(t.id,{task:t,x:(x+i)*DX,y:(y+(h-col.length)/2+j)*DY,component}))
  })
  width=Math.max(width,x+w);x+=w+(w===1?0:.4);height=Math.max(height,h)
 })
 const singles=tasks.filter(t=>!t.parents.length&&!children.get(t.id)!.length)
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
  y=top/DY;height=0
 }
 const matrix=lanes.map(l=>sections.map(s=>Array.from(cells.values()).filter(c=>c.lane===l.name&&c.x>=s.x&&c.x<s.x+s.w).sort((a,b)=>a.x-b.x||a.y-b.y)))
 const edges=tasks.flatMap(t=>parents(t).map(p=>({a:cells.get(p.id)!,b:cells.get(t.id)!})))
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
 return {cells,edges,children,parents,width:width*DX,height:(y+height)*DY,lanes,singles,chain,mode,sections,matrix}
}
export function condition(states:string[]){
 return states.map(k=>({complete:'完成',active:'进行中',failed:'失败'}[k]||k)).join(' 或 ')
}
