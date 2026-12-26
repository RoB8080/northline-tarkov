import {mkdir,writeFile,lstat} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import type {IncomingMessage,ServerResponse} from 'node:http'
import {randomUUID} from 'node:crypto'
const limit=48*1024*1024
export function local(req:IncomingMessage){
 const host=req.headers.host
 return req.socket.localPort===5179&&['127.0.0.1','::ffff:127.0.0.1','::1'].includes(req.socket.remoteAddress??'')&&
  (host==='127.0.0.1:5179'||host==='localhost:5179')&&req.headers.origin==='http://'+host&&req.headers['content-type']==='application/json'
}
export function parseQA(input:string,keys:Set<string>){
 const {mapId,annotations,images}=JSON.parse(input)
 if(!keys.has(mapId)||!/^[-a-z0-9]+$/.test(mapId)||!Array.isArray(annotations)||!annotations.length||
   !Array.isArray(images)||images.length!==annotations.length||images.length>128)throw Error()
 const ids=new Set<number>()
 const files=annotations.map((a,i)=>{
  if(a.mapId!==mapId||!Number.isSafeInteger(a.id)||a.id<=0||ids.has(a.id)||typeof a.note!=='string'||a.note.length>240||
    !['x','y','z'].every(k=>Number.isFinite(a.world?.[k])&&Number.isFinite(a.scene?.[k])))throw Error()
  ids.add(a.id)
  const data=Buffer.from(images[i],'base64')
  if(data.length>4*1024*1024||data.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||data.subarray(-8).toString('hex')!=='49454e44ae426082')throw Error()
  a.image='pin_'+String(a.id).padStart(2,'0')+'.png'
  return {name:a.image,data}
 })
 return {mapId,files,body:JSON.stringify({version:1,mapId,annotations},null,2)}
}
export function qaServer(root:string,keys:Set<string>){
 return async(req:IncomingMessage,res:ServerResponse)=>{
  function reply(code:number,value:object={}){
   res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(value))
  }
  if(req.method!=='POST'||!local(req))return reply(403)
  try{
   const chunks:Buffer[]=[]
   let size=0
   for await(const b of req){
    if((size+=b.length)>limit)return reply(413)
    chunks.push(b)
   }
   const {mapId,files,body}=parseQA(Buffer.concat(chunks).toString(),keys)
   const parent=resolve(root,'.qa-annotations')
   await mkdir(parent,{recursive:true})
   if((await lstat(parent)).isSymbolicLink())return reply(403)
   const dir=mapId+'-'+Date.now()+'-'+randomUUID().slice(0,6)
   const path=join(parent,dir)
   await mkdir(path)
   for(const f of files)await writeFile(join(path,f.name),f.data,{flag:'wx'})
   await writeFile(join(path,'annotations.json'),body,{flag:'wx'})
   reply(201,{dir,path})
  }catch{reply(400)}
 }
}
