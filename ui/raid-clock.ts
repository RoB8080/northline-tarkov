import type {Game} from './profile.ts'
// The first column is the host's local clock. GameTimer fields are UTC.
export type ClockRow=[stamp:string,kind:'mode'|'scene'|'start'|'timer'|'end'|'list'|'profile'|'matching'|'matched'|'transit'|'online'|'local',value:string]
export type Durations=Record<string,number>
export type Sample={id:string;raidMapId:string;duration:number;source:'escape'|'session'|'atlas';remaining:number}
const limit=6*3600_000
function date(parts:number[],utc:boolean){
 const [y,m,d,h,min,s,ms=0]=parts
 if(y<2000||m<1||m>12||d<1||h>23||min>59||s>59)return NaN
 const t=Date.UTC(y,m-1,d,h,min,s,ms)
 if(new Date(t).getUTCDate()!==d)return NaN
 return utc?t:new Date(y,m-1,d,h,min,s,ms).getTime()
}
export function local(stamp:string){
 const m=/^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d):(\d\d)\.(\d{3})$/.exec(stamp)
 return m?date(m.slice(1).map(Number),false):NaN
}
function utc(stamp:string){
 const m=/^(\d\d?)\/(\d\d?)\/(\d{4}) (\d\d?):(\d\d):(\d\d)$/.exec(stamp)
 return m?date([+m[3],+m[1],+m[2],+m[4],+m[5],+m[6]],true):NaN
}
function span(value:string){
 const m=/^(\d{1,2}):([0-5]\d):([0-5]\d)(?:\.(\d{1,7}))?$/.exec(value)
 return m?((+m[1]*60 + +m[2])*60 + +m[3])*1000+Number('0.'+(m[4]||0))*1000:NaN
}
export function timerValues(value:string){
 const fields=/^utcNow:(.*?) start:.*? escape:(.*?) PastTime:(\S+) stop:.*?sessionTime:([^)]*)\)/.exec(value)
 if(!fields)return
 const delta=utc(fields[2])-utc(fields[1])
 if(delta>=0&&delta<=limit)return {duration:delta,source:'escape' as const}
 if(fields[2].trim())return
 const session=span(fields[4])-span(fields[3])
 if(session>=0&&session<=limit)return {duration:session,source:'session' as const}
}

export const alias:Record<string,string>={city:'streets-of-tarkov',rezerv_base:'reserve',shopping_mall:'interchange',
 factory4_day:'factory',factory4_night:'night-factory',factory_day:'factory',factory_event:'factory',factory_night:'night-factory',bigmap:'customs',
 laboratory:'the-lab',laboratory_event:'the-lab',laboratory_dark:'the-lab-dark',sandbox:'ground-zero',
 sandbox_high:'ground-zero-21',sandbox_start:'ground-zero-tutorial',labyrinth:'the-labyrinth',end_of_line:'end-of-the-line'}
export function pairRaid(rows:ClockRow[],minutes:Durations,now:number,game:Game|"PvE"|"PvP"="PvE"):Sample|null{
 const expectedMode=game==='regular'?'pvp':game.replace('-','').toLowerCase()
 let matchesMode=false,scene='',sceneAt=0,start=0,previous=0,profile=0,list=0
 const timers:{at:number;value:string}[]=[]
 for(const [stamp,kind,value] of [...rows].sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0)){
  const at=local(stamp)
  if(!Number.isFinite(at)||at>now+1000)continue
  if(kind==='mode'){
   matchesMode=game==='PvP'?/^pvp(?:season)?$/i.test(value):value.toLowerCase()===expectedMode
   scene='';start=0;continue
  }
  if(!matchesMode)continue
  if(kind==='scene'){
   scene=value.toLowerCase().replace(/(?:_preset)?\.bundle$/,'')
   sceneAt=at;start=0
  }else if(kind==='start'&&scene){
   if(start!==at){previous=start;start=at;profile=list=0}
  }else if(kind==='timer'&&scene)timers.push({at,value})
  else if(start){
   if(kind==='profile')profile=at
   if(kind==='list')list=at
   if(kind==='end'||(list&&profile&&Math.abs(list-profile)<30000)){scene='';start=0}
  }
 }
 if(!start||now-start>limit)return null
 const candidates=timers.filter(t=>t.at>=sceneAt&&Math.abs(t.at-start)<=90000&&
  (!previous||Math.abs(t.at-start)<Math.abs(t.at-previous))).sort((a,b)=>Math.abs(a.at-start)-Math.abs(b.at-start))
 const id=scene+'@'+start,raidMapId=alias[scene]||scene
 const duration=minutes[raidMapId]*60000
 for(const t of candidates){
  const v=timerValues(t.value)
  if(v)return {id,raidMapId,duration:duration||v.duration,source:v.source,remaining:Math.max(0,v.duration-Math.max(0,now-t.at))}
 }
 return duration>0?{id,raidMapId,duration,source:'atlas',remaining:Math.max(0,duration-Math.max(0,now-start))}:null
}

export type Clock={id:string;raidMapId:string;source:Sample['source'];base:number;end:number;paused?:number;duration:number}
export function secondsLeft(c:Clock,at:number){
 return Math.max(0,Math.ceil(((c.paused??c.end-at))/1000))
}
export function synchronize(c:Clock|null,s:Sample|null,at:number):Clock|null{
 if(!s)return null
 const base=at+s.remaining
 if(c?.id===s.id){
  // The monotonic clock owns running time. Only refine an estimate when logs catch up.
  if(c.source!=='atlas'||s.source==='atlas')return c
  return {...c,source:s.source,base,end:base+(c.end-c.base)}
 }
 return s.remaining>0?{id:s.id,raidMapId:s.raidMapId,source:s.source,base,end:base,duration:s.duration}:null
}
export function adjust(c:Clock,at:number,delta:number){
 const left=Math.max(0,(c.paused??Math.max(0,c.end-at))+delta)
 return c.paused===undefined?{...c,end:at+left}:{...c,paused:left}
}
export function parseTime(input:string){
 const m=/^(\d{1,2}):([0-5]\d)$/.exec(input.trim())
 return m?(Number(m[1])*60+Number(m[2]))*1000:null
}
export function formatTime(s:number){
 return String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0')
}
