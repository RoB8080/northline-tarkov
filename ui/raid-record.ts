import type {Game} from './profile.ts'
import type {Position,Goal,Result} from './types.ts'
import type {TempPin} from './temp-pins.ts'
import {lines} from './ribbon.ts'

type Sample=[number,number,number,number]
export type RecordPin=Pick<TempPin,'id'|'note'|'color'|'world'>
export type Raid={id:string;map:string;mode:Game;start:number;end:number;duration:number;points:Sample[];pins:RecordPin[];tasks:string[];done:string[];goals:string[];route?:ReturnType<typeof lines>}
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
export function readRaids(store:Storage,mode:Game):Raid[]{
 try{
  const items=JSON.parse(store.getItem(key(mode))||'[]')
  return items.filter((r:Raid)=>r?.mode===mode&&Array.isArray(r.points)&&Array.isArray(r.tasks)&&Array.isArray(r.goals)&&Array.isArray(r.done)&&Array.isArray(r.pins)).slice(0,100)
 }catch{return []}
}
export function persist(store:Storage,mode:Game,id:string,record?:Raid){
 const items=readRaids(store,mode).filter(r=>r.id!==id)
 if(record){
  if(record.mode!==mode||record.id!==id)throw Error('Raid mismatch')
  items.unshift(record)
 }
 const rows=items.slice(0,100)
 // Bound the three slots independently, including unusually long planned routes.
 while(rows.length>1&&JSON.stringify(rows).length>650000)rows.pop()
 store.setItem(key(mode),JSON.stringify(rows))
 return rows
}
