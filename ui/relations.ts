import type {Log,State,Status,Task,TaskCondition} from './types.ts'

export type Stage=Exclude<Status,'pending'>|'available'|'locked'
export const stageNames:Record<Stage,string>={active:'进行中',available:'可接取',locked:'未解锁',done:'已完成',inferredDone:'推导完成',branchSettled:'分支已结算',failed:'已失败',impossible:'已失效分支'}

export const completed=(s:Status)=>s==='done'||s==='inferredDone'
export const excluded=(s:Status)=>s==='branchSettled'||s==='impossible'
export function accepts(rule:TaskCondition,s:Status){
 const evidence=completed(s)?'complete':s==='failed'||s==='branchSettled'?'failed':s==='active'?'active':undefined
 return !!evidence&&rule.status.includes(evidence)
}

// A connected conflict graph need not be a choice. Never merge two alternatives
// just because both conflict with a third task (even if their names match).
export function relationships(tasks:Task[]){
 const table=new Map(tasks.map(t=>[t.id,t]))
 const conflicts=new Map<string,Task[]>()
 for(const t of tasks)for(const f of t.failsOn??[]){
  if(!f.status.includes('complete')||!table.has(f.id)||f.id===t.id)continue
  const list=conflicts.get(f.id)??[]
  if(!list.includes(t))list.push(t)
  conflicts.set(f.id,list)
 }
 const mutual=new Map([...conflicts].map(([id,list])=>[id,list.filter(t=>conflicts.get(t.id)?.includes(table.get(id)!))]))
 const groups=new Map<string,Task[]>(),seen=new Set<Task>()
 for(const t of tasks){
  if(seen.has(t)||!mutual.get(t.id)?.length)continue
  const group=new Set([t])
  for(const u of group){
   seen.add(u)
   for(const v of mutual.get(u.id)??[])group.add(v)
  }
  const members=[...group]
  if(members.every(u=>mutual.get(u.id)?.length===group.size-1)){
   for(const u of members)groups.set(u.id,members)
  }
 }
 return {table,groups,conflicts}
}

export function resolveProgress(tasks:Task[],log:Pick<Log,'active'|'done'|'failed'>,manual:State['tasks']){
 const {table,groups,conflicts}=relationships(tasks)
 const evidence=new Map<string,'done'|'failed'|'active'>()
 for(const id of log.active)evidence.set(id,'active')
 for(const t of tasks){
  const s=manual[t.id]
  if(s==='pending')evidence.delete(t.id)
  else if(s)evidence.set(t.id,s)
 }
 for(const id of log.failed??[])evidence.set(id,'failed')
 for(const id of log.done)evidence.set(id,'done')
 const sources=new Map<string,Task[]>()
 const queue=new Set(tasks.filter(t=>evidence.get(t.id)==='done'))
 for(const child of queue)for(const rule of child.parents){
  if(rule.status.length!==1||rule.status[0]!=='complete')continue
  const parent=table.get(rule.id)
  if(!parent||evidence.has(rule.id)||manual[rule.id]==='pending')continue
  const list=sources.get(parent.id)??[]
  if(!list.includes(child))list.push(child)
  sources.set(parent.id,list)
  queue.add(parent)
 }
 const resolved=new Map<string,Status>(evidence)
 for(const id of sources.keys())resolved.set(id,'inferredDone')
 const get=(id:string):Status=>resolved.get(id)??'pending'
 const winner=new Map<string,Task>()
 for(const t of tasks){
  if(completed(get(t.id)))continue
  const other=groups.get(t.id)?.find(u=>completed(get(u.id)))
  if(other)winner.set(t.id,other)
  if(get(t.id)==='failed'){
   if(other)resolved.set(t.id,'branchSettled')
   continue
  }
  // A missing failure event must not unlock a failed-only follow-up.
  if(other||t.failsOn?.some(r=>completed(get(r.id))&&accepts(r,get(r.id))))resolved.set(t.id,'impossible')
 }
 // Only terminal contradictions propagate. A missing event isn't evidence
 // that a condition has failed, and an active task may still change state.
 let changed=true
 while(changed){
  changed=false
  for(const t of tasks){
   if(get(t.id)!=='pending')continue
   if(t.parents.some(r=>{
    const s=get(r.id)
    if(accepts(r,s))return false
    if(s==='impossible')return !r.status.includes('failed')
    return (completed(s)||s==='branchSettled'||s==='failed')&&!table.get(r.id)?.restartable
   })){
    resolved.set(t.id,'impossible')
    changed=true
   }
  }
 }
 return {get,evidence,sources,winner,groups,conflicts}
}
export type Progress=ReturnType<typeof resolveProgress>
