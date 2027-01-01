import {modes,emptyProgress,type ProfilesByMode,type Game} from './profile.ts'
import type {Settings} from './portable-settings.ts'
import type {Log} from './types.ts'

export type Evidence=Required<Pick<Log,'active'|'done'|'failed'|'objectives'>>
export type Snapshot={
 settings?:Settings
 profiles:ProfilesByMode
 evidence:Record<Game,Evidence>
}
export function perMode<T>(fn:(mode:Game)=>T){
 return {pve:fn('pve'),regular:fn('regular'),'pvp-season':fn('pvp-season')}
}
export function emptySnapshot():Snapshot{
 return {profiles:perMode(emptyProgress),evidence:perMode(()=>({active:[],done:[],failed:[],objectives:[]}))}
}
function union(a:string[]=[],b:string[]=[]){return [...new Set([...a,...b])]}
function maximum(a:Record<string,number>,b:Record<string,number>){
 const out={...a}
 for(const [id,n] of Object.entries(b))out[id]=Math.max(n,a[id]??0)
 return out
}
export function combine(local:Snapshot,incoming:Snapshot,replace:boolean,applySettings=false):Snapshot{
 const out=structuredClone(replace?incoming:local)
 const settings=applySettings&&incoming.settings?incoming.settings:local.settings
 if(settings)out.settings=structuredClone(settings)
 else delete out.settings
 if(replace)return out
 for(const m of modes){
  const a=out.profiles[m],b=incoming.profiles[m]
  a.profile.ll=maximum(a.profile.ll,b.profile.ll)
  if(b.profile.pmc)a.profile.pmc=Math.max(a.profile.pmc??0,b.profile.pmc)
  if(a.profile.standing===undefined&&b.profile.standing!==undefined)a.profile.standing=b.profile.standing
  if(a.profile.side==='自动探测')a.profile.side=b.profile.side
  a.hideout=maximum(a.hideout,b.hideout)
  a.state.tasks={...b.state.tasks,...a.state.tasks}
  a.state.skip=union(a.state.skip,b.state.skip)
  if(b.state.checked)a.state.checked=union(a.state.checked,b.state.checked)
  if(b.state.counts)a.state.counts=maximum(a.state.counts??{},b.state.counts)
  const x=out.evidence[m],y=incoming.evidence[m]
  const seen=new Set([...x.active,...x.done,...x.failed])
  for(const k of ['done','active','failed'] as const)x[k]=x[k].concat(y[k].filter(id=>!seen.has(id)))
  x.objectives=union(x.objectives,y.objectives)
 }
 return out
}
function changes(a:object,b:object){
 const x=new Map(Object.entries(a)),y=new Map(Object.entries(b))
 return union([...x.keys()],[...y.keys()]).filter(id=>x.get(id)!==y.get(id)).length
}
function flags(e:Evidence){
 return new Map((['done','active','failed'] as const).flatMap(k=>e[k].map(id=>[id,k] as const)))
}
export function differences(before:Snapshot,after:Snapshot){
 return modes.map(mode=>{
  const a=before.profiles[mode],b=after.profiles[mode],x=before.evidence[mode],y=after.evidence[mode]
  const old=flags(x),next=flags(y)
  const tasks=union([...old.keys(),...Object.keys(a.state.tasks)],[...next.keys(),...Object.keys(b.state.tasks)])
  const delta=(a:string[]=[],b:string[]=[])=>changes(Object.fromEntries(a.map(id=>[id,true])),Object.fromEntries(b.map(id=>[id,true])))
  return {mode,tasks:tasks.filter(id=>old.get(id)!==next.get(id)||a.state.tasks[id]!==b.state.tasks[id]).length,
   goals:delta(a.state.checked,b.state.checked)+delta(a.state.skip,b.state.skip)+delta(x.objectives,y.objectives),
   hideout:changes(a.hideout,b.hideout),counts:changes(a.state.counts??{},b.state.counts??{}),
   profile:changes({...a.profile.ll,pmc:a.profile.pmc,side:a.profile.side,standing:a.profile.standing},
    {...b.profile.ll,pmc:b.profile.pmc,side:b.profile.side,standing:b.profile.standing})}
 })
}
