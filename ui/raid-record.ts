import {alias,local,type ClockRow} from './raid-clock.ts'
import type {Game} from './profile.ts'
import type {Position,Goal,Result} from './types.ts'
import type {TempPin} from './temp-pins.ts'
import {lines} from './ribbon.ts'

type Sample=[number,number,number,number]
export type RecordPin=Pick<TempPin,'id'|'note'|'color'|'world'>
export type Raid={host?:'online'|'local';wait?:number;prepare?:number;previous?:string;complete?:boolean;result?:'alive'|'dead';note?:string;id:string;map:string;mode:Game;start:number;end:number;duration:number;points:Sample[];pins:RecordPin[];tasks:string[];done:string[];goals:string[];route?:ReturnType<typeof lines>}
export function begin(id:string,map:string,mode:Game,now:number):Raid{
 const stamp=Number(id.split('@').at(-1))
 const start=stamp>0&&stamp<=now?stamp:now
 return {id,map,mode,start,end:now,duration:now-start,points:[],pins:[],tasks:[],done:[],goals:[]}
}
export function observePoint(r:Raid,p:Position,now:number){
 const last=r.points.at(-1)
 const [x,y,z]=[p.x,p.y,p.z].map(n=>Math.round(n*100)/100)
 if(![x,y,z].every(Number.isFinite)||last&&last[0]===x&&last[1]===y&&last[2]===z)return
 if(r.points.length>=320)r.points=r.points.filter((_,i)=>i%2===0)
 r.points.push([x,y,z,Math.max(0,Math.round((now-r.start)/1000))])
}
export function recordPlan(r:Raid,goals:Goal[],route?:Result){
 r.goals=[...new Set([...r.goals,...goals.map(g=>g.uid)])]
 r.tasks=[...new Set([...r.tasks,...goals.map(g=>g.task)])]
 if(route?.direct.legs.length)r.route=lines(route)
}
export function snapshot(r:Raid,now:number,pins:TempPin[]):Raid{
 const saved=pins.filter(p=>p.mapId===r.map&&Date.parse(p.created)>=r.start)
 return structuredClone({...r,end:now,duration:Math.max(0,now-r.start),pins:saved.map(({world,id,note,color})=>({world,id,note,color}))})
}
const key=(mode:Game)=>'northline.raids.v1.'+mode
export function readRaids(store:Pick<Storage,'getItem'|'setItem'>,mode:Game):Raid[]{
 try{
  const items=JSON.parse(store.getItem(key(mode))||'[]')
  return items.filter((r:Raid)=>r?.mode===mode&&Array.isArray(r.points)&&Array.isArray(r.tasks)&&Array.isArray(r.goals)&&Array.isArray(r.done)&&Array.isArray(r.pins)).slice(0,100)
 }catch{return []}
}
export function persist(store:Pick<Storage,'getItem'|'setItem'>,mode:Game,id:string,record?:Raid){
 const items=readRaids(store,mode).filter(r=>r.id!==id)
 if(record){
  if(record.mode!==mode||record.id!==id)throw Error('Raid mismatch')
  items.unshift(record)
 }
 const rows=items.sort((a,b)=>b.start-a.start).slice(0,100)
 // Bound the three slots independently, including unusually long planned routes.
 while(rows.length>1&&JSON.stringify(rows).length>650000)rows.pop()
 store.setItem(key(mode),JSON.stringify(rows))
 return rows
}

export function timeline(rows:ClockRow[],game:Game,now=Date.now()){
 const out=new Map<string,Raid>()
 let enabled=false,scene='',matching=0,wait:number|undefined,host:Raid['host'],previous:string|undefined
 let current:Raid|undefined,last:Raid|undefined
 const reset=()=>{scene='';matching=0;wait=host=previous=undefined}
 function finish(at:number,complete:boolean){
  if(current&&at>=current.start&&at-current.start<=21600000){
   current.end=at;current.duration=at-current.start;current.complete=complete
   last=current
  }
  current=undefined
 }
 for(const [stamp,kind,value] of [...rows].sort((a,b)=>a[0].localeCompare(b[0]))){
  const at=local(stamp)
  if(!Number.isFinite(at)||at>now+1000)continue
  if(kind==='mode'){
   finish(at,false);reset();last=undefined
   enabled=value.toLowerCase()===(game==='regular'?'pvp':game.replace('-',''))
   continue
  }
  if(!enabled)continue
  switch(kind){
   case 'matching': finish(at,false);reset();matching=at;break
   case 'matched': if(matching&&at>=matching)wait=at-matching;matching=0;break
   case 'transit':
    finish(at,false);reset()
    if(last&&at-last.end<600000)previous=last.id
    break
   case 'scene':
    finish(at,false)
    scene=value.toLowerCase().replace(/(?:_preset)?\.bundle$/,'')
    break
   case 'online':case 'local': host=kind;break
   case 'start':
    if(!scene||current)break
    current=begin(scene+'@'+at,alias[scene]||scene,game,now)
    current.complete=false
    if(host)current.host=host
    if(previous)current.previous=previous
    if(host!=='local'&&wait!=null)current.wait=wait
    if(+value>0&&+value<=21600)current.prepare=Math.round(+value*1000)
    out.set(current.id,current);reset()
    break
   case 'profile':finish(at,false);break
   case 'end':finish(at,true);reset();break
  }
 }
 return out
}
export function chains(rows:Raid[]){
 const byId=new Map(rows.map(r=>[r.id,r]))
 const groups=new Map<string,Raid[]>()
 for(const r of rows){
  let head=r
  while(head.previous){
   const parent=byId.get(head.previous)
   if(!parent||parent.start>=head.start||parent.mode!==head.mode)break
   head=parent
  }
  const group=groups.get(head.id)??[]
  group.push(r);groups.set(head.id,group)
 }
 return [...groups.values()].map(g=>g.sort((a,b)=>a.start-b.start))
}
