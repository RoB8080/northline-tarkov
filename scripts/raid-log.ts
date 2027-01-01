import {open,readdir,stat} from 'node:fs/promises'
import {join} from 'node:path'
import {pairRaid,type ClockRow,type Durations} from '../ui/raid-clock.ts'

import {clockRow} from '../ui/platform/clock-row.ts'
export {clockRow}
const roots=(process.env.NORTHLINE_LOG_DIRS || '').split(';').filter(Boolean)
async function newest(){
 const folders:{path:string;time:number}[]=[]
 for(const root of roots){
  const dirs=await readdir(root,{withFileTypes:true}).catch(()=>[])
  for(const d of dirs){
   if(!d.isDirectory()||!d.name.startsWith('log_'))continue
   const path=join(root,d.name)
   const meta=await stat(path).catch(()=>null)
   if(meta)folders.push({path,time:meta.birthtimeMs})
  }
 }
 return folders.sort((a,b)=>b.time-a.time)[0]?.path
}
type Tail={offset:number;part:string;rows:ClockRow[]}
export function raidReader(minutes:Durations,findFolder=newest,game:Parameters<typeof pairRaid>[3]="PvE"){
 let folder='',scanAt=0
 const tails=new Map<string,Tail>()
 async function poll(){
  if(Date.now()>=scanAt){
   const path=await findFolder()
   if(!path)throw Error('No local log folder')
   if(path!==folder){folder=path;tails.clear()}
   scanAt=Date.now()+4000
  }
  for(const f of await readdir(folder,{withFileTypes:true})){
   const channel=/(?:^| )(application|output|backend)_\d+\.log$/i.exec(f.name)?.[1].toLowerCase()
   if(!channel||!f.isFile())continue
   const path=join(folder,f.name)
   const {size}=await stat(path)
   let tail=tails.get(path)
   if(!tail||size<tail.offset){tail={offset:0,part:'',rows:[]};tails.set(path,tail)}
   if(size===tail.offset)continue
   const handle=await open(path,'r')
   try{
    const buf=Buffer.allocUnsafe(Math.min(512*1024,size-tail.offset))
    while(tail.offset<size){
     const {bytesRead}=await handle.read(buf,0,Math.min(size-tail.offset,buf.length),tail.offset)
     if(!bytesRead)break
     const lines=(tail.part+buf.toString('utf8',0,bytesRead)).split('\n')
     tail.part=lines.pop()!.slice(-1024)
     tail.offset+=bytesRead
     for(const line of lines){
      if(line.length>4096||line[23]!=='|')continue
      const row=clockRow(line.trimEnd(),channel)
      if(row)tail.rows.push(row)
     }
     if(tail.rows.length>512)tail.rows=tail.rows.slice(-512)
    }
   }finally{await handle.close()}
  }
  return pairRaid([...tails.values()].flatMap(f=>f.rows),minutes,Date.now(),game)
 }
 let reading:ReturnType<typeof poll>|undefined
 return ()=>{
  if(!reading)reading=poll().finally(()=>{reading=undefined})
  return reading
 }
}
