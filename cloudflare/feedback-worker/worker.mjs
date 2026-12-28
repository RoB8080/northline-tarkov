// Cloudflare module worker. Never expose installation credentials to the client.
const enc=new TextEncoder()
const limit=500_000, maxBody=700_000
const labels=new Map([['map','map-bug'],['bug','bug'],['feature','enhancement'],['other',null]])
const check=(ok,status=400)=>{if(!ok)throw status}
const b64=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
const part=obj=>b64(enc.encode(JSON.stringify(obj)))
export async function jwt(app,key,now=Math.floor(Date.now()/1000)){
 const pem=key.replaceAll('\\n','\n').trim().match(/^-----BEGIN PRIVATE KEY-----([a-zA-Z0-9+/=\s]+)-----END PRIVATE KEY-----$/)
 check(pem,503)
 const data=part({alg:'RS256',typ:'JWT'})+'.'+part({iss:String(app),iat:now-60,exp:now+540})
 const algo='RSASSA-PKCS1-v1_5'
 const signing=await crypto.subtle.importKey('pkcs8',Uint8Array.from(atob(pem[1].replace(/\s/g,'')),c=>c.charCodeAt(0)),{name:algo,hash:'SHA-256'},false,['sign'])
 return data+'.'+b64(new Uint8Array(await crypto.subtle.sign(algo,signing,enc.encode(data))))
}
async function post(path,token,body){
 const r=await fetch('https://api.github.com'+path,{method:'POST',redirect:'error',signal:AbortSignal.timeout(12000),
  headers:{'User-Agent':'Northline-Feedback','Accept':'application/vnd.github+json','Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(body)})
 check(r.ok,502)
 return r.json()
}
async function auth(env,repo){
 const {GITHUB_APP_ID:app,GITHUB_APP_INSTALLATION_ID:id,GITHUB_APP_PRIVATE_KEY:key}=env
 if(!app&&!id&&!key){check(env.GITHUB_TOKEN,503);return env.GITHUB_TOKEN}
 check(app&&key&&/^\d+$/.test(id),503)
 const out=await post('/app/installations/'+id+'/access_tokens',await jwt(app,key),{repositories:[repo.split('/')[1]],permissions:{issues:'write'}})
 check(out.token,502)
 return out.token
}
// One durable object per hashed address. Synchronous SQLite storage within a single turn.
export class FeedbackLimit{
 constructor(state,env){this.state=state;this.env=env}
 async fetch(){
  const db=this.state.storage,now=Date.now(),min=now-3600000
  const max=Number(this.env.HOURLY_LIMIT||5)
  const hits=(db.kv.get('times')||[]).filter(t=>t>min)
  if(hits.length>=max)return new Response(null,{status:429})
  db.kv.put('times',[...hits,now])
  await db.setAlarm(now+3600000)
  return new Response(null,{status:204})
 }
 async alarm(){await this.state.storage.deleteAll()}
}
async function throttle(req,env){
 const ip=req.headers.get('CF-Connecting-IP')
 check(ip&&env.LIMITS,503)
 const key=b64(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(ip))))
 const r=await env.LIMITS.get(env.LIMITS.idFromName(key)).fetch('https://limit.local/')
 check(r.status===204,r.status===429?429:503)
}
async function read(req){
 check(req.headers.get('content-type')?.split(';')[0].trim()==='application/json',415)
 check(+req.headers.get('content-length')<=maxBody,413)
 const reader=req.body?.getReader()
 check(reader)
 const buffer=new Uint8Array(maxBody)
 let n=0
 for(;;){
  const {done,value}=await reader.read()
  if(done)break
  if(n+value.length>maxBody){await reader.cancel();throw 413}
  buffer.set(value,n);n+=value.length
 }
 try{return JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(buffer.subarray(0,n)))}catch{throw 400}
}
function image(s){
 check(typeof s==='string'&&s.startsWith('data:image/webp;base64,'),415)
 let bytes
 try{bytes=Uint8Array.from(atob(s.slice(23)),c=>c.charCodeAt(0))}catch{throw 415}
 check(bytes.length<=limit,413)
 let view=new DataView(bytes.buffer)
 const four=i=>String.fromCharCode(...bytes.slice(i,i+4))
 check(bytes.length>=30&&four(0)==='RIFF'&&view.getUint32(4,true)===bytes.length-8&&four(8)==='WEBP',415)
 // Chrome may include an ICC profile in an extended WebP. Publish only the frame.
 if(four(12)==='VP8X'){
  check(view.getUint32(16,true)===10&&bytes[20]===32&&four(30)==='ICCP'&&bytes.length>=38,415)
  const size=view.getUint32(34,true),start=38+size+size%2
  check(start+18<=bytes.length&&four(start)==='VP8 ',415)
  bytes.copyWithin(12,start)
  bytes=bytes.slice(0,bytes.length-start+12)
  view=new DataView(bytes.buffer)
  view.setUint32(4,bytes.length-8,true)
 }
 check(four(12)==='VP8 '&&view.getUint32(16,true)+20+(view.getUint32(16,true)%2)===bytes.length,415)
 check(bytes[23]===157&&bytes[24]===1&&bytes[25]===42,415)
 for(const pos of [26,28]){const d=view.getUint16(pos,true)&16383;check(d>0&&d<=2048,415)}
 return bytes
}
const literal=s=>s.trim().replaceAll('@','@\u200b').replaceAll('`','ˋ').replace(/\r\n?/g,'\n')
const block=s=>'\n\n```text\n'+literal(s)+'\n```'
export function assemble(data){
 check(data&&typeof data==='object'&&!Array.isArray(data))
 const {category,title,description,contact='',context={},website='',screenshot}=data
 check(Object.keys(data).every(k=>['title','category','description','contact','context','website','screenshot'].includes(k)))
 check(website===''&&labels.has(category)&&[title,description,contact].every(s=>typeof s==='string'))
 check(title.trim()&&description.trim()&&title.length<=140&&!/[\r\n]/.test(title+contact)&&contact.length<=160)
 const patterns={
  version:/^\d+[.\w-]{0,39}$/,system:/^(Windows|macOS|Linux|Web)$/,language:/^(zh-CN|en)$/,mode:/^(regular|pve|pvp-season)$/,
  map:/^[a-z0-9_-]{1,50}$/,floor:/^(B\d{1,2}|\d{1,2}F|Surface)$/,cut:/^[ABCD]$/,
  point:/^(pin|target)$/,xyz:/^-?\d{1,6}(\.\d{1,6})?(, -?\d{1,6}(\.\d{1,6})?){2}$/,
  error:/^(read|decode|assemble|upload|network|hash|disk|offline|version|webgl|runtime)$/
 }
 check(context&&typeof context==='object'&&!Array.isArray(context)&&Object.entries(context).every(([k,v])=>Object.hasOwn(patterns,k)&&typeof v==='string'&&patterns[k].test(v)))
 check(enc.encode(JSON.stringify({category,title,description,contact,context})).length<=4096,413)
 const lines=Object.entries(context).map(([k,v])=>k+': '+v).join('\n')
 const body='**Northline / '+category+'**'+block(description)+(contact.trim()?'\n\n**Contact**'+block(contact):'')+(lines?'\n\n**Context**'+block(lines):'')
 return {issue:{title:literal(title),body,labels:['user-feedback',labels.get(category)].filter(Boolean)},bytes:screenshot===undefined?null:image(screenshot)}
}
async function issue(req,env){
 const {issue,bytes}=assemble(await read(req))
 await throttle(req,env)
 const repo=env.GITHUB_REPOSITORY
 check(/^[\w-]+\/[\w.-]+$/.test(repo)&&!repo.endsWith('/..')&&!repo.endsWith('/.'),503)
 if(bytes)check(env.SCREENSHOTS&&/^https:\/\/[\w.-]+(?:\/[\w-]+)*\/?$/.test(env.SCREENSHOT_BASE),422)
 const token=await auth(env,repo)
 let key
 if(bytes){
  key='feedback/'+new Date().toISOString().slice(0,10)+'/'+crypto.randomUUID()+'.webp'
  await env.SCREENSHOTS.put(key,bytes,{httpMetadata:{contentType:'image/webp',cacheControl:'public,max-age=86400'}})
  issue.body+='\n\n![Northline]('+env.SCREENSHOT_BASE.replace(/\/$/,'')+'/'+key+')'
 }
 try{
  const out=await post('/repos/'+repo+'/issues',token,issue)
  check(Number.isSafeInteger(out.number)&&out.number>0,502)
  return {number:out.number,url:'https://github.com/'+repo+'/issues/'+out.number}
 }catch(e){if(key)await env.SCREENSHOTS.delete(key).catch(()=>{});throw e}
}
export default {async fetch(req,env){
 const origin=req.headers.get('Origin')
 const headers={'Cache-Control':'no-store',Vary:'Origin'}
 const send=(data,status)=>Response.json(data,{status,headers})
 if(new URL(req.url).pathname!=='/api/feedback')return send({},404)
 if(!origin||!(env.ALLOWED_ORIGINS||'').split(',').map(s=>s.trim()).includes(origin)||origin==='null')return send({},403)
 Object.assign(headers,{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'Content-Type','Access-Control-Allow-Methods':'POST, OPTIONS'})
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers})
 if(req.method!=='POST')return send({},405)
 try{return send(await issue(req,env),201)}
 catch(e){return send({error:'feedback'},Number.isInteger(e)?e:502)}
}}
