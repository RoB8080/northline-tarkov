// Serve only the web bundle. Chrome Headless Shell has no interactive browser UI.
import {createServer} from 'node:http'
import {spawn} from 'node:child_process'
import {readFile,writeFile,mkdtemp,mkdir} from 'node:fs/promises'
import {extname,join,resolve,sep} from 'node:path'
import {pathToFileURL} from 'node:url'
import {once} from 'node:events'
import assert from 'node:assert/strict'
const types={'.png':'image/png','.bin':'application/octet-stream','.html':'text/html','.js':'text/javascript','.json':'application/json','.css':'text/css'}
const root=resolve('dist')
const serve=createServer(async(req,res)=>{
 try{
  const path=resolve(root,'.'+(req.url==='/'?'/index.html':req.url))
  if(!path.startsWith(root+sep)||!types[extname(path)])throw Error()
  const body=await readFile(path)
  res.writeHead(200,{'content-type':types[extname(path)]+';charset=utf-8'}).end(body)
 }catch{res.writeHead(404).end()}
})
serve.listen(0,'127.0.0.1');await once(serve,'listening')
await mkdir('.local',{recursive:true})
const dir=await mkdtemp(resolve('.local/chrome-'))
await mkdir('preview',{recursive:true})
const child=spawn(process.env.CHROME_HEADLESS || 'chrome-headless-shell',
 ['--headless','--renderer-process-limit=1','--js-flags=--max-old-space-size=80','--disable-gpu-shader-disk-cache','--disable-extensions','--user-data-dir='+dir,'--remote-debugging-port=0','--no-first-run','--disable-background-networking',
 '--disable-sync','--disable-crash-reporter','--disable-breakpad','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader',
 '--window-size=1440,900','about:blank'],{windowsHide:true,stdio:['ignore','ignore','pipe']})
const delay=ms=>new Promise(ok=>setTimeout(ok,ms))
let ws,call
try{
 const endpoint=await new Promise((ok,reject)=>{
  child.stderr.on('data',chunk=>{const url=String(chunk).match(/ws:\/\/127\.0\.0\.1:(\d+)/);if(url)ok('http://127.0.0.1:'+url[1])})
  child.on('error',reject);child.on('exit',code=>reject(Error('shell exit '+code)))
  setTimeout(()=>reject(Error('shell startup timeout')),9000).unref()
 })
 const pages=await fetch(endpoint+'/json/list').then(r=>r.json())
 ws=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl)
 await once(ws,'open')
 const queue=new Map(),errors=[]
 let id=0
 ws.onmessage=e=>{
  const r=JSON.parse(e.data)
  if(r.method==='Runtime.exceptionThrown'||r.params?.type==='error')errors.push(JSON.stringify(r).slice(0,800))
  if(queue.has(r.id)){queue.get(r.id)(r);queue.delete(r.id)}
 }
 call=async(method,params={})=>{
  const key=++id
  const p=new Promise((ok,reject)=>{queue.set(key,ok);setTimeout(()=>reject(Error(method+' timeout')),12000).unref()})
  ws.send(JSON.stringify({id:key,method,params}))
  const r=await p
  if(r.error||r.result.exceptionDetails)throw Error(JSON.stringify(r).slice(0,500))
  return r.result
 }
 const run=async expression=>(await call('Runtime.evaluate',{expression,returnByValue:true})).result.value
 await delay(500)
 await call('Runtime.enable')
 await call('Page.enable')

 await call('Performance.enable')
 await call('Page.addScriptToEvaluateOnNewDocument',{source:"window.northlineProbe={frames:[],map:0,tree:0}"})
 await call('Page.navigate',{url:'http://127.0.0.1:'+serve.address().port})
 async function waitFor(expression){
  for(let i=0;i<100;i++){if(await run(expression))return;await delay(120)}
  throw Error(expression+' '+await run('document.body.innerText.slice(0,450)')+errors.slice(0,1))
 }
 const click=s=>run('document.querySelector("'+s+'").click()')

 const metrics=async()=>Object.fromEntries((await call('Performance.getMetrics')).metrics.map(m=>[m.name,m.value]))
 await waitFor('northlineProbe.frames.length>0')
 await delay(1200)
 console.log('viewport',await run('[devicePixelRatio,...Array.from(document.querySelectorAll("canvas")).map(c=>[c.width,c.height]),document.querySelectorAll(".tags *").length,document.querySelectorAll(".viewport *").length]'))
 async function sample(kind,steps=20){
  await run('Object.assign(northlineProbe,{frames:[],tree:0,map:0})')
  const before=await metrics()
  const plane=()=>run('document.querySelector(".graphPlane")?.style.transform')
  const old=await plane()
  if(kind==='idle')await delay(1100)
  else await call('Runtime.evaluate',{awaitPromise:true,expression:`(async()=>{
   const tree='${kind}'==='tree'
   const el=document.querySelector(tree?'.graphArea':'canvas')
   const dispatch=(type,i)=>el.dispatchEvent(new PointerEvent(type,{pointerId:1,clientX:490+i*4,clientY:375+Math.sin(i*.22)*40,buttons:1,bubbles:true}))
   if(tree||'${kind}'==='drag')dispatch('pointerdown',0)
   const rotate=['rotate','keys'].includes('${kind}')
   const key=type=>document.body.dispatchEvent(new KeyboardEvent(type,{key:'e',bubbles:true}))
   if(rotate)key('keydown')
   const times=[];let previous=performance.now()
   for(let i=1;i<=${steps};i++){
    await new Promise(requestAnimationFrame)
    const now=performance.now();times.push(now-previous);previous=now
    if('${kind}'==='zoom')el.dispatchEvent(new WheelEvent('wheel',{deltaY:-34,bubbles:true}))
    else if(!rotate)dispatch('pointermove',i)
   }
   if(rotate)key('keyup');else dispatch('pointerup',0)
   window.intervals=times.slice(1)
   await new Promise(requestAnimationFrame)
  })()`})
  if(kind==='tree')assert.notEqual(old,await plane())
  const after=await metrics()
  const s=await run('({...northlineProbe,intervals:window.intervals||[]})')
  const avg=a=>a.length?+(a.reduce((x,y)=>x+y,0)/a.length).toFixed(3):0
  const div=kind==='idle'?1:steps
  console.log(kind,JSON.stringify({frames:s.frames.length,mapReact:s.map,treeReact:s.tree,ms:avg(s.frames.map(f=>f.duration)),meanRAF:kind==='idle'?null:avg(s.intervals),last:s.frames.at(-1),clusterMs:avg(s.frames.map(f=>f.clusterMs||0)),...Object.fromEntries(['LayoutCount','RecalcStyleCount','ScriptDuration','LayoutDuration','RecalcStyleDuration','TaskDuration'].map(k=>[k,+((after[k]-before[k])*(k.endsWith('Duration')?1000:1)/div).toFixed(3)]))}))
  await delay(1000)
 }
 for(const kind of ['idle','drag','zoom','rotate'])await sample(kind)
 await click('#tasks-tab')
 await waitFor('!!document.querySelector(".graphArea")')
 await delay(800)
 console.log('tree nodes',await run('document.querySelectorAll(".qnode").length'))
 await sample('tree')
 if(await run('!!document.querySelector("#search-loot")')){
   await click('#map-tab');await waitFor('!!document.querySelector("#loot-loose")')
   await click('#loot-loose');await waitFor('!!document.querySelector("[data-loot-ready=true]")')
   await delay(500);await sample('drag')
   await click('button[title=显示全图]')
   await run('document.querySelectorAll(".lootFilter .lootOptions button[aria-pressed=false]").forEach(b=>b.click())')
   await waitFor('document.querySelectorAll(".lootFilter .lootOptions button[aria-pressed=true]").length===11')
   if(process.argv.includes('--pins')){
    // Same viewport and all categories enabled. Reverse the order on round two.
    for(const [i,pinned] of [false,true,true,false].entries()){
     if(i===1){
      await click('#search-loot')
      await waitFor('!!document.querySelector(".lootDialog .cmdRow")')
      await run('(()=>{const el=document.querySelector("#loot-search");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el,"比特币");el.dispatchEvent(new Event("input",{bubbles:true}))})()')
      await waitFor('document.querySelector(".lootDialog .cmdRow")?.innerText.includes("比特币")')
      await click('.lootDialog [data-item]')
     }else if(i===3)await click('.pinTray>button')
     assert.equal(await run('!!document.querySelector(".pinTray")'),pinned)
     await click('button[title=显示全图]')
     await delay(900)
     console.log('pinned',pinned)
     await sample('keys',50)
    }
   }else{await delay(1000);await sample('keys')}
   await sample('idle')
 }
 assert.equal(errors.length,0,JSON.stringify(errors))
}finally{
 if(ws?.readyState===1)ws.send(JSON.stringify({id:9999,method:'Browser.close'}))
 ws?.close()
 if(child.exitCode===null)await Promise.race([once(child,'exit'),delay(1200)])
 if(child.exitCode===null)child.kill()
 serve.closeAllConnections();serve.close()
}
