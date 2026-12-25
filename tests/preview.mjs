// Serve only the web bundle. Chrome Headless Shell has no interactive browser UI.
import {createServer} from 'node:http'
import {spawn} from 'node:child_process'
import {readFile,writeFile,mkdtemp,mkdir} from 'node:fs/promises'
import {extname,join,resolve,sep} from 'node:path'
import {pathToFileURL} from 'node:url'
import {once} from 'node:events'
import assert from 'node:assert/strict'
const types={'.html':'text/html','.js':'text/javascript','.json':'application/json','.css':'text/css'}
const root=resolve('web')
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
 const record=process.argv.includes('--record')
 if(record)await call('Page.addScriptToEvaluateOnNewDocument',{source:`
    let callbacks=[],elapsed=0
    window.requestAnimationFrame=f=>callbacks.push(f)
    window.step=()=>{elapsed+=1000/24;const batch=callbacks;callbacks=[];for(const f of batch)f(elapsed)}
 `})
 await call('Page.navigate',{url:process.argv.includes('--standalone')?pathToFileURL(resolve('preview/Northline.html')).href:'http://127.0.0.1:'+serve.address().port})
 if(record){
   for(let i=0;i<70&&!await run('document.querySelectorAll("#list button").length===6');i++)await delay(100)
   await delay(700)
   await run('step()')
   assert.equal(await run('document.body.dataset.ready'),'yes',JSON.stringify(errors))
   const ff=spawn(process.env.FFMPEG || 'ffmpeg',
      ['-hide_banner','-loglevel','error','-y','-threads','2','-f','image2pipe','-framerate','24','-vcodec','mjpeg','-i','pipe:0','-an','-c:v','libx264','-threads','3','-preset','veryfast','-crf','15','-pix_fmt','yuv420p','-movflags','+faststart','preview/Northline-tour.mp4'],
      {windowsHide:true,stdio:['pipe','ignore','pipe']})
   const closed=once(ff,'close')
   ff.stderr.on('data',chunk=>console.error(chunk.toString()))
   const steps={36:['inspect'],124:['container'],166:['container'],176:['follow','[data-mode=B]'],263:['trace'],304:['[data-mode=C]','inspect']}
   try{
    for(let frame=0;frame<384;frame++){
     const clicks=(steps[frame]||[]).map(c=>'document.querySelector('+JSON.stringify(c.startsWith('[')?c:'#'+c)+').click();').join('')
     const radius=frame>=179&&frame<=221?Math.round(23-(frame-179)*8/42):null
     await run(clicks+(radius===null?'':'document.getElementById("radius").value='+radius+';document.getElementById("radius").dispatchEvent(new Event("input"));')+'step()')
     const {data}=await call('Page.captureScreenshot',{format:'jpeg',quality:96,optimizeForSpeed:true})
     if(!ff.stdin.write(Buffer.from(data,'base64')))await once(ff.stdin,'drain')
     const still=({92:'loot',148:'loose-items',240:'follow',358:'return'})[frame]
     if(still){
       const capture=await call('Page.captureScreenshot',{format:'png'})
       await writeFile('preview/'+still+'.png',Buffer.from(capture.data,'base64'))
     }
    }
   }finally{ff.stdin.end()}
   assert.equal((await closed)[0],0)
   assert.equal(errors.length,0,JSON.stringify(errors))
   console.log('PASS Northline-tour.mp4 384 frames')
 }else{
 for(let i=0;i<40&&!await run('document.body?.dataset.ready');i++)await delay(150)
 assert.equal(await run('document.body?.dataset.ready'),'yes',JSON.stringify(errors))
 async function capture(name){
  await delay(1350)
  const {data}=await call('Page.captureScreenshot',{format:'png'})
  await writeFile('preview/'+name+'.png',Buffer.from(data,'base64'))
 }
 if(process.argv.includes('--nav')){
  const click=id=>run('document.getElementById("'+id+'").click()')
  await click('plan')
  await capture('customs_nav_overview')
  assert.equal(await run('document.getElementById("pitch").value'),'45')
  assert.equal(await run('document.querySelectorAll("#stops button").length'),6)
  assert.match(await run('document.getElementById("place").textContent'),/^室外/)
  await click('stair')
  await capture('customs_nav_building')
  assert.equal(await run('document.getElementById("pitch").value'),'45')
  await click('go');await delay(700);await click('go')
  assert.equal(await run('document.getElementById("go").textContent'),'继续跑图')
  await run('const pitch=document.getElementById("pitch");pitch.value=57;pitch.dispatchEvent(new Event("input"))')
  assert.equal(await run('document.getElementById("pitch").value'),'57')
  await click('follow')
  assert.equal(await run('document.getElementById("pitch").value'),'45')
  for(const mode of ['A','B','C']){
   await run('document.querySelector("[data-mode='+mode+']").click()')
   assert.equal(await run('document.querySelector("#cuts .active").dataset.mode'),mode)
  }
  await click('fixed')
  assert.equal(await run('document.getElementById("pitch").value'),'45')
  await click('exit')
  assert.equal(await run('document.querySelectorAll("#stops button").length'),7)
  assert.equal(errors.length,0,JSON.stringify(errors))
  console.log('PASS navigation overview, stairs, controls, extension')
 }else{
 await run('document.querySelector("#trace").click()')
 await capture('customs')
 await run('document.querySelector("#inspect").click()')
 await capture('loot')
 assert.equal(await run('document.querySelectorAll(".spot:not([hidden])").length'),12)
 await run('document.querySelector("#container").click()')
 await capture('loose-items')
 assert.equal(await run('document.querySelectorAll(".spot:not([hidden])").length'),6)
 await run('document.querySelector("#container").click()')
 assert.equal(await run('document.querySelectorAll("#list button").length'),6)
 await run('document.querySelector("#overview").click();document.querySelector("[data-mode=A]").click()')
 await capture('overview')
 await run('document.querySelector("#follow").click();document.querySelector("[data-mode=B]").click()')
 await capture('follow')
 await run('document.querySelector("[data-mode=C]").click();document.querySelector("#list button").click()')
 await capture('objective')
 assert.equal(errors.length,0,JSON.stringify(errors))
 console.log('PASS WebGL / 6 markers / A B C / follow / task focus / 6 screenshots')
 }
 }
}finally{
 if(ws?.readyState===1)ws.send(JSON.stringify({id:9999,method:'Browser.close'}))
 ws?.close()
 if(child.exitCode===null)await Promise.race([once(child,'exit'),delay(1200)])
 if(child.exitCode===null)child.kill()
 serve.closeAllConnections();serve.close()
}
