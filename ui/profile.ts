import type {Task,Log,State} from './types.ts'
import type {Levels} from './advance.ts'
export const modes=['pve','regular','pvp-season'] as const
export type Game=typeof modes[number]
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
export function modeName(mode:Game,en:boolean){
 return mode==='pve'?'PvE':mode==='regular'?'PvP':en?'Season':'赛季'
}
export function activeMode(raw:string|null):Game{
 if(raw==='regular'||raw==='PvP')return 'regular'
 if(raw==='pvp-season'||raw==='Season')return 'pvp-season'
 return 'pve'
}

export type Progress={profile:Profile;state:State;hideout:Record<string,number>}
export type ProfilesByMode=Record<Game,Progress>
export const progressKey='northline.profilesByMode.v1'
export function emptyProgress():Progress{
 return {profile:{side:'自动探测',ll:{}},state:{tasks:{},skip:[]},hideout:{}}
}
function record(v:unknown):v is Record<string,unknown>{
 return !!v&&typeof v==='object'&&!Array.isArray(v)
}
function decode(input:unknown){
 const {profile,state,hideout}=record(input)?input:{}
 const next=emptyProgress()
 if(record(profile)){
  if(profile.side==='BEAR'||profile.side==='USEC'||profile.side==='全部')next.profile.side=profile.side
  if(typeof profile.pmc==='number')next.profile.pmc=profile.pmc
  if(typeof profile.standing==='number')next.profile.standing=profile.standing
  if(record(profile.ll))for(const [k,v] of Object.entries(profile.ll))if(typeof v==='number')next.profile.ll[k]=v
 }
 if(record(state)){
  if(record(state.tasks))for(const [id,v] of Object.entries(state.tasks))if(v==='done'||v==='active'||v==='pending')next.state.tasks[id]=v
  if(record(state.counts))next.state.counts=Object.fromEntries(Object.entries(state.counts).filter((pair):pair is [string,number]=>typeof pair[1]==='number'&&Number.isSafeInteger(pair[1])&&pair[1]>=0))
  if(Array.isArray(state.checked))next.state.checked=state.checked.filter(s=>typeof s==='string')
  if(Array.isArray(state.skip))next.state.skip=state.skip.filter(s=>typeof s==='string')
 }
 if(record(hideout))for(const [key,n] of Object.entries(hideout))if(typeof n==='number'&&Number.isInteger(n)&&n>0)next.hideout[key]=n
 return next
}
export function loadProgress(storage:Pick<Storage,'getItem'>,active:Game):ProfilesByMode{
 function read(key:string){
  try{return JSON.parse(storage.getItem(key)??'null')}catch{return null}
 }
 const saved=read(progressKey)
 function slot(mode:Game){
  // Migrate once. Empty slots created by a reset must never revive legacy data.
  if(record(saved))return decode(saved[mode])
  const old=modeName(mode,true)
  const fallback=(key:string)=>mode===active?read(key):null
  return decode({
   profile:read('northline.profile.'+old)??fallback('northline.journal.levels.v1'),
   state:read('northline.'+old.toLowerCase()+'.v1')??fallback('northline.journal.v1'),
   hideout:read('northline.hideout.v1.'+old)??fallback('northline.hideout.v1')
  })
 }
 return {pve:slot('pve'),regular:slot('regular'),'pvp-season':slot('pvp-season')}
}
export function updateSlot(book:ProfilesByMode,game:Game,apply:(slot:Progress)=>Progress){
 return {...book,[game]:apply(book[game])}
}
