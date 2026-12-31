// Serve only the web bundle. Chrome Headless Shell has no interactive browser UI.
import {createServer} from 'node:http'
import {checkControls} from './controls.mjs'
import {checkPageSwitches} from './page-switch.mjs'
import {spawn} from 'node:child_process'
import {readFile,writeFile,mkdtemp,mkdir} from 'node:fs/promises'
import {extname,join,resolve,sep} from 'node:path'
import {pathToFileURL} from 'node:url'
import {once} from 'node:events'
import assert from 'node:assert/strict'
const pageSwitch=process.argv.includes('--page-switch')
const types={'.pack':'application/octet-stream','.gz':'application/octet-stream','.webp':'image/webp','.png':'image/png','.bin':'application/octet-stream','.html':'text/html','.js':'text/javascript','.json':'application/json','.css':'text/css'}
const root=resolve('dist')
const serve=createServer(async(req,res)=>{
 try{
  const url=req.url.split('?')[0]
  const path=resolve(root,'.'+(url==='/'?'/index.html':url))
  if(!path.startsWith(root+sep)||!types[extname(path)])throw Error()
  // The distributed snapshot is neutral. Only the loopback test server uses local progress.
  const body=await readFile(url==='/maps/progress.json'&&!pageSwitch?resolve('maps/progress.json'):path)
  res.writeHead(200,{'content-type':types[extname(path)]+';charset=utf-8'}).end(body)
 }catch{res.writeHead(404).end()}
})
serve.listen(0,'127.0.0.1');await once(serve,'listening')
await mkdir('.local',{recursive:true})
const dir=await mkdtemp(resolve('.local/chrome-'))
await mkdir('preview',{recursive:true})
const child=spawn(process.env.CHROME_HEADLESS || 'chrome-headless-shell',
 ['--headless','--renderer-process-limit=1',...(pageSwitch?[]:['--js-flags=--max-old-space-size=80']),'--disable-gpu-shader-disk-cache','--disable-extensions','--user-data-dir='+dir,'--remote-debugging-port=0','--no-first-run','--disable-background-networking',
 '--disable-sync','--disable-crash-reporter','--disable-breakpad','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader',
 '--window-size=1440,900','about:blank'],{windowsHide:true,stdio:['ignore','ignore','pipe']})
const delay=ms=>new Promise(ok=>setTimeout(ok,ms))
let ws,call
checks:try{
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

 if(pageSwitch){
  await call('Page.addScriptToEvaluateOnNewDocument',{source:`
   localStorage.setItem('northline.map.v1.dismissed','true')
   window.glErrors=[]
   const proto=WebGL2RenderingContext.prototype,read=proto.getError
   proto.getError=function(){const code=read.call(this);if(code)glErrors.push(code);return code}
  `})
 }else await call('Page.addScriptToEvaluateOnNewDocument',{source:await readFile('tests/raid-fixture.js','utf8')})
 if(!pageSwitch)await call('Page.addScriptToEvaluateOnNewDocument',{source:`
  window.northlineProbe={frames:[],tree:0,map:0}
  // Check geometry as submitted to Canvas, including the inside of the 1px stroke.
  window.chips=[]
  window.tiles=new Set()
  window.iconsPainted={single:0,group:0,badFrame:0}
  window.pixelMatch=()=>{
   const images=document.querySelectorAll('.layerFilters img[data-symbol]')
   const tiles=[...window.tiles].map(c=>c.toDataURL())
   const matches=[]
   for(const img of images){
    const c=document.createElement('canvas');c.width=c.height=60
    c.getContext('2d').drawImage(img,0,0)
    if(tiles.includes(c.toDataURL()))matches.push(img.dataset.symbol)
   }
   return matches
  }
  const ctx=CanvasRenderingContext2D.prototype
  let border,tile,box
  for(const method of ['roundRect','fillRect','strokeRect','drawImage','fillText']){
   const draw=ctx[method]
   ctx[method]=function(...args){
    if(this.canvas.classList.contains('drawLayer')){
     if(method==='roundRect'){border=args;box=null}
     if(method==='strokeRect'||method==='fillRect')box=args
     if(method==='drawImage'){
      tile=args.slice(1);window.tiles.add(args[0])
      if(tile[2]===20){
       if(border&&Math.abs(tile[0]-border[0]-6.5)<.01)window.iconsPainted.group++
       else{
        window.iconsPainted.single++
        if(box&&Math.abs(box[0]+box[2]/2-tile[0]-10)<.1&&Math.abs(box[1]+box[3]/2-tile[1]-10)<.1)window.iconsPainted.badFrame++
       }
      }
      box=null
     }
     if(method==='fillText'&&/^×[0-9]+$/.test(args[0])){
      const [label,x]=args,[l,t,w,h]=border,[ix,iy,iw,ih]=tile
      const metrics=this.measureText(label)
      window.chips.push({label,left:ix-l-.5,top:iy-t-.5,bottom:t+h-.5-iy-ih,
        gap:x-ix-iw,right:l+w-.5-x-Math.max(metrics.width,metrics.actualBoundingBoxRight)})
      border=null
     }
    }
    return draw.apply(this,args)
   }
  }
 `})
 await call('Page.navigate',{url:'http://127.0.0.1:'+serve.address().port})
 async function waitFor(expression){
  for(let i=0;i<100;i++){if(await run(expression))return;await delay(120)}
  throw Error(expression+' '+await run('document.body.innerText.slice(0,450)')+errors.slice(0,1))
 }
 const click=s=>run('document.querySelector('+JSON.stringify(s)+').click()')
 async function shot(name){
  await delay(650)
  const {data}=await call('Page.captureScreenshot',{format:'png'})
  await writeFile('preview/'+name+'.png',Buffer.from(data,'base64'))
 }
 if(pageSwitch){
  await waitFor('!!document.querySelector("#dock")')
  // Wait for React effects and portal layout before measuring or sending a shortcut.
  const settled=async()=>{
   const dock='JSON.stringify(document.querySelector("#dock")?.getBoundingClientRect())'
   for(let i=0;i<25;i++){
    const first=await run(dock)
    await delay(120)
    if(first&&first===await run(dock))return
   }
   throw Error('Unstable dock layout')
  }
  console.log('PASS page switching',await checkPageSwitches({click,run,waitFor,settled}))
  await checkControls({click,run,waitFor,call,settled})
  assert.deepEqual(await run('glErrors'),[])
  assert.equal(await run('document.querySelector("canvas[aria-label]").getContext("webgl2").isContextLost()'),false)
  assert.deepEqual(errors,[])
  break checks
 }
 await waitFor('!!document.querySelector("#plan")')
 assert.equal(await run('!!document.querySelector("#distance")'),false)
 const textOf=s=>run('document.querySelector("'+s+'").innerText')
 assert.deepEqual(await run('Array.from(document.querySelectorAll(".layerFilters .layerGroup h3"),h=>h.firstChild.textContent.trim())'),['撤离点','设施与辅助','物资容器','散落物资'])
 assert.equal(await run('document.querySelector("#region").closest("section").querySelectorAll("button").length'),0)
 assert.equal(await run('["#exit-pmc","#exit-scav","#exit-shared",".poi","#loot-loose","#search-loot",".lootOptions"].every(k=>!!document.querySelector("#filter-panel "+k))'),true)
 assert.equal(await run('!!document.querySelector("#btr-toggle")'),false)
 assert.equal(await run('!!document.querySelector("#raid-toggle,#raid-demo,#deviate,.readout")'),false)
 assert.ok(!/模拟|偏航测试|·/.test(await textOf('body')))
 await run('document.querySelector("canvas").dispatchEvent(new MouseEvent("dblclick",{clientX:700,clientY:500,bubbles:true}))')
 assert.equal(await run('!!document.querySelector(".readout")'),false)
 await click('#settings-tab')
 await waitFor('!!document.querySelector("#paths [data-section]")')
 for(const id of ['window','keys','paths','minimap','maps','about','developer']){
  await click('[data-section="'+id+'"]')
  assert.equal(await run('document.querySelector("#paths [aria-current=page]").dataset.section'),id)
  assert.equal(await run('document.querySelectorAll("#paths h1,.nlBackdrop[data-open]").length'),1)
 }
 await click('[data-section="developer"]')
 await click('#developer-settings [role="switch"]')
 await click('[data-section="minimap"]')
 await click('[data-section="developer"]')
 assert.equal(await run('document.querySelector("#developer-settings [role=switch]").getAttribute("aria-checked")'),'true')
 await click('#developer-settings [role="switch"]')
 await click('[data-section="paths"]')
 await waitFor('!!document.querySelector("#paths #pick-logs")')
 await click('#pick-logs')
 await waitFor('document.querySelector("#paths").innerText.includes("E:/test/Logs")')
 await click('[data-section="minimap"]')
 await click('[data-section="paths"]')
 assert.ok((await textOf('#paths')).includes('E:/test/Logs'))
 await click('#pick-logs + button')
 await waitFor('document.querySelector("#paths").innerText.includes("E:/demo/Logs")')
 await click('#map-tab')
 assert.equal(await run('!!document.querySelector("#paths")'),false)
 console.log('PASS native directory selection, automatic reset and close with mocked IPC')
 await run('enterRaid("customs")')
 await waitFor('document.querySelector("#raid-map")?.innerText.includes("海关")')
 const initialTime=await textOf('#raid-toggle b')
 await delay(1150)
 assert.notEqual(await textOf('#raid-toggle b'),initialTime)
 await click('#raid-toggle');await click('#raid-pause')
 const pausedTime=await textOf('#raid-toggle b')
 await delay(1080)
 assert.equal(await textOf('#raid-toggle b'),pausedTime)
 const align=async value=>{
  await run('(()=>{const el=document.querySelector("#raid-controls input");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el,'+JSON.stringify(value)+');el.dispatchEvent(new Event("input",{bubbles:true}))})()')
  await click('#raid-controls button[type=submit]')
 }
 await align('01:65')
 assert.equal(await textOf('#raid-toggle b'),pausedTime)
 await align('02:59')
 await waitFor('document.querySelector("#raid-toggle").dataset.urgency==="danger"')
 for(const [n,value] of [[3,'03:59'],[2,'04:09'],[1,'03:59'],[0,'02:59']]){
  await run('document.querySelectorAll("#raid-controls [data-seconds]")['+n+'].click()')
  await waitFor('document.querySelector("#raid-toggle b").innerText==="'+value+'"')
 }
 await align('09:58')
 await waitFor('document.querySelector("#raid-toggle").dataset.urgency==="warn"')
 await click('#raid-pause')
 await shot('eft_ui_raid_clock')
 await click('#raid-reset')
 await waitFor('document.querySelector("#raid-toggle b").innerText.startsWith("34:")')
 await click('#raid-toggle')
 assert.equal(await run('!!document.querySelector(".readout")'),false)
 assert.equal(await run('document.querySelector("#local-position").getAttribute("aria-pressed")'),'true')
 await run('window.position=[-216.552,-1.462,-2.106,1.51]')
 await waitFor('!!document.querySelector(".readout")')
 await click('#local-position')
 await waitFor('!document.querySelector(".readout")')
 await click('#local-position')
 await waitFor('!!document.querySelector(".readout")')
 const windowSize=(width,height)=>call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false})
 await run('window.firstMap=document.querySelector(".viewport canvas");true')
 await click('#tasks-tab')
 await run(`(()=>{
 const f=document.createElement('iframe');f.src='/';f.id='test-mini'
 f.style='width:360px;height:360px;position:fixed;top:0;left:0;z-index:100;border:0'
 document.body.append(f);window.mini=f.contentWindow
 })()`)
 await waitFor('mini.document.body?.dataset.hud==="mini"&&mini.document.querySelector(".viewport")?.clientHeight===360')
 assert.equal(await run('document.body.dataset.hud'), 'normal')
 assert.equal(await run('mini.document.querySelector(".rail").offsetWidth'),0)
 assert.equal(await run('mini.document.querySelector(".viewport").clientWidth'),360)
 await waitFor('mini.document.querySelector("#raid-toggle")?.offsetWidth>0')
 await waitFor('Math.abs(mini.northlineProbe.camera?.x+216.552)<1 && mini.northlineProbe.camera.range<151')
 await waitFor('mini.document.querySelector(".freshness")?.innerText.includes("更新于")')
 await shot('northline_mini')
 await run('mini.hudMode("edit")')
 await waitFor('!!mini.document.querySelector(".miniTools")')
 assert.equal(await run('mini.document.querySelectorAll(".hudEdge").length'),8)
 await run('mini.document.querySelector(".miniTools [title=放大小地图]").click()')
 await waitFor('Math.abs(mini.northlineProbe.camera.range-120)<1')
 await shot('northline_edit')
 await run('mini.hudMode("mini")')
 await waitFor('mini.document.body.dataset.hud==="mini"&&document.querySelector("#tasks-tab").getAttribute("aria-pressed")==="true"')
 assert.equal(await run('firstMap===document.querySelector(".viewport canvas")'),true)
 await run('top.receiver=null;document.querySelector("#test-mini").remove()')
 await click('#settings-tab')
 await click('[data-section="keys"]')
 assert.equal(await run('document.querySelectorAll("#paths [data-record]").length'),4)
 await click('[data-clear="1"]')
 await waitFor('document.querySelectorAll("[data-record]")[1].textContent.includes("未绑定")')
 await click('[data-record="0"]')
 await run('window.dispatchEvent(new KeyboardEvent("keydown",{code:"F12",ctrlKey:true}))')
 await waitFor('document.querySelector("[data-record]").textContent.includes("Ctrl+F12")')
 await click('[data-record="2"]')
 await run('window.dispatchEvent(new KeyboardEvent("keydown",{code:"F12",ctrlKey:true}))')
 await waitFor('document.querySelectorAll("[data-record]")[2].getAttribute("aria-invalid")==="true"')
 await click('[data-record="3"]')
 await run('window.dispatchEvent(new KeyboardEvent("keydown",{code:"F8",altKey:true}))')
 await waitFor('document.querySelectorAll("[data-record]")[3].textContent.includes("Alt+F8")')
 await click('#hud-reset')
 await waitFor('document.querySelector("[data-record]").textContent.includes("Alt+M")')
 await shot('northline_settings')
 await click('#map-tab')
 await waitFor('document.querySelector(".rail").offsetWidth>0')
 await call('Emulation.clearDeviceMetricsOverride')
 await waitFor('document.body.dataset.hud==="normal"&&window.innerWidth===1440')
 await delay(550)
 console.log('PASS HUD 360 / edit / relock / settings / restored normal, shared canvas and preserved task page')
 console.log('PASS fixture raid timer, hidden idle, pause, thresholds, calibration and real-only coordinates')
 const showDisplay=async()=>{if(!await run('!!document.querySelector("#trail")'))await click('#map-display')}
 const trail=async(shown,n)=>{
  await showDisplay()
  await waitFor('document.querySelector("#trail")?.getAttribute("aria-checked")==="'+shown+'" && Number(document.querySelector("#clear-trail")?.innerText.match(/[0-9]+/)?.[0]||0)==='+n)
 }
 const record=async name=>{
  await run(`(()=>{const el=document.querySelector('#task-search');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,${JSON.stringify(name)});el.dispatchEvent(new Event('input',{bubbles:true}))})()`)
  await waitFor(`Array.from(document.querySelectorAll('.planEntry span[title]')).some(el=>(el.title===${JSON.stringify(name)}||el.parentElement.dataset.id===${JSON.stringify(name)}))`)
  await run(`Array.from(document.querySelectorAll('.planEntry span[title]')).find(el=>el.title===${JSON.stringify(name)}||el.parentElement.dataset.id===${JSON.stringify(name)}).closest('button').click()`)
 }
 // Sample actual, post-composition Canvas pixels rather than trusting the layer model.
 await waitFor('northlineProbe.exits?.some(e=>e.badge==="dual") && performance.getEntriesByType("resource").filter(e=>e.name.includes("/tarkov-icons/") && e.responseStatus===200).length>=18')
 await delay(220)
 const exitPixels=(badge,match='')=>run(`(()=>{
   const mark=northlineProbe.exits.find(p=>p.badge==='${badge}'&&p.title.includes(${JSON.stringify(match)}))
   if(!mark)return null
   const {x,y,title}=mark,c=document.querySelector('.drawLayer')
   const data=c.getContext('2d').getImageData(x-15,y-15,30,30).data
   const pixels=[[0,0,0],[0,0,0]]
   for(let i=0;i<data.length;i+=4){
    const r=data[i],g=data[i+1],b=data[i+2],p=pixels[i/4%30<15?0:1]
    if(g>135&&g-r>60&&g-b>30)p[0]++
    if(r>160&&r-g>50&&g-b>30)p[1]++
    if(b>150&&g-r>70&&b>g+5)p[2]++
   }
   return {x,y,pixels,title}
 })()`)
 const dual=await exitPixels('dual')
 assert.ok(dual&&dual.pixels[0][0]>40&&dual.pixels[1][1]>40&&dual.pixels[0][1]===0&&dual.pixels[1][0]===0,JSON.stringify(dual))
 assert.equal(await textOf('#exit-count'),'22 / 22')
 const hoverExit=async mark=>{
  await run('document.querySelector("canvas").dispatchEvent(new PointerEvent("pointermove",{bubbles:true,clientX:'+mark.x+',clientY:'+(66+mark.y)+'}))')
  await waitFor('document.querySelector(".lootTip").innerText.includes("PMC") && document.querySelector(".lootTip").innerText.includes("SCAV") && !document.querySelector(".lootTip").hidden')
 }
 await hoverExit(dual)
 const exitName=dual.title.split('　')[1].split('\n')[0]
 const toggleExit=async (side,count)=>{
  await click('#exit-'+side)
  await waitFor('document.querySelector("#exit-count").innerText==="'+count+' / 22"')
  await delay(120)
 }
 await toggleExit('scav',12)
 const green=await exitPixels('pmc',exitName)
 assert.ok(green.pixels.every(p=>p[0]>40&&p[1]===0))
 await toggleExit('pmc',1)
 const cyan=await exitPixels('shared')
 assert.ok(cyan.pixels.every(p=>p[2]>40)&&cyan.title.includes('合作'))
 await toggleExit('shared',0)
 assert.deepEqual(await run('northlineProbe.exits'),[])
 await toggleExit('scav',16)
 const amber=await exitPixels('scav',exitName)
 assert.ok(amber.pixels.every(p=>p[1]>40&&p[0]===0))
 await toggleExit('pmc',21);await toggleExit('shared',22)
 console.log('PASS 15 category PNGs, half split and single-color samples',JSON.stringify([dual,green,amber,cyan].map(m=>m.pixels)))
 assert.ok(await run('document.querySelectorAll(".layerFilters img.legendIcon").length===18 && [...document.querySelectorAll(".layerFilters img.legendIcon")].every(i=>i.complete&&i.naturalWidth===60&&i.src.startsWith("data:image/svg+xml"))'))
 await run('document.querySelectorAll(".poi button").forEach(b=>b.click())')
 await waitFor('document.querySelectorAll(".poi button[aria-pressed=true]").length===2')
 await delay(350)
 await run('document.querySelectorAll(".poi button").forEach(b=>b.click())')
 await waitFor('document.querySelectorAll(".poi button[aria-pressed=true]").length===0')
 await trail(true,1)
 const trailStyle=()=>run('(()=>{const s=getComputedStyle(document.querySelector("#trail"));return [s.width,s.height,s.borderRadius,s.backgroundColor]})()')
 const enabledStyle=await trailStyle()
 assert.deepEqual(enabledStyle.slice(0,3),['34px','18px','10px'])
 await click('#trail');await trail(false,1)
 assert.notEqual((await trailStyle())[3],enabledStyle[3])
 await click('#plan')
 await waitFor('document.querySelector("#distance")?.textContent.includes(" m")')
 await trail(false,1)
 const before=await textOf('#distance')
 await click('#trail');await trail(true,1)
 await run('window.position=[-200,-1.462,16,1.57]')
 await waitFor('document.querySelector("#distance").textContent.includes(" m")&&document.querySelector("#distance").textContent!=="'+before+'"')
 await trail(true,2)
 await click('#plan')
 await waitFor('!document.querySelector("#distance")')
 await trail(true,2)
 await showDisplay();await click('#clear-trail')
 await trail(true,0)
 await click('#plan')
 await waitFor('document.querySelector("#distance")?.textContent.includes(" m")')
 await trail(true,0)
 await click('#plan')
 const move=async(x,z)=>{
  await run('window.position=['+x+',-1.46,'+z+',1.57]')
  await waitFor('document.querySelector(".readout")?.innerText.includes("X '+x+'.0")')
 }
 for(const x of [-195,-190,-185,-180,-175])await move(x,16)
 await trail(true,5)
 await click('#plan')
 await waitFor('document.querySelector("#distance")?.textContent.includes(" m")')
 await shot('eft_ui_map_v2')
 assert.equal(await run('performance.getEntriesByType("resource").some(r=>r.name.endsWith(".loot.json"))'),false)
 const hold=async (key,selector='body',ms=105)=>{
  const emit=type=>run('document.querySelector("'+selector+'").dispatchEvent(new KeyboardEvent("'+type+'",{key:"'+key+'",bubbles:true}))')
  await emit('keydown');await delay(ms);await emit('keyup')
 }
 const camera=()=>run('window.northlineProbe.camera')
 const original=await camera()
 await click('#search-loot');await hold('q','#loot-search');await click('.lootDialog .cmdSearch button');await hold('w','#region')
 assert.deepEqual(await camera(),original)
 await hold('E');await delay(190)
 const rotated=await camera()
 assert.ok(rotated.yaw<original.yaw-.02)
 await hold('w');await delay(150)
 const moved=await camera()
 assert.ok(moved.x>rotated.x&&moved.z<rotated.z)
 await hold('q');await delay(160)
 assert.ok((await camera()).yaw>rotated.yaw)
 await click('#north')
 await waitFor('Math.abs(northlineProbe.camera.yaw-Math.PI)<.001')
 await click('button[title=显示全图]');await delay(800)
 assert.ok(!await run('document.querySelector(".slider,.bearing")!==null'))
 for(const k of ['tools','drawer','cache','other']){
  await click('#loot-'+k)
  await waitFor('pixelMatch().includes("'+k+'")')
  await click('#loot-'+k)
 }
 for(const cat of ['safe','medical','computer','weapon'])await click('#loot-'+cat)
 await waitFor('document.querySelector("[data-loot-ready=true]")&&document.querySelector(".drawLayer").dataset.example')
 await delay(850)
 assert.ok((await textOf('.layerFilters')).includes('锁门'))
 await run('northlineProbe.frames=[]')
 await hold('e','body',190);await hold('w','body',165);await delay(650)
 const stable=await run('northlineProbe.frames')
 assert.ok(stable.length>3)
 assert.equal(new Set(stable.map(f=>[f.revision,f.level,f.clusters].join("/"))).size,1)
 assert.ok(stable.every(f=>!f.merges&&!f.splits&&!f.pulses))
 const settled=async()=>{
  const count=await run('northlineProbe.frames.length')
  await delay(300)
  assert.equal(await run('northlineProbe.frames.length'),count)
 }
 await settled()
 await click('button[title=显示全图]');await delay(850)
 await run('northlineProbe.frames=[]')
 await click('#plan')
 await showDisplay();await click('#clear-trail')
 await move(-210,-5)
 await move(-219,0)
 assert.equal(await run('document.querySelector("#loot-needs")===null'),true)
 await click('#loot-loose')
 await click('button[title=回到玩家]')
 await delay(200)
 await run('document.querySelector("canvas").dispatchEvent(new WheelEvent("wheel",{deltaY:1640,bubbles:true}))')
 await delay(250)
 await shot('eft_ui_loot_v2')
 const changes=await run('northlineProbe.frames')
 assert.ok(changes.some(f=>f.splits>0)&&changes.some(f=>f.merges>0&&f.pulses>0))
 await delay(400);await settled()
 console.log('PASS locked levels while panning/rotating, bidirectional zoom transitions and idle',stable.length,'steady',changes.filter(f=>f.splits).length,'split',changes.filter(f=>f.merges).length,'merge frames')
 await click('#loot-jacket')
 await click('#loot-bags')
 await run('document.querySelector("canvas").dispatchEvent(new WheelEvent("wheel",{deltaY:330,bubbles:true}))')
 await delay(880)
 await waitFor('(()=>{const n=northlineProbe.frames.length; const stable=n===window.lastFrameCount;window.lastFrameCount=n;return stable})()')
 await settled()
 const featured=await exitPixels('dual')
 assert.ok(featured,'dual visible in loot view')
 await hoverExit(featured)
 await shot('eft_ui_extract_icons_v2')
 const iconsPainted=await run('window.iconsPainted')
 const matches=await run('pixelMatch()')
 console.log('Canvas icon check',iconsPainted,matches)
 assert.ok(iconsPainted.single>0&&iconsPainted.group>0&&!iconsPainted.badFrame)
 assert.deepEqual(matches.sort(),['pmc','scav','shared','lock','stairs','safe','weapon','tools','drawer','cache','other','jacket','medical','computer','bags','loose'].sort())
 const sizes=await run('window.chips')
 assert.ok(sizes.some(p=>p.label.length===2)&&sizes.some(p=>p.label.length===3))
 const eps=1e-7 // fractional CSS pixels at noninteger DPR
 const bad=sizes.find(p=>p.left<6-eps||p.right<6-eps||p.top<3-eps||p.bottom<3-eps||p.gap<4-eps||p.gap>5+eps)
 assert.ok(!bad,JSON.stringify(bad))
 console.log('PASS measured Canvas insets',sizes.length,'draws',sizes.find(p=>p.label.length===2),sizes.find(p=>p.label.length===3))
 await click('#loot-jacket');await click('#loot-bags');await delay(250)
 const example=await run('document.querySelector(".drawLayer").dataset.example.split(",").map(Number)')
 const pointer=type=>run('document.querySelector("canvas").dispatchEvent(new MouseEvent("'+type+'",{clientX:'+example[0]+',clientY:'+(example[1]+66)+',bubbles:true}))')
 await pointer('pointermove')
 await waitFor('document.querySelector(".lootHead")?.innerText.includes("×")')
 const zoom=async()=>(await camera()).range
 const initial=await zoom()
 await pointer('click');await delay(150)
 assert.ok(await zoom()<initial)
 await waitFor('document.querySelector("#loot-loose").getAttribute("aria-pressed")==="true"')
 for(const cat of ['safe','medical','computer','weapon'])await click('#loot-'+cat)
 await click('button[title=显示全图]')
 await waitFor('northlineProbe.camera.range==='+original.range)
 await click('#loot-loose')
 const enterSearch=term=>run('(()=>{const el=document.querySelector("#loot-search"); el.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el,'+JSON.stringify(term)+');el.dispatchEvent(new Event("input",{bubbles:true}));el.click()})()')
 const prevCamera=await camera()
 await click('#search-loot')
 await waitFor('document.querySelectorAll(".lootDialog .cmdRow").length>0')
 await enterSearch('比特币')
 await waitFor('document.querySelector(".lootDialog .cmdGold")?.innerText==="散落 9"')
 await click('.lootDialog [data-item]')
 await waitFor('!!document.querySelector(".pinTray")&&document.querySelector(".drawLayer").dataset.pinned')
 assert.equal(await run('document.querySelector("#loot-loose").getAttribute("aria-pressed")'),'false')
 await run('(()=>{const [x,y]=document.querySelector(".drawLayer").dataset.pinned.split(",").map(Number);const c=document.querySelector("canvas"),r=c.getBoundingClientRect();c.dispatchEvent(new MouseEvent("pointermove",{clientX:x+r.left,clientY:y+r.top,bubbles:true}))})()')
 await waitFor('document.querySelector(".lootRow[data-match=true]")?.innerText.includes("比特币")')
 await shot('eft_ui_loot_pin')
 await click('#search-loot')
 await enterSearch('气体分析仪')
 await waitFor('document.querySelector(".lootDialog [data-item]")?.innerText.includes("气体分析仪")')
 await click('.lootDialog .cmdRow input')
 await click('.cmdApply')
 await waitFor('document.querySelectorAll(".pinTray>div button").length===2')
 assert.deepEqual(await camera(),prevCamera)
 await click('.pinTray>div button')
 await waitFor('document.querySelectorAll(".pinTray>div button").length===1')
 await click('.pinTray>button')
 await waitFor('!document.querySelector(".pinTray")&&!document.querySelector(".drawLayer").dataset.pinned')
 console.log('PASS command search, pins, camera and reset')
 await click('#tasks-tab')
 await waitFor('document.querySelectorAll(".stageGrid [data-stage]").length===4 && !document.querySelector(".planPills")')
 await click('#tree-tab')
 await waitFor('!!document.querySelector(".advanceHead")')
 await click('#profile-tab')
 await waitFor('document.querySelectorAll(".traderRow").length===8')
 assert.equal(await run('document.querySelectorAll(".traderRow button").length'),32)
 await click('.batchLL button')
 await waitFor('document.querySelectorAll(".traderRow [aria-pressed=true]").length===8')
 await click('#trader-more')
 await waitFor('!!document.querySelector("#clear-traders")')
 await click('#clear-traders')
 await waitFor('!!document.querySelector("[role=alertdialog]")')
 await click('[role=alertdialog] button:last-child')
 await waitFor('document.querySelectorAll(".traderRow [aria-pressed=true]").length===0')
 await click('.sides button:last-child')
 await click('#tasks-tab')
 assert.equal(await run('document.querySelectorAll(".miniOverview,#profile-link,.gateLegend").length'),0)
 await click('#more-views')
 assert.equal(await run('document.querySelectorAll(".moreViews [data-mode]").length'),4)
 await click('[data-mode=all]')
 await waitFor('document.querySelectorAll(".qnode").length===502')
 assert.equal(await run('document.querySelectorAll(".connections g").length'),222)
 await shot('eft_ui_tree_v2')
 const z=await textOf('output')
 await click('#zoom-out');await waitFor('document.querySelector("output").innerText!=="'+z+'"')
 await click('#fit');await click('#locate')
 await click('.qnode:not(.chosen)')
 await click('#sync-log')
 await waitFor('document.querySelector(".sync").innerText.includes("已刷新")')
 assert.equal(await run('document.querySelectorAll(".stageGrid [role=checkbox]").length'),4)
 await click('[data-stage=ended] [role=checkbox]')
 await click('[data-stage=locked] [role=checkbox]')
 await record('同好俱乐部')
 await waitFor('!!document.querySelector(".goalItems [data-kind=quest] .questTag")')
 assert.ok(await run('!!document.querySelector(".goalItems [data-kind=regular]")'))
 assert.equal(await run('document.querySelectorAll(".goalItems [data-kind=regular] .questTag").length'),0)
 assert.doesNotMatch(await textOf('.taskChecklist'),/无需战局内找到|Found in Raid not required/)
 assert.equal(await run('document.querySelectorAll(".objective .firBadge").length'),0)
 assert.deepEqual(await run('[...document.querySelectorAll(".objective .goalMap")].map(el=>[el.parentElement.className,el.textContent])'),[['goalAttachment','海关'],['goalTitle','海关']])
 assert.equal(await run('document.querySelectorAll(".objective p").length'),0)
 assert.equal(await run('getComputedStyle(document.querySelector(".objective .inlineSlot")).paddingInlineStart'),'8px')
 await record('短缺')
 await waitFor('document.querySelectorAll(".objective .firBadge").length===2')
 await record('化学品 - 2')
 await waitFor('!!document.querySelector(".taskColumns")')
 await waitFor('document.querySelector(".spot")!=null')
 assert.equal(await run('document.querySelectorAll(".qnode,.miniOverview").length'),0)
 const name=await textOf('.dossier h1')
 await click('.chip')
 await waitFor('document.querySelector(".dossier h1").innerText!=="'+name+'"')
 await record('水瓶座行动')
 await waitFor('document.querySelector(".spot")!=null && document.querySelector(".brief .firBadge")!=null')
 await shot('eft_ui_detail_v2')
 await click('.spot')
 await waitFor('document.querySelector(".inspect")?.innerText.includes("水瓶座行动") && document.querySelector(".drawLayer").dataset.highlight==="true"')
 await click('#tasks-tab');await click('#tree-tab')
 await waitFor('!!document.querySelector(".graphArea")')
 await click('#map-tab')
 if(await run('!!document.querySelector("#distance")'))await click('#plan')
 const tid=await run('document.querySelector(".tick").dataset.id')
 await click('.tick');await waitFor('document.querySelector(".summary").innerText.includes("3 个位置")')
 await click('#tasks-tab')
 await record(tid)
 await waitFor('!!document.querySelector(".dossier")')
 await waitFor('document.querySelector(".dossier .taskStatus button").getAttribute("aria-selected")==="true"')
 await click('.dossier .taskStatus button:nth-child(2)')
 await click('#map-tab')
 await waitFor('document.querySelector(".summary").innerText.includes("6 个位置")')
 await click('.taskname');await click('.sub .row button:last-child')
 await waitFor('document.querySelector(".summary").innerText.includes("5 个位置")')
 await click('#apply')
 await waitFor('document.querySelector(".summary").innerText.includes("6 个位置")')
 await click('#dock')
 assert.equal(await run('!!document.querySelector(".atlas.left")'),true)
 assert.equal(await run('document.querySelector("#follow")'),null)
 await run('document.querySelector("#region").value="woods";document.querySelector("#region").dispatchEvent(new Event("change",{bubbles:true}))')
 await waitFor('document.querySelector(".mapname")?.innerText.includes("森林")')
 assert.equal(await textOf('#exit-count'),'18 / 18')
 await click('#btr-toggle')
 await waitFor('document.querySelector("#btr-arrive")?.disabled && JSON.parse(document.querySelector(".drawLayer").dataset.stations||"[]").length>=6')
 assert.ok((await textOf('#raid-map')).includes('海关'))
 assert.equal(await run('!!document.querySelector(".readout")'),false)
 await run('enterRaid("woods",[370.67,17.26,-595.67,1.51])')
 await waitFor('document.querySelector("#raid-map")?.innerText.includes("森林")')
 await click('#raid-toggle');await align('31:15');await click('#raid-toggle')
 await waitFor('document.querySelector(".btrStatus").innerText.includes("预计刷新窗口")')
 const stations=await run('JSON.parse(document.querySelector(".drawLayer").dataset.stations)')
 const [sx,sy,stop]=stations.find(r=>r[2]===5)??stations[1]
 await run('(()=>{const c=document.querySelector("canvas"),rect=c.getBoundingClientRect(); c.dispatchEvent(new MouseEvent("click",{clientX:'+sx+'+rect.left,clientY:'+sy+'+rect.top,bubbles:true}))})()')
 await waitFor('+document.querySelector("#btr-stop").value==='+stop)
 await click('#btr-arrive')
 await waitFor('document.querySelector(".btrTimes")?.innerText.includes("预计离站")')
 await run('document.querySelectorAll(".btrRoute")[1].click()')
 await waitFor('document.querySelectorAll(".btrRoute")[1].getAttribute("aria-pressed")==="true"')
 await click('#btr-depart')
 await waitFor('document.querySelector(".btrStatus").innerText.includes("前往")')
 const eta=await textOf('.btrTimes')
 await delay(1350)
 assert.notEqual(await textOf('.btrTimes'),eta)
 await click('#raid-toggle')
 await run('document.querySelectorAll("#raid-controls [data-seconds]")[1].click()')
 await click('#raid-toggle')
 await delay(300)
 await shot('eft_ui_btr_woods')
 await click('#btr-reset');await waitFor('!document.querySelector(".btrTimes")')
 await waitFor('!!document.querySelector(".readout")')
 await click('#btr-toggle')
 console.log('PASS Woods map station selection, auto clock, observation, route switch, countdown ETA',stations.length)
 await click("#plan")
 await waitFor('document.querySelector("#distance")?.textContent.includes(" m")')
 await click('#search-loot')
 await enterSearch('比特币')
 await waitFor('document.querySelector(".lootDialog .cmdGold")?.innerText==="散落 36"')
 await click('.lootDialog .cmdSearch button:last-child')
 await click('#loot-loose')
 await waitFor('document.querySelector("[data-loot-ready=true]") && document.querySelector("#loot-loose").ariaPressed==="true"')
 console.log('PASS lazy loot, hover, cluster zoom, FIR, search, WASD, continuous Q/E, reset, editable protection and Woods reload')
 for(const [region,count] of [['lighthouse',8],['streets-of-tarkov',6]]){
  await run('document.querySelector("#region").value="'+region+'";document.querySelector("#region").dispatchEvent(new Event("change",{bubbles:true}))')
  await waitFor('document.querySelector(".mapname")?.innerText.includes("'+(count===6?'塔科夫街区':'灯塔')+'")')
  await click('#btr-toggle')
  await waitFor('document.querySelector("#btr-stop")?.options.length==='+count+' && JSON.parse(document.querySelector(".drawLayer").dataset.stations||"[]").length>=3')
  console.log('PASS BTR',region,count)
 }
 await click('#tasks-tab');await click('#tree-tab')
 await run('enterRaid("sandbox")')
 await waitFor('document.querySelector("#raid-map")?.innerText==="中心区"')
 assert.equal(await run('document.querySelector("#tasks-tab").getAttribute("aria-pressed")'),'true')
 await click('#map-tab')
 assert.ok((await textOf('.mapname')).includes('塔科夫街区'))
 await click('#raid-map')
 await waitFor('document.querySelector(".mapname small")?.innerText.endsWith("GROUND-ZERO")')
 await run('enterRaid("sandbox_high",[76,24,180,1.52])')
 await waitFor('document.querySelector("#raid-map")?.innerText.includes("21+")')
 assert.equal(await run('document.querySelector("#region").value'),'ground-zero')
 await waitFor('document.querySelector(".readout")?.innerText.includes("X 76.0")')
 await click('#raid-map')
 await waitFor('document.querySelector(".mapname small")?.innerText.endsWith("GROUND-ZERO-21")')
 await run('enterRaid("sandbox",[78,24,182,0.52])')
 await waitFor('document.querySelector("#raid-map")?.innerText==="中心区" && document.querySelector(".readout")?.innerText.includes("X 78.0")')
 assert.equal(await run('document.querySelector("#region").value'),'ground-zero-21')
 console.log('PASS default screenshot tracking, off/on, two-way Ground Zero coordinates without view changes')
 await run('window.events.push([window.events[2][0],"timer","utcNow:12/23/2026 12:00:00 start:12/23/2026 11:40:00 escape:12/23/2026 12:09:00 PastTime:00:20:00 stop:01/01/0001 00:00:00 (startTime:, sessionTime:)"])')
 await waitFor('document.querySelector("#raid-toggle").dataset.urgency==="warn" && document.querySelector("#raid-toggle").title==="战局日志"')
 await click('#raid-toggle')
 await click('#raid-pause')
 await align('01:12')
 await delay(1700)
 assert.equal(await textOf('#raid-toggle b'),'01:12')
 await click('#raid-reset')
 await waitFor('document.querySelector("#raid-toggle b").innerText.startsWith("08:")')
 await run('window.events.push([window.events[2][0],"end",""])')
 await waitFor('!document.querySelector("#raid-toggle,.readout")')
 console.log('PASS mocked Tauri IPC, late clock refinement, local calibration, restore, exit')
 assert.equal(errors.length,0,JSON.stringify(errors))
 console.log('PASS four layer states, trail clearing and capture, 502 nodes, 222 links, zoom, chips, FIR, POI focus, bidirectional statuses, dock, follow, Woods')
}finally{
 if(ws?.readyState===1)ws.send(JSON.stringify({id:9999,method:'Browser.close'}))
 ws?.close()
 if(child.exitCode===null)await Promise.race([once(child,'exit'),delay(1200)])
 if(child.exitCode===null)child.kill()
 serve.closeAllConnections();serve.close()
}
