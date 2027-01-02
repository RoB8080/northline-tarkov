import {LogTail,channelOf,missions,shot} from './log-reader.ts'
import {folderHandle,storage,write} from './storage.ts'
import {modes,type Game} from '../profile.ts'
import type {Log} from '../types.ts'
import type {ClockRow} from '../raid-clock.ts'
import {blank} from '../log-sync.ts'

export type Folder='logs'|'screens'
type Directory=FileSystemDirectoryHandle&{
 values():AsyncIterable<FileSystemHandle>
 requestPermission:(options:{mode:'read'})=>Promise<PermissionState>
 queryPermission:(options:{mode:'read'})=>Promise<PermissionState>
}
type Picker=(o:{mode:'read';id:string})=>Promise<Directory>
const picker=()=> (window as Window&{showDirectoryPicker?:Picker}).showDirectoryPicker
type Status='idle'|'volatile'|'restore'|'watching'|'snapshot'|'error'|'reading'
type Input={handle?:Directory;status:Status;name?:string}
type Entry={path:string;file:File}
const fields:Folder[]=['logs','screens']
const data:Record<Folder,Input>={logs:{status:'idle'},screens:{status:'idle'}}
const tails=new Map<string,LogTail>()
let rows:ClockRow[]=[]
let location:{position:number[];capturedAt:number}|undefined
const listeners=new Set<()=>void>()
const emit=()=>listeners.forEach(fn=>fn())
const subscribe=(fn:()=>void)=>{listeners.add(fn);return ()=>{listeners.delete(fn)}}
const key=(mode:Game)=>'northline.log.'+mode
let timer:number|undefined
const valid=(field:Folder,name:string)=>field==='logs'?!!channelOf(name):!!shot(name)

async function* entries(h:Directory,field:Folder,initial:boolean):AsyncGenerator<Entry>{
 const folders:Directory[]=[]
 for await(const child of h.values()){
  if(child.kind==='directory'&&field==='logs'&&/^log_/i.test(child.name))folders.push(child as Directory)
  if(child.kind==='file'&&valid(field,child.name))yield {path:child.name,file:await (child as FileSystemFileHandle).getFile()}
 }
 // Older sessions are immutable. Only visit the newest sessions on subsequent ticks.
 folders.sort((a,b)=>b.name.localeCompare(a.name))
 for(const folder of initial?folders:folders.slice(0,2)){
  for await(const child of folder.values())if(child.kind==='file'&&valid(field,child.name)){
   yield {path:folder.name+'/'+child.name,file:await (child as FileSystemFileHandle).getFile()}
  }
 }
}
async function ingest(field:Folder,source:Iterable<Entry>|AsyncIterable<Entry>,current:Input,initial:boolean){
 let changed=initial
 let point=initial?undefined:location
 const files=initial?new Map<string,LogTail>():tails
 for await(const {path,file} of source){
  if(data[field]!==current)return
  if(field==='screens'){
   const position=shot(file.name)
   if(position&&file.lastModified>(point?.capturedAt??0))point={position,capturedAt:file.lastModified}
  }else{
   const channel=channelOf(file.name)
   if(!channel)continue
   const tail=files.get(path)??new LogTail()
   if(await tail.update(file,channel))changed=true
   files.set(path,tail)
  }
 }
 if(data[field]!==current)return
 if(field==='screens'){
  changed||=point?.capturedAt!==location?.capturedAt
  location=point
 }else if(changed){
  if(initial){tails.clear();for(const [path,tail] of files)tails.set(path,tail)}
  const sessions=new Map<string,ReturnType<LogTail['snapshot']>[]>()
  for(const [path,tail] of files){
   const folder=path.split('/').slice(0,-1).join('/')
   const items=sessions.get(folder)??[]
   items.push(tail.snapshot(channelOf(path.split('/').at(-1)!)!))
   sessions.set(folder,items)
  }
  const facts=[...sessions.values()].map(v=>v.flatMap(t=>t.facts))
  for(const game of modes)storage.setItem(key(game),JSON.stringify(missions(facts,game)))
  rows=[...sessions.values()].map(v=>v.flatMap(t=>t.rows).sort((a,b)=>a[0].localeCompare(b[0])))
   .sort((a,b)=>(b.at(-1)?.[0]??'').localeCompare(a.at(-1)?.[0]??''))[0]??[]
 }
 current.status=current.handle?(current.status==='volatile'?'volatile':'watching'):'snapshot'
 if(changed)emit()
}
let screenReaders=0
let pending:Promise<void>|undefined
function poll(){
 return pending??=Promise.all(fields.map(async field=>{
  if(field==='screens'&&!screenReaders)return
  const current=data[field]
  if(!current.handle||!['watching','volatile'].includes(current.status))return
  try{await ingest(field,entries(current.handle,field,false),current,false)}
  catch(error){
   // A log may rotate or grow between getFile and slice. Retry that snapshot.
   if(error instanceof DOMException&&['NotReadableError','NotFoundError'].includes(error.name))return
   current.status='error';emit()
  }
 })).then(()=>{}).finally(()=>{pending=undefined})
}
async function connect(field:Folder,h:Directory){
 const input=data[field]={handle:h,name:h.name,status:'reading'} as Input
 emit()
 try{
  await ingest(field,entries(h,field,true),input,true)
  if(data[field]!==input)return
  timer??=window.setInterval(()=>void poll(),2500)
  await write(field,h,'folders').catch(()=>{input.status='volatile'})
 }catch{input.status='error'}
 emit()
}
export function screenAccess(status:Status){
 if(status==='snapshot')return 'snapshot'
 return status==='watching'||status==='volatile'?'watching':'unavailable'
}
export const browserFeed={
 supportsPicker:()=>typeof picker()==='function',status:(field:Folder)=>data[field],
 subscribe(fn:()=>void,source?:Folder){
  if(source!=='screens')return subscribe(fn)
  screenReaders++
  const stop=subscribe(fn)
  void poll()
  return ()=>{stop();screenReaders--}
 },
 async restore(){
  await Promise.all(fields.map(async field=>{
   const h=await folderHandle(field).catch(()=>undefined) as Directory|undefined
   if(h)data[field]={handle:h,name:h.name,status:'restore'}
  }))
 },
 async pick(field:Folder,resume=false){
  const h=resume?data[field].handle:await picker()!.call(window,{mode:'read',id:'northline-'+field})
  if(!h||resume&&await h.requestPermission({mode:'read'})!=='granted')throw Error('Permission denied')
  await connect(field,h)
 },
 async snapshot(field:Folder,files:File[]){
  const input=data[field]={status:'reading',name:files[0]?.webkitRelativePath.split('/')[0]} as Input
  emit()
  try{
   await ingest(field,files.filter(f=>valid(field,f.name)).map(file=>({file,path:file.webkitRelativePath||file.name})),input,true)
   await write(field,undefined,'folders').catch(()=>{})
  }catch{input.status='error'}
  emit()
 },
 async forget(field:Folder){
  data[field]={status:'idle'}
  if(field==='screens')location=undefined
  else{tails.clear();rows=[]}
  if(!fields.some(f=>['watching','volatile'].includes(data[f].status))){clearInterval(timer);timer=undefined}
  emit()
  await write(field,undefined,'folders').catch(()=>{})
 },
 async progress(mode:Game,force:boolean):Promise<Log>{
  if(force)await poll()
  const log=JSON.parse(storage.getItem(key(mode))||'null')??{...blank,status:'missing'}
  return data.logs.status==='error'?{...log,status:'error'}:log
 },
 watchClock(deliver:(rows:ClockRow[])=>void){
  const check=()=>deliver(rows)
  check()
  return {stop:subscribe(check),check}
 },
 async observe(enabled:true,session?:string){
  if(!enabled)throw Error('Screenshot location disabled')
  const start=Number(session?.split('@').at(-1))
  const valid=location&&location.capturedAt>=start&&location.capturedAt<=Date.now()+1000
  return {phase:session?'战局中':'',scene:'',session:'',raid:session,position:valid?location?.position:null,capturedAt:location?.capturedAt}
 }
}
