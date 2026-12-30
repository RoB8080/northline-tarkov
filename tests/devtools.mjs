import test from 'node:test'
import assert from 'node:assert/strict'
import {active,attach,defaults,preferences,Monitor} from '../ui/perf/monitor.ts'
import {traceIssue,traceHint,actionsAt,encode,fileName,frame,FrameRing,splitStages,stats} from '../ui/perf/trace.ts'

test('perf: opt in strictly, disabled import leaves no recorder, observer or clock',()=>{
 assert.equal(active,undefined)
 for(const raw of [null,'{}','not json','null','{"enabled":"true"}'])assert.deepEqual(preferences(raw),defaults)
 assert.equal(preferences('{"enabled":true,"limit":999}').limit,60)
 assert.deepEqual(preferences('{"enabled":true,"hud":false,"pill":true,"limit":15}'),{enabled:true,hud:false,pill:true,limit:15})
})
test('perf: bounded storage reuses slots and copies mutable camera and stage data',()=>{
 assert.throws(()=>new FrameRing(0))
 const r=new FrameRing(3),f=frame()
 const first=r.slots[0]
 for(let i=0;i<7;i++){f.ts=i;f.camera.x=i;f.phase[1]=2*i;r.push(f)}
 assert.equal(r.at(2),first)
 assert.deepEqual(r.values().map(x=>[x.ts,x.camera.x,x.phase[1]]),[[4,4,8],[5,5,10],[6,6,12]])
 assert.throws(()=>r.at(3))
})
test('perf: nearest ranks, exact thresholds, large timestamps and ten slowest',()=>{
 const s=stats(Array.from({length:100},(_,i)=>({...frame(),frameMs:i+1})))
 assert.deepEqual([s.p50,s.p95,s.p99,s.max,s.avgMs],[50,95,99,100,50.5])
 assert.deepEqual(s.slow,[99,98,97,96,95,94,93,92,91,90])
 const d=stats([16.70000001,33.3,50,51].map(frameMs=>({...frame(),frameMs})))
 assert.deepEqual([d.over16,d.over33,d.over50],[3,2,1])
 assert.equal(stats([]).p99,0)
})
test('perf: cross-frame React and delayed render intervals are attributed without double counting',()=>{
 const rows=[0,10,20,30].map(ts=>({...frame(),ts,frameMs:10}))
 rows[0].phase[4]=24;rows[0].offset[4]=5
 rows[0].phase[2]=7;rows[0].offset[2]=15
 splitStages(rows)
 assert.deepEqual(rows.map(r=>r.phase[4]),[5,10,9,0])
 assert.deepEqual(rows.map(r=>r.phase[2]),[0,5,2,0])
 assert.deepEqual(rows.map(r=>r.phase[0]),[0,0,0,0])
})
test('perf: local-only lifecycle, auto-stop, manual stop, long tasks and display frames',()=>{
 const real={window:globalThis.window,requestAnimationFrame:globalThis.requestAnimationFrame,
  cancelAnimationFrame:globalThis.cancelAnimationFrame,PerformanceObserver:globalThis.PerformanceObserver}
 let task,stop,observer=0,raf=0
 try{
  globalThis.window={setTimeout:(cb,ms)=>{assert.equal(ms,15000);stop=cb}}
  globalThis.requestAnimationFrame=()=>++raf
  globalThis.cancelAnimationFrame=()=>--raf
  globalThis.PerformanceObserver=class{
   static supportedEntryTypes=['longtask']
   constructor(cb){task=cb}
   observe(){observer++}
   disconnect(){observer--}
   takeRecords(){return []}
  }
  const m=new Monitor(),release=attach(m)
  assert.equal(active,m);assert.equal(observer,1)
  m.context('customs','map')
  Object.assign(globalThis,{innerWidth:1280,innerHeight:800,devicePixelRatio:1})
  m.begin(15)
  const now=Math.ceil(m.running.start) // Integral test timestamps keep the synthetic 1 ms phase exact.
  m.advance(now);m.advance(now);m.mark(0,now,now+1)
  m.advance(now+20);m.advance(now+65)
  task({getEntries:()=>[{startTime:now+1,duration:55}]})
  assert.equal(m.sample(now+65).long,1)
  assert.equal(m.sample(now+65).slow,1)
  let data
  m.onStop=t=>{data=t}
  stop()
  assert.equal(data.reason,'timeout')
  assert.equal(data.frames.length,2)
  assert.equal(data.frames[0].phase[0],1)
  assert.equal(m.stop(),undefined)
  m.begin(15);assert.equal(m.stop().reason,'manual')
  release()
  assert.equal(observer,0);assert.equal(raf,0);assert.equal(active,undefined)
 }finally{
  for(const k of ['innerWidth','innerHeight','devicePixelRatio'])delete globalThis[k]
  Object.assign(globalThis,real)
 }
})
test('perf: scene sub-stages are CPU spans separate from browser long tasks',()=>{
 const events=['apertureBuild','focusMask','shadowUpdate','longtask'].map((name,i)=>({name,ts:i,duration:.5,detail:'sample'}))
 const {traceEvents}=JSON.parse(encode({frames:[],events,summary:stats([])}))
 assert.deepEqual(traceEvents.filter(e=>e.ph==='X').map(e=>[e.name,e.tid,e.dur]),
  events.map(e=>[e.name,e.name==='longtask'?4:5,500]))
})
test('perf: Chrome trace timestamps, instant scope, counters, absent heap and slow details',()=>{
 const f={...frame(),ts:1.25,frameMs:20.5,map:'customs',drawCalls:77}
 f.phase[2]=4.5;f.offset[2]=1
 const events=[{name:'zoom',ts:2,detail:'88'},{name:'longtask',ts:1,duration:75,detail:''}]
 const capture={summary:stats([f]),frames:[f],events,stamp:1798616651825,map:'end_of_line'}
 const {traceEvents:list,northlineMeta:meta}=JSON.parse(encode(capture))
 assert.equal(fileName(capture),'northline-trace-end_of_line-1798616651825.trace.json')
 assert(!fileName({...capture,map:'../x:y'}).includes('/'))
 assert.equal(meta.summary.top10[0].events.length,2)
 assert.equal(list.find(e=>e.name==='webgl.render').ts,2250)
 assert.equal(list.find(e=>e.name==='webgl.render').dur,4500)
 assert.equal(list.find(e=>e.ph==='C').args.drawCalls,77)
 assert.equal(list.find(e=>e.ph==='i').s,'t')
 assert(!list.some(e=>e.name==='JS heap'))
 assert(list.every(e=>Number.isInteger(e.ts)))
 assert.equal(actionsAt({...f,ts:2},events).length,2)
 assert.equal(actionsAt({...f,ts:76},events).length,0)
})

test('perf: camera, section, layer and map changes export only safe scalar context',()=>{
 const m=new Monitor()
 const gl={getExtension:()=>null,getParameter:()=> 'Local renderer'}
 const renderer={info:{render:{triangles:70,calls:3},memory:{geometries:24,textures:9}},
  getContext:()=>gl,getPixelRatio:()=>1.5,domElement:{width:1600,height:900}}
 const pose={x:0,z:0,range:64,yaw:1,pitch:50,privateLabel:'not for export'}
 m.context('customs','map')
 m.draw(renderer,pose,'D',1,2,['pmc'])
 m.running={frames:new FrameRing(8),events:[],start:0,stamp:1,map:'customs',startCamera:{...m.pending.camera},
  viewport:[1280,800],dpr:1,droppedEvents:0}
 m.advance(1)
 m.draw(renderer,{...pose,range:40},'D',2,2,['pmc','exit-zones'])
 m.advance(24);m.context('woods','tasks');m.advance(45)
 const capture=m.stop()
 assert.equal(capture.frames[0].triangles,70)
 assert.equal(capture.frames[1].triangles,0)
 assert.deepEqual(capture.events.map(e=>e.name),['section','layer','zoom','map','tab'])
 assert(!encode(capture).includes('privateLabel'))
 assert.equal(capture.gpu,'Local renderer')
})

test('perf: trace event cap reports losses, ignores pre-recording long tasks',()=>{
 const m=new Monitor()
 m.running={events:[],start:90,droppedEvents:0}
 m.tasks([{startTime:50,duration:52}])
 assert.equal(m.running.events.length,0)
 for(let i=0;i<4200;i++)m.event('hover','x'.repeat(200),100)
 assert.equal(m.running.events.length,4096)
 assert.equal(m.running.events[0].detail.length,128)
 assert.equal(m.running.droppedEvents,104)
})

test('perf: trace failures explain each desktop code without revealing paths or raw IPC messages',()=>{
 for(const code of ['directory','local','reparse','size','json','invalid','exists','create','write','runtime','folder']){
  assert.equal(traceIssue(code),code)
  assert.equal(traceIssue(new Error(code)),code)
  assert.match(traceHint(code,false),/\p{Script=Han}/u)
  assert.match(traceHint(code,true),/[a-zA-Z]/)
 }
 assert.match(traceHint('size',true),/32 MiB/)
 for(const err of ['constructor','__proto__','sensitive local path',null,{}])assert.equal(traceIssue(err),'unknown')
})
