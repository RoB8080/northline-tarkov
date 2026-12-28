import type {State,Log,Bundle,Goal,Position,Fix,Edge,Leg,Result} from './types.ts'
import {deck,model} from './model.ts'
import {compact,network,order} from './grid.ts'

// Incomplete log exports can omit an active task. Only an explicit event
// retires it during passive refresh. Manual import can replace the snapshot.
export function refresh(previous:Log,next:Log):Log{
 const union=(a:string[],b:string[])=>[...new Set([...a,...b])]
 const done=union(previous.done,next.done)
 const active=union(previous.active,next.active).filter(k=>!done.includes(k))
 const objectives=union(previous.objectives,next.objectives)
 if(previous.at===next.at&&active.length===previous.active.length&&done.length===previous.done.length&&objectives.length===previous.objectives.length)return previous
 return {at:next.at,active,done,objectives}
}

// Selection never depends on the actor or itinerary cursor.
export function selected(marks:Goal[],log:Log,state:State){
 const completed=new Set(log.objectives)
 return marks.filter(p=>!log.done.includes(p.task)&&!state.skip.includes(p.uid)&&
  (state.tasks[p.task]??(log.active.includes(p.task)?'active':'pending'))==='active'&&
  p.objectives.some(id=>!completed.has(id)&&!completed.has(p.task+':'+id)))
}
// Raid filters are disposable. Never mutate the marks or persist preview state.
export function raidGoals(marks:Goal[],log:Log,state:State,valid:Set<string>,preview:string[],hidden:string[],priority:string[]){
 const own=new Set(selected(marks,log,{...state,skip:[]}))
 const done=new Set(log.objectives)
 return marks.flatMap(g=>{
  if(!valid.has(g.task))return []
  const active=!log.done.includes(g.task)&&(state.tasks[g.task]??(log.active.includes(g.task)?'active':'pending'))==='active'
  const visiting=!active&&preview.includes(g.task)
  if(!visiting&&!own.has(g))return []
  const objectives=visiting?g.objectives:g.objectives.filter(id=>{
   const key=g.task+':'+id
   return !hidden.includes(key)&&!done.has(id)&&!done.has(key)
  })
  if(!objectives.length&&g.objectives.length)return []
  return [{...g,objectives,preview:visiting,priority:!visiting&&objectives.some(id=>priority.includes(g.task+':'+id))}]
 }).sort((a,b)=>Number(b.priority)-Number(a.priority))
}
const reverse=(edges:Edge[])=>edges.slice().reverse().map(e=>({...e,line:e.line.slice().reverse()}))
const meters=(edges:Edge[])=>edges.reduce((s,e)=>s+e.line.slice(1).reduce((l,b,i)=>{
 const a=e.line[i];return l+Math.hypot(a[0]-b[0],a[1]-b[1],deck(a[2])-deck(b[2]))
},0),0)
export function router({data,cfg}:Bundle){
 const geo=model(data),nav=network(data,geo,cfg)
 const fields=new Map<number,ReturnType<typeof nav.search>>(),pairs=new Map<string,Leg>()
 const limit=Math.max(1,Math.floor(7000000/nav.total))
 const bridge=[...nav.portals.entries()].flatMap(([from,edges])=>edges.filter(e=>e.kind==='bridge').map(e=>({...e,from})))[0]
 let crossing:{fix:Fix;ends:{key:number;edge:Edge}[]}|null=null
 function onBridge(p:Position){
  if(!bridge||p.floor&&p.floor!==1)return null
  const {line,from,to}=bridge
  for(let i=1;i<line.length;i++){
   const [x,z]=line[i-1],dx=line[i][0]-x,dz=line[i][1]-z
   const u=((p.x-x)*dx+(p.z-z)*dz)/(dx*dx+dz*dz)
   if(!(u>=0&&u<=1))continue
   const q=[x+dx*u,z+dz*u,1],gap=Math.hypot(q[0]-p.x,q[1]-p.z)
   if(gap>6)continue
   const fix={...p,x:q[0],z:q[1],floor:1,k:-1,bid:0,h:0,snap:gap}
   const edge=(tail:number[][])=>({line:[q,...tail],kind:'bridge',source:bridge.source,bid:0})
   return {fix,ends:[{key:from,edge:edge(line.slice(0,i).reverse())},{key:to,edge:edge(line.slice(i))}]}
  }
  return null
 }
 function snap(p:Position):Fix|null{
  const bid=p.bid??geo.byPoint([p.x,p.z])?.id??0
  const floor=p.floor??geo.elevation(p)
  const grid=nav.layer(bid,floor)
  const key=(g:typeof nav.outside,r:number)=>{try{return g?.nearest([p.x,p.z],r)}catch{return undefined}}
  let k=key(grid,3)??(floor===1?key(nav.outside,12):undefined)
  let approachFloor:number|undefined
  if(k==null&&data.key==='customs'&&bid&&!grid&&floor>1&&geo.buildings[bid-1]?.levels.has(floor)){
   // No surveyed indoor links. Route only to a reachable perimeter point.
   const ring=geo.buildings[bid-1].ring
   let best=Infinity
   for(let i=0;i<ring.length;i++){
    const [x,z]=ring[i],dx=ring[(i+1)%ring.length][0]-x,dz=ring[(i+1)%ring.length][1]-z
    const t=Math.max(0,Math.min(1,((p.x-x)*dx+(p.z-z)*dz)/(dx*dx+dz*dz||1)))
    const u=x+t*dx,v=z+t*dz,gap=Math.hypot(u-p.x,v-p.z)
    if(gap>=best)continue
    try{k=nav.outside.nearest([u,v],3);best=gap;approachFloor=floor}catch{continue}
   }
  }
  if(k==null)return null
  const [x,z,f]=nav.pos(k)
  return {...p,approachFloor,x,z,floor:f,bid:k<nav.outside.end?0:bid,k,h:geo.height(f,x,z),snap:Math.hypot(x-p.x,z-p.z)}
 }
 function pair(a:Fix,b:Fix,live:boolean):Leg|null|undefined{
  if(a.k===-1&&crossing){
   let best:Leg|null=null
   for(const {key,edge} of crossing.ends){
    const route=pair({...a,k:key},b,true),m=meters([edge])
    if(route&&(!best||route.cost+m<best.cost))best={edges:[edge,...route.edges],meters:route.meters+m,cost:route.cost+m}
   }
   return best
  }
  const id=a.k+':'+b.k
  if(!live&&pairs.has(id))return pairs.get(id)
  if(!fields.has(b.k)){
   if(fields.size>=limit)fields.delete(fields.keys().next().value!)
   fields.set(b.k,nav.search(b.k,a.k))
  }
  const result=fields.get(b.k)!(a.k)
  if(!result)return null
  const edges=reverse(compact(result.edges,nav))
  const route={edges,meters:meters(edges),cost:result.weight}
  if(!live){
   pairs.set(id,route);pairs.set(b.k+':'+a.k,{...route,edges:reverse(edges)})
  }
  return route
 }
 return (position:Position,targets:Goal[]):Result=>{
  crossing=onBridge(position)
  const start=performance.now(),player=crossing?.fix??snap(position)
  const stops=[player],blocked:Goal[]=[],paths:Leg[][]=[[]]
  for(const target of targets){
   const goal=snap(target)
   const path=player&&goal&&pair(player,goal,true)
   if(!path||!goal){blocked.push(target);continue}
   paths[0].push(path);stops.push(goal)
  }
  const n=stops.length-1
  const matrix=stops.map(()=>stops.map(()=>0))
  for(let j=1;j<=n;j++){
   paths[j]=[]
   for(let i=0;i<j;i++){
    const path=i===0?paths[0][j-1]:pair(stops[i]!,stops[j]!,false)
    if(!path)throw Error('Disconnected graph')
    matrix[i][j]=matrix[j][i]=path.cost
    if(i>0){paths[i][j]=path;paths[j][i]={...path,edges:reverse(path.edges)}}
   }
  }
  const exact=n<=14
  const sequence:number[]=[]
  if(exact)sequence.push(...order(matrix,n,false).order)
  else {
   const pending=new Set(stops.slice(1).map((_,i)=>i+1))
   while(pending.size){
    const row=matrix[sequence.at(-1)??0]
    const next=[...pending].sort((a,b)=>row[a]-row[b])[0]
    sequence.push(next);pending.delete(next)
   }
  }
  const legs=sequence.map((to,i)=>{
   const from=sequence[i-1]??0
   return {from,to,...(from?paths[from][to]:paths[0][to-1])}
  })
  return {stops,blocked,exact,direct:{legs,meters:legs.reduce((s,l)=>s+l.meters,0)},time:performance.now()-start}
 }
}
