import {clockRow} from './clock-row.ts'
import {local,type ClockRow} from '../raid-clock.ts'
import type {Game} from '../profile.ts'
import type {Log} from '../types.ts'

export type Evidence=
 |{at:number;kind:'mode'|'profile'|'request'|'response';value:string}
 |{at:number;kind:'task';value:string;sent:number;code:number}

export function channelOf(name:string){
 return /(?:^| )(application|backend|output|(?:push-)?notifications)(?:_\d+)?\.log$/i.exec(name)?.[1].toLowerCase()
}
export function shot(name:string){
 const m=/^\d{4}-\d\d-\d\d\[\d\d-\d\d\]_([^_]+)_([^_()]+?)(?:_[\d.]+)?(?: \(\d+\))?\.(?:png|jpe?g)$/i.exec(name)
 if(!m)return
 const [p,q]=[m[1],m[2]].map(s=>s.split(',').map(t=>t.trim()?Number(t):NaN))
 const [x,y,z]=p,[a,b,c,d]=q,n=a*a+b*b+c*c+d*d
 if(p.length!==3||q.length!==4||![...p,...q].every(Number.isFinite)||n<.7||n>1.3||Math.abs(x)>5000||Math.abs(y)>2000||Math.abs(z)>5000)return
 return [x,y,z,Math.atan2(2*(a*c+d*b),n-2*(a*a+b*b))]
}
function notice(text:string,at:number):Evidence|undefined{
 try{
  const m=JSON.parse(text).message
  const parts=/^([a-f0-9]{24}) (description|failMessageText|successMessageText)$/i.exec(m.templateId)
  if(parts&&[10,11,12].includes(m.type)&&['description','failMessageText','successMessageText'][m.type-10]===parts[2]&&
    Number.isSafeInteger(m.dt)&&Math.abs(m.dt*1000-at)<=6000)
   return {at,kind:'task',sent:m.dt*1000,code:m.type,value:parts[1].toLowerCase()}
 }catch{/* A split notification will be retried on the next append. */}
}

// File offsets are bytes. Only the unfinished record and typed facts survive a scan.
export class LogTail {
 size=0
 modified=-1
 rows:ClockRow[]=[]
 facts:Evidence[]=[]
 private decoder=new TextDecoder()
 private part=''
 private pending?:{at:number;body:string}
 private parse(line:string,channel:string){
  const m=/^([\d ,.:-]{23})\|[^|]*\|[^|]*\|([^|]+)\|(.*)$/.exec(line)
  if(!m){
   if(this.pending){
    if(this.pending.body.length+line.length>1048576){this.pending=undefined;return}
    this.pending.body+=line+'\n'
    if(line.trimEnd().endsWith('}')){
     const entry=notice(this.pending.body,this.pending.at)
     if(entry){this.facts.push(entry);this.pending=undefined}
    }
   }
   return
  }
  this.pending=undefined
  const stamp=m[1].replace(',','.'),at=local(stamp),msg=m[3]
  if(!Number.isFinite(at)||m[2]!==channel)return
  const row=clockRow(stamp+line.slice(23),channel)
  if(row){
   if(row[1]==='mode'){
    const v=row[2].toLowerCase().replace('-','')
    row[2]=v==='regular'?'pvp':v
    this.facts.push({at,kind:'mode',value:row[2]})
   }
   this.rows.push(row)
  }
  if(channel==='application'){
   const id=/ProfileId:\s*([a-f0-9]{24})\s*AccountId:\s*(\d+)/i.exec(msg)
   if(id)this.facts.push({at,kind:'profile',value:id[1]+':'+id[2]})
  }else if(channel==='backend'){
   const create=/(Request|Response) HTTPS, id \[(\d+)\]: URL: https:\/\/[^/]+\/client\/game\/profile\/create(?:[,?. ]|$)/.exec(msg)
   if(create)this.facts.push({at,kind:create[1]==='Request'?'request':'response',value:create[2]})
  }else if(channel.endsWith('notifications')&&msg.trimEnd()==='Got notification | ChatMessageReceived'){
   this.pending={at,body:''}
  }
 }
 snapshot(channel:string){
  if(!this.part)return this
  const old=this.pending
  this.pending=old&&{...old}
  const facts=this.facts.length,rows=this.rows.length
  this.parse(this.part.trimEnd(),channel)
  const result={facts:this.facts.slice(),rows:this.rows.slice()}
  this.facts.length=facts;this.rows.length=rows;this.pending=old
  return result
 }
 async update(file:File,channel:string){
  if(file.size===this.size&&file.lastModified===this.modified)return false
  if(file.size<=this.size)Object.assign(this,new LogTail())
  while(this.size<file.size){
   const bytes=await file.slice(this.size,Math.min(file.size,this.size+512*1024)).arrayBuffer()
   if(!bytes.byteLength)throw Error('File changed')
   const lines=(this.part+this.decoder.decode(bytes,{stream:true})).split('\n')
   this.part=lines.pop()!.slice(-1048576)
   for(const line of lines)this.parse(line.trimEnd(),channel)
   this.size+=bytes.byteLength
  }
  this.modified=file.lastModified
  return true
 }
}

export function missions(groups:Evidence[][],mode:Game):Log{
 const wanted=mode==='regular'?'pvp':mode.replace('-','')
 let found=false,cutoff=0,matched=true,bind=0
 const latest=new Set<string>()
 const events:{profile:string;id:string;code:number;sent:number}[]=[]
 for(const group of groups){
  let start=0,seq=''
  const ids=new Set<string>()
  for(const e of group.slice().sort((a,b)=>a.at-b.at)){
   if(e.kind==='mode'){
    start=e.value===wanted?e.at:0;found||=!!start;ids.clear();seq=''
   }else if(start){
    if(e.kind==='profile'){
     ids.add(e.value)
     if(e.at>bind){bind=e.at;latest.clear()}
     if(e.at===bind)latest.add(e.value)
    }else if(e.kind==='task'){
     if(ids.size===1&&e.sent>=start)events.push({profile:[...ids][0],id:e.value,code:e.code,sent:e.sent})
    }else{
     if(e.at>=cutoff){cutoff=e.at;matched=e.kind==='response'&&seq===e.value}
     ids.clear();seq=e.kind==='request'?e.value:''
    }
   }
  }
 }
 const states=new Map<string,{code:number;at:number}>()
 let last=0
 if(matched&&bind>cutoff&&latest.size===1)for(const e of events){
  if(!latest.has(e.profile)||e.sent<=cutoff)continue
  const prev=states.get(e.id)
  if(!prev||e.sent>prev.at)states.set(e.id,{code:e.code,at:e.sent})
  else if(e.sent===prev.at&&e.code!==prev.code)prev.code=0
  last=Math.max(last,e.sent)
 }
 const get=(n:number)=>[...states].filter(([,v])=>v.code===n).map(([id])=>id).sort()
 return {at:last||'',events:states.size,objectives:[],active:get(10),failed:get(11),done:get(12),
  status:last?'ok':found?'noEvents':groups.length?'noMode':'empty'}
}
