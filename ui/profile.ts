import type {Task,Log} from './types.ts'
import type {Levels} from './advance.ts'
export type Game='PvE'|'PvP'
export type Side='自动探测'|'BEAR'|'USEC'|'全部'
export type Profile=Levels&{side:Side}
export function identity(tasks:Task[],log:Log,side:Side){
 const ids=new Set([...log.done,...log.active])
 const hits=tasks.filter(t=>ids.has(t.id))
 const bear=hits.filter(t=>t.factionName==='BEAR').length,usec=hits.filter(t=>t.factionName==='USEC').length
 const detected=bear&&!usec?'BEAR':usec&&!bear?'USEC':'全部'
 return {bear,usec,detected,count:hits.length,side:side==='自动探测'?detected:side}
}
export function scope(tasks:Task[],side:Side){
 if(side!=='BEAR'&&side!=='USEC')return tasks
 const rows=tasks.filter(t=>t.factionName==='Any'||t.factionName===side)
 const ids=new Set(rows.map(t=>t.id))
 return rows.map(t=>({...t,parents:t.parents.filter(p=>ids.has(p.id))}))
}
export const profileKey=(g:Game)=>'northline.profile.'+g
export function loadProfile(g:Game):Profile{
 try{
  const v=JSON.parse(localStorage.getItem(profileKey(g))||(g==='PvE'&&localStorage.getItem('northline.journal.levels.v1'))||'{}')
  return {side:'自动探测',ll:{},...v}
 }catch{return {side:'自动探测',ll:{}}}
}
