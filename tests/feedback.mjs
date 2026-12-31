import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import worker,{assemble,FeedbackLimit} from '../cloudflare/feedback-worker/worker.mjs'
import {position,markdown,redact,submit,capture,textSize} from '../ui/feedback.ts'

const ticket={category:'map',title:'Door',description:'Door off axis',website:'',contact:'',
 context:position({mapId:'customs',world:{x:181.123456,y:2,z:-165},cut:{mode:'D'},floor:1,hitFloor:2})}
const issues='https://github.com/test/project/issues/'
const prefix='data:image/webp;base64,'
// Synthetic 1x1 lossy frame
const frame=Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA','base64')
const screenshot=prefix+frame.toString('base64')
test('pin context, private text, offline markdown and receipt validation',async()=>{
 assert.deepEqual(ticket.context,{map:'customs',xyz:'181.123456, 2, -165',point:'pin',cut:'D',floor:'2F'})
 assert.match(markdown(ticket),/181.123456, 2, -165/)
 assert.doesNotMatch(redact('ok\n/home/demo/doc\npassword=sample\nZ:/private/foo'),/demo|sample|private/)
 assert.ok(textSize({...ticket,description:'文'.repeat(1400)})>4096)
 await assert.rejects(submit(ticket,undefined,'',issues),e=>e===503)
 await assert.rejects(submit(ticket,{invoke:async()=>({number:1,url:'https://example.org'})},'',issues),e=>e===502)
})
test('redraw before sampling, reject black frames and lost contexts',t=>{
 let drawn=false
 const board={canvas:{width:1280,height:720},engine:{qa:{capture(){drawn=true}},renderer:{getContext:()=>({isContextLost:()=>false})}}}
 const data=new Uint8Array(128)
 const tile={getContext:()=>({drawImage(){assert.ok(drawn)},getImageData:()=>({data})}),toDataURL:()=>screenshot}
 globalThis.document={createElement:()=>tile}
 t.after(()=>delete globalThis.document)
 assert.throws(()=>capture(board))
 data[124]=240
 assert.equal(capture(board).bytes,frame.length)
 board.engine.renderer.getContext=()=>({isContextLost:()=>true})
 assert.throws(()=>capture(board))
})
test('labels, UTF8 budget, image envelope, context allowlist and honeypot',()=>{
 for(const [category,label] of Object.entries({map:'map-bug',bug:'bug',feature:'enhancement',other:null}))
  assert.deepEqual(assemble({...ticket,category}).issue.labels,['user-feedback',label].filter(Boolean))
 for(const [input,code] of [[{website:'bot'},400],[{description:'文'.repeat(1400)},413],[{context:{path:'x'}},400],[{screenshot:prefix+'AAAA'},415],[{screenshot:prefix+Buffer.alloc(500001).toString('base64')},413]])
  assert.throws(()=>assemble({...ticket,...input}),e=>e===code)
 assert.equal(assemble({...ticket,screenshot}).bytes.length,frame.length)
 const extended=Buffer.concat([frame.subarray(0,12),Buffer.from('VP8X'),Buffer.from([10,0,0,0,32]),Buffer.alloc(9),Buffer.from('ICCP'),Buffer.from([2,0,0,0,1,2]),frame.subarray(12)])
 extended.writeUInt32LE(extended.length-8,4)
 assert.deepEqual(Buffer.from(assemble({...ticket,screenshot:prefix+extended.toString('base64')}).bytes),frame)
})
test('loopback Worker HTTP / RS256 exchange / R2 cleanup / rate limit',async t=>{
 const origin='http://127.0.0.1:5179',local=globalThis.fetch
 const keys=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,hash:'SHA-256',publicExponent:new Uint8Array([1,0,1])},true,['sign','verify'])
 const pem=Buffer.from(await crypto.subtle.exportKey('pkcs8',keys.privateKey)).toString('base64')
 const token=crypto.randomUUID(),files=new Map(),db=new Map()
 const env={GITHUB_REPOSITORY:'test/project',GITHUB_APP_ID:'123',GITHUB_APP_INSTALLATION_ID:'42',
  GITHUB_APP_PRIVATE_KEY:['-----BEGIN '+'PRIVATE KEY-----',pem,'-----END PRIVATE KEY-----'].join('\n'),
  ALLOWED_ORIGINS:origin,HOURLY_LIMIT:3,SCREENSHOT_BASE:'https://images.invalid',
  SCREENSHOTS:{put:async(k,v)=>files.set(k,v),delete:async k=>files.delete(k)}}
 const limiter=new FeedbackLimit({storage:{kv:{get:k=>db.get(k),put:(k,v)=>db.set(k,v)},setAlarm:async()=>{}}},env)
 env.LIMITS={idFromName:k=>k,get:()=>limiter}
 const server=createServer(async(req,res)=>{
  const chunks=[]
  for await(const c of req)chunks.push(c)
  const r=await worker.fetch(new Request('http://localhost'+req.url,{method:'POST',headers:{...req.headers,'CF-Connecting-IP':'127.0.0.1'},body:Buffer.concat(chunks)}),env)
  res.writeHead(r.status,Object.fromEntries(r.headers));res.end(await r.text())
 })
 server.listen(0,'127.0.0.1')
 await once(server,'listening')
 t.after(()=>{globalThis.fetch=local;server.close()})
 let failed=false,verified=0
 globalThis.fetch=async(url,init)=>{
  const body=JSON.parse(init.body)
  if(url==='https://api.github.com/app/installations/42/access_tokens'){
   const [h,p,s]=init.headers.Authorization.slice(7).split('.')
   assert.ok(await crypto.subtle.verify('RSASSA-PKCS1-v1_5',keys.publicKey,Buffer.from(s,'base64url'),Buffer.from(h+'.'+p)))
   assert.equal(JSON.parse(Buffer.from(p,'base64url')).iss,'123')
   assert.deepEqual(body,{repositories:['project'],permissions:{issues:'write'}})
   verified++
   return Response.json({token})
  }
  assert.equal(url,'https://api.github.com/repos/test/project/issues')
  assert.equal(init.headers.Authorization,'Bearer '+token)
  assert.match(body.body,/feedback\/.*\.webp/)
  assert.deepEqual(body.labels,['user-feedback','map-bug'])
  return Response.json({number:7},{status:failed?502:201})
 }
 const post=(data,o=origin)=>local('http://127.0.0.1:'+server.address().port+'/api/feedback',{method:'POST',headers:{origin:o,'content-type':'application/json'},body:JSON.stringify(data)})
 assert.equal((await post(ticket,'null')).status,403)
 assert.equal((await post({...ticket,website:'x'})).status,400)
 const payload={...ticket,screenshot}
 const ok=await post(payload)
 assert.equal(ok.status,201)
 assert.equal(ok.headers.get('access-control-allow-origin'),origin)
 assert.deepEqual(await ok.json(),{number:7,url:issues+'7'})
 assert.equal(verified,1)
 failed=true
 assert.equal((await post(payload)).status,502)
 assert.equal(files.size,1)
 for(const k of ['GITHUB_APP_ID','GITHUB_APP_INSTALLATION_ID','GITHUB_APP_PRIVATE_KEY'])delete env[k]
 env.GITHUB_TOKEN=token;failed=false
 assert.equal((await post(payload)).status,201)
 assert.equal((await post(payload)).status,429)
})

test('feedback and screenshot preview use the shared layer lifecycle and focus targets',async()=>{
 const {readFile}=await import('node:fs/promises')
 const ui=await readFile(new URL('../ui/FeedbackDialog.tsx',import.meta.url),'utf8')
 assert.doesNotMatch(ui,/<dialog\b|HTMLDialogElement|showModal\(|createPortal|dialog\[open\]/)
 assert.equal(ui.match(/<Dialog\.Root\b/g)?.length,2)
 assert.equal(ui.match(/<Dialog\.Portal\b/g)?.length,2)
 assert.match(ui,/useLayer\(showing,dismiss\)/)
 assert.match(ui,/useLayer\(zoomed,/)
 assert.match(ui,/finalFocus=\{restoreFocus\}/)
 assert.match(ui,/finalFocus=\{thumb\}/)
 const css=await readFile(new URL('../ui/feedback.css',import.meta.url),'utf8')
 assert.doesNotMatch(css,/#[a-f0-9]{3,8}\b|::backdrop|\[open\]|\u00b7/i)
})
