import {spawn} from 'node:child_process'
import type {IncomingMessage,ServerResponse} from 'node:http'
import {resolve} from 'node:path'
let active=false
export async function stashDev(req:IncomingMessage,res:ServerResponse){
 const local=['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress||'')
 const origin=req.headers.origin
 res.setHeader('Cache-Control','no-store')
 res.setHeader('Content-Type','application/json')
 if(!local||req.method!=='POST'||!/^http:\/\/(localhost|127\.0\.0\.1):5179$/.test(origin||'')||origin!=='http://'+req.headers.host||req.headers['content-type']!=='application/json'){
 res.writeHead(403).end('{}');return}
 if(active){res.writeHead(429).end('{"error":"busy"}');return}
 active=true
 try{
 const chunks:Buffer[]=[];let size=0
 for await(const chunk of req){size+=chunk.length;if(size>48*1024**2){res.writeHead(413).end('{}');return}chunks.push(chunk)}
 const raw=Buffer.concat(chunks)
 const value=JSON.parse(raw.toString())
 if(!['scan','install','status','plan','detail'].includes(value.op))throw Error()
 const result=await new Promise<Buffer>((ok,fail)=>{
 const proc=spawn(resolve('src-tauri/target/release/examples/stash_dev.exe'),[],{windowsHide:true,timeout:45000,stdio:['pipe','pipe','ignore']})
 const out:Buffer[]=[]
 proc.on('error',fail);proc.stdout.on('data',v=>out.push(v))
 proc.on('close',code=>code===0?ok(Buffer.concat(out)):fail(Error()))
 proc.stdin.on('error',fail);proc.stdin.end(raw)
 })
 res.end(result)
 }catch{res.writeHead(503).end('{"error":"runtime"}')}finally{active=false}
}
