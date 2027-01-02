import {desktopFeed,screenshotInterval,readLocationEnabled,saveLocationEnabled,locationStatus,locationLabels,sameCoordinates} from '../ui/desktop-feed.ts'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {appendFile,mkdir,mkdtemp,writeFile} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {pairRaid,adjust,secondsLeft,parseTime,formatTime,synchronize,timerValues} from '../ui/raid-clock.ts'
import {clockRow,raidReader} from '../scripts/raid-log.ts'

const epoch=new Date(2026,11,23,23,59,59,500).getTime()
const local=t=>new Date(t-new Date(t).getTimezoneOffset()*60000).toISOString().slice(0,23).replace('T',' ')
const timer=(end='12/24/2026 00:15:00',past='00:20:00',session='')=>
 'utcNow:12/23/2026 23:59:59 start:12/23/2026 23:39:59 escape:'+end+' PastTime:'+past+' stop:01/01/0001 00:00:00 (startTime:, sessionTime:'+session+')'
const row=(ms,kind,value='')=>[local(epoch+ms),kind,value]
const entry=[row(-150000,'mode','Pve'),row(-130000,'scene','customs_preset.bundle'),row(0,'start')]
const minutes={customs:35,reserve:40}
const pair=(extra=[],delay=3000)=>pairRaid([...entry,...extra],minutes,epoch+delay)
test('late entry across midnight, empty sessionTime, and elapsed time since output',()=>{
 const s=pair([row(-300,'timer',timer())])
 assert.equal(s.source,'escape')
 assert.equal(s.remaining,901000-3300)
 assert.equal(pair([row(500,'timer',timer(undefined,'00:00:00','01:00:00'))]).remaining,901000-2500)
})
test('empty escape only counts with valid sessionTime and PastTime',()=>{
 assert.equal(timerValues(timer('','00:00:00')),undefined)
 assert.equal(timerValues(timer('','00:12:40.5000000','00:35:00')).duration,1339500)
 assert.equal(pair([row(0,'timer',timer('','00:12:40','00:35:00'))]).source,'session')
 assert.equal(pair([row(0,'timer',timer(''))]).source,'atlas')
 assert.equal(timerValues(timer('12/23/2026 23:59:58')),undefined)
 assert.equal(timerValues(timer('02/31/2026 02:00:00')),undefined)
})
test('nearest valid timer in ±90 s, never pair outside or across previous start',()=>{
 for(const dt of [-90000,90000]){
  assert.equal(pair([row(dt,'timer',timer())],91000).source,'escape')
  assert.equal(pair([row(dt+Math.sign(dt),'timer',timer())],91000).source,'atlas')
 }
 assert.equal(pair([row(-200,'timer',timer()),row(100,'timer',timer('')),row(-5000,'timer',timer('12/24/2026 00:10:00'))]).remaining,897800)
 const reconnect=[row(-250,'timer',timer()),row(15000,'start')]
 assert.equal(pair(reconnect,16000).source,'atlas')
 assert.equal(pair([...reconnect,row(15100,'timer',timer('12/24/2026 00:05:00'))],16000).remaining,300100)
})
test('scene, PvE, channel and exit boundaries guard against unrelated timers',()=>{
 assert.equal(pairRaid([row(0,'timer',timer())],minutes,epoch),null)
 assert.equal(pairRaid([row(-160000,'mode','PvpSeason'),...entry.slice(1)],minutes,epoch),null)
 assert.equal(pair([row(100,'end')]),null)
 assert.equal(pair([row(100,'list'),row(110,'profile')]),null)
 assert.equal(pair([row(100,'scene','woods_preset.bundle')]),null)
 assert.equal(pair([row(-1000,'timer',timer()),row(100,'scene','rezerv_base_preset.bundle'),row(500,'start')]).remaining,40*60000-2500)
 assert.equal(pair().remaining,35*60000-3000)
 assert.equal(clockRow(local(epoch)+'|v|Info|output|application|GameStarted:4','output'),undefined)
 assert.equal(clockRow(local(epoch)+'|v|Info|application|GameStarted:4','output'),undefined)
})
test('monotonic deadline, pauses, late timer and per-raid adjustment isolation',()=>{
 const estimate=pair(),s=pair([row(0,'timer',timer())])
 const clock=synchronize(null,estimate,100)
 const tuned=adjust(clock,4100,-10000)
 assert.equal(secondsLeft(tuned,4100),2083)
 assert.equal(synchronize(tuned,estimate,4400),tuned)
 const corrected=synchronize(tuned,s,5000)
 assert.equal(secondsLeft(corrected,5000),888)
 assert.equal(secondsLeft({...corrected,paused:13000},100000),13)
 assert.equal(secondsLeft(corrected,1e7),0)
 assert.equal(synchronize(corrected,null,8000),null)
 assert.equal(synchronize(null,{...s,remaining:0},8000),null)
 assert.equal(corrected.raidMapId,'customs')
 assert.equal(corrected.duration,2100000)
 assert.equal(secondsLeft(synchronize(corrected,{...s,id:'next'},9000),9000),898)
})
test('MM:SS only accepts sane minute and second pairs',()=>{
 assert.equal(parseTime('34:18'),2058000)
 assert.equal(formatTime(69),'01:09')
 for(const value of ['-1:00','99:60','0:0','abc','001:01'])assert.equal(parseTime(value),null)
})
test('incremental reader handles partial writes, out-of-order channels, rotation and exit',async()=>{
 await mkdir('.local',{recursive:true})
 const dir=await mkdtemp(resolve('.local/raid-fixture-'))
 const poll=raidReader(minutes,async()=>dir)
 const stamp=local(Date.now()-5000)
 const log=(channel,msg)=>stamp+'|v|Info|'+channel+'|'+msg+'\r\n'
 const app=join(dir,'demo application_000.log'),out=join(dir,'demo output_000.log')
 await writeFile(app,['Session mode: Pve','scene preset path:maps/customs_preset.bundle','GameStarted:4'].map(s=>log('application',s)).join(''))
 const msg=log('output','GameTimer '+timer())
 await writeFile(out,msg.slice(0,-5))
 assert.equal((await poll()).source,'atlas')
 await appendFile(out,msg.slice(-5))
 assert.equal((await poll()).source,'escape')
 await writeFile(join(dir,'demo backend_001.log'),log('backend','<--- Response HTTPS /client/match/local/end').replace(stamp,local(Date.now()-1000)))
 assert.equal(await poll(),null)
})

test('variant scene aliases preserve separate raid durations and keys',()=>{
 for(const [raw,key,min] of [['factory4_day','factory',20],['factory4_night','night-factory',25],['Sandbox','ground-zero',30],['Sandbox_high','ground-zero-21',30]]){
  const scene=clockRow(local(epoch-2000)+'|1|Info|application|scene preset path:maps/'+raw,'application')
  const raid=pairRaid([entry[0],scene,entry[2]],{[key]:min},epoch)
  assert.equal(raid.raidMapId,key)
  assert.equal(raid.duration,min*60000)
 }
})

test('Sandbox and Sandbox_high resolve to separate maps without relying on the viewed map',()=>{
 for(const [scene,id] of [['sandbox','ground-zero'],['sandbox_high','ground-zero-21']]){
  const sample=pairRaid([entry[0],row(-5000,'scene',scene+'_preset.bundle'),entry[2]],{[id]:30},epoch+1000)
  assert.equal(sample.raidMapId,id)
  assert.equal(sample.remaining,1799000)
  assert.equal(synchronize(null,sample,200).raidMapId,id)
 }
})

test('desktop auto-starts with an available directory and remembers off and on across restarts',()=>{
 assert.equal(screenshotInterval,500)
 const saved=new Map()
 const restart=()=>({getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,v)})
 assert.equal(readLocationEnabled(restart()),true)
 assert.equal(locationStatus(readLocationEnabled(restart()),true,null,'customs'),'waiting')
 assert.equal(locationStatus(readLocationEnabled(restart()),false,null,'customs'),'unavailable')
 assert.equal(saved.size,0)
 for(const enabled of [false,true]){
  assert.equal(saveLocationEnabled(restart(),enabled),true)
  assert.equal(readLocationEnabled(restart()),enabled)
  assert.equal(locationStatus(readLocationEnabled(restart()),true,null,'customs'),enabled?'waiting':'off')
  assert.equal(saved.size,1)
 }
 assert.equal(readLocationEnabled({getItem:()=>'bad'}),false)
 assert.equal(readLocationEnabled({getItem(){throw Error('blocked')}}),false)
 assert.equal(saveLocationEnabled({setItem(){throw Error('blocked')}},true),false)
})
test('position status follows the current raid, map and consent without leaking stale fixes',()=>{
 const clock={id:'now',raidMapId:'factory'},sample={raid:'now',point:{x:1,z:3}}
 assert.equal(locationStatus(false,true,clock,'factory',sample),'off')
 assert.equal(locationStatus(false,true,clock,'woods',sample),'off')
 assert.equal(locationStatus(true,true,null,'factory',sample),'waiting')
 assert.equal(locationStatus(true,true,clock,'factory'),'waiting')
 assert.equal(locationStatus(true,true,clock,'factory',{...sample,raid:'old'}),'waiting')
 assert.equal(locationStatus(true,true,clock,'woods',sample),'mismatch')
 assert.equal(locationStatus(true,true,clock,'factory',{...sample,point:null}),'mismatch')
 assert.equal(locationStatus(true,true,clock,'night-factory',sample),'located')
 assert.equal(locationStatus(true,true,clock,'factory',sample),'located')
 assert.deepEqual(Object.values(locationLabels).map(x=>x[0]),['已关闭','目录不可用','等待本局截图','已定位','地图不匹配'])
 assert.equal(new Set(Object.values(locationLabels).map(x=>x[1])).size,5)
})
test('only the two Ground Zero variants share coordinates across maps',()=>{
 for(const a of ['ground-zero','ground-zero-21']){
  for(const b of ['ground-zero','ground-zero-21'])assert.equal(sameCoordinates(a,b),true)
  assert.equal(sameCoordinates(a,'customs'),false)
  assert.equal(sameCoordinates('woods',a),false)
 }
 assert.equal(sameCoordinates(undefined,'ground-zero'),false)
 assert.equal(sameCoordinates('customs','customs'),true)
})
test('clock pulls on boot, renews a dead channel, rejects stale pushes and late snapshots',async()=>{
 const channels=[],snapshots=[],received=[]
 let time=0
 const core={Channel:class {},invoke:(cmd,args)=>{
  if(cmd==='raid_clock')return new Promise(resolve=>snapshots.push(resolve))
  assert.equal(cmd,'subscribe_clock');channels.push(args.channel)
  return Promise.resolve()
 }}
 const feed=desktopFeed(core,r=>received.push(r),()=>assert.fail(),()=>time)
 assert.equal(snapshots.length,1)
 assert.equal(channels.length,1)
 snapshots[0](entry);await Promise.resolve()
 assert.deepEqual(received,[entry])
 time=3200;channels[0].onmessage(entry)
 time=7500;feed.check()
 assert.equal(channels.length,1)
 time=10000;feed.check()
 assert.equal(channels.length,2)
 assert.equal(snapshots.length,2)
 const ended=[...entry,row(20,'end')]
 channels[1].onmessage(ended)
 channels[0].onmessage(entry)
 snapshots[1](entry);await Promise.resolve()
 assert.deepEqual(received,[entry,entry,ended])
 feed.stop();channels[1].onmessage(entry);time+=20000;feed.check()
 assert.equal(channels.length,2);assert.equal(received.length,3)
})
test('failed clock subscription retries while polling remains available',async()=>{
 let pulls=0,retries=0,time=0
 const core={Channel:class {},invoke:async cmd=>{
  if(cmd==='raid_clock'){pulls++;return entry}
  retries++;throw Error('no stream')
 }}
 const feed=desktopFeed(core,()=>{},()=>assert.fail(),()=>time)
 await Promise.resolve()
 time=1600;feed.check()
 assert.deepEqual([pulls,retries],[2,2])
 feed.stop()
})

test('PvP 计时与 PvE 读取独立',()=>{
 assert.equal(pairRaid(entry,minutes,epoch,'PvP'),null)
 for(const mode of ['Pvp','PvpSeason']){
  const rows=[row(-160000,'mode',mode),...entry.slice(1)]
  assert.equal(pairRaid(rows,minutes,epoch,'PvP').raidMapId,'customs')
  assert.equal(!!pairRaid(rows,minutes,epoch,'regular'),mode==='Pvp')
  assert.equal(!!pairRaid(rows,minutes,epoch,'pvp-season'),mode==='PvpSeason')
  assert.equal(pairRaid(rows,minutes,epoch,'PvE'),null)
 }
})

test('all published bundle names resolve to the selected map and duration',async()=>{
 const {readFile}=await import('node:fs/promises')
 const manifest=JSON.parse(await readFile('maps/manifest.json','utf8'))
 const maps=Object.values(JSON.parse(await readFile('sources/atlas-pve.json','utf8')).data.maps)
 const durations=Object.fromEntries(maps.map(m=>[m.normalizedName,m.raidDuration]))
 for(const {key,scene} of manifest.maps){
  const events=[entry[0],row(-1000,'scene',scene),entry[2]]
  if(key==='end-of-the-line'&&!durations[key]){
   assert.equal(pairRaid(events,durations,epoch),null)
   const measured=pairRaid([...events,row(0,'timer',timer())],durations,epoch)
   assert.equal(measured.raidMapId,key)
   assert.equal(measured.duration,901000)
   continue
  }
  const clock=pairRaid(events,durations,epoch)
  assert.equal(clock.raidMapId,key)
  assert.equal(clock.duration,durations[key]*60000)
  assert.equal(clock.id,scene.replace(/(?:_preset)?\.bundle$/,'')+'@'+epoch)
 }
 assert.equal(sameCoordinates('night-factory','factory'),true)
 assert.equal(sameCoordinates('the-lab','the-labyrinth'),false)
})

import {begin,snapshot,observePoint,recordPlan,persist,readRaids} from '../ui/raid-record.ts'
import {deckTitle,applyMapCopy} from '../ui/map-copy.ts'
import {readFileSync} from 'node:fs'
test('archive snapshots isolate current pins, tasks, route and bounded position samples',()=>{
 const r=begin('bigmap@10000','customs','pve',15000)
 const pins=[{id:1,world:{x:12,y:6,z:2},note:'here',mapId:'customs',created:new Date(12000).toISOString()}]
 for(let x=0;x<500;x++)observePoint(r,{x,y:5,z:8},15000+x)
 observePoint(r,{x:499,y:5,z:8},16000)
 recordPlan(r,[{uid:'a',task:'t'},{uid:'b',task:'t'}],{direct:{legs:[{edges:[{kind:'road',line:[[0,0,1],[4,3,1]]}]}]}})
 const a=snapshot(r,18000,[...pins,{...pins[0],mapId:'woods'},{...pins[0],created:new Date(0).toISOString()}])
 assert.equal(a.duration,8000);assert.equal(a.pins.length,1);assert.equal(a.route.segments[0].end,5)
 assert.deepEqual(a.tasks,['t']);assert.deepEqual(a.goals,['a','b'])
 assert.ok(a.points.length<=320);assert.equal(a.points.at(-1)[0],499)
 a.pins[0].world.x=99;a.tasks.length=0
 assert.equal(pins[0].world.x,12);assert.deepEqual(r.tasks,['t'])
})
test('each mode retains the 100 newest raids, manual save upserts and deletion stays local',()=>{
 const m=new Map(),store={getItem:k=>m.get(k),setItem:(k,v)=>m.set(k,v)}
 for(const mode of ['pve','regular','pvp-season']){
  for(let i=1;i<=102;i++)persist(store,mode,String(i),begin(String(i),'woods',mode,1000))
  persist(store,mode,'102',begin('102','woods',mode,2000))
  assert.equal(readRaids(store,mode).length,100)
  assert.equal(readRaids(store,mode)[0].end,2000)
 }
 persist(store,'regular','102')
 assert.equal(readRaids(store,'regular').length,99)
 assert.equal(readRaids(store,'pve').length,100)
 assert.equal(readRaids(store,'pvp-season').length,100)
})
test('landmarks keep source coordinates, deck labels and original exit ids',()=>{
 const bundle=k=>JSON.parse(readFileSync('maps/'+k+'.json','utf8'))
 const maze=bundle('the-labyrinth'),port=bundle('terminal')
 applyMapCopy(maze);applyMapCopy(port)
 assert.equal(port.data.labels.length,4);assert.equal(port.pois.some(p=>p.type==='extract'),false)
 assert.equal(maze.data.labels.length,7)
 assert.deepEqual(maze.pois.filter(p=>p.type==='extract').map(p=>p.name),['向上通路','阿里阿德涅之线'])
 assert.equal(deckTitle('icebreaker',-2,true),'Lower Engine Room')
 assert.equal(deckTitle('icebreaker',7,false),'C-1 舱')
 assert.equal(deckTitle('terminal',4,true),'Warehouse Roof')
 assert.equal(deckTitle('terminal',0,false),undefined)
})

test('trader names stay in the original language across task snapshots',()=>{
 const names=new Set(JSON.parse(readFileSync('maps/tasks.json','utf8')).map(t=>t.trader))
 assert.deepEqual(names,new Set(['Therapist','Prapor','Skier','Mechanic','Peacekeeper','Jaeger','Ref','Fence','Ragman','Lightkeeper','BTR Driver']))
})

import {timeline,chains} from '../ui/raid-record.ts'
test('hosting, measured preparation and explicit transfers stay within their save',()=>{
 const events=[row(-96000,'mode','Pve'),row(-93000,'matching'),row(-90000,'scene','customs_preset.bundle'),
  row(-83000,'matched'),row(-81000,'online'),row(0,'start','88.17'),row(100000,'end'),
  row(120000,'transit'),row(121000,'scene','factory4_day'),row(122000,'online'),row(130000,'start'),row(150000,'end'),
  row(170000,'matched'),row(180000,'scene','woods'),row(181000,'local'),row(200000,'start','81')]
 const records=[...timeline(events,'pve',epoch+220000).values()]
 const [first,next,last]=records
 assert.equal(first.prepare,88170);assert.equal(first.wait,10000);assert.equal(first.host,'online')
 assert.equal(first.duration,100000);assert.equal(first.complete,true);assert.equal(next.previous,first.id)
 assert.equal(last.wait,undefined);assert.equal(last.complete,false);assert.equal(last.host,'local')
 assert.deepEqual(chains(records).map(g=>g.map(r=>r.map)),[['customs','factory'],['woods']])
 assert.equal(timeline(events,'regular',epoch+220000).size,0)
 assert.equal(timeline(events,'pvp-season',epoch+220000).size,0)
 assert.equal(pairRaid(events.slice(0,7),{customs:30},epoch+110000,'pve'),null)
})
test('log adapter emits numbers and enums only',()=>{
 const parse=(msg,ch='application')=>clockRow(local(epoch)+'|v|Info|'+ch+'|'+msg,ch)?.slice(1)
 assert.deepEqual(parse('TRACE-NetworkGameCreate private RaidMode: Online'),['online',''])
 assert.deepEqual(parse('GameStarted:68.65(11) real:88.17(12.04) diff:19.51'),['start','88.17'])
 assert.deepEqual(parse('Matching with group id private'),['matching',''])
 assert.deepEqual(parse('WebSocketSharp userMatchOver private','backend'),['end',''])
})

test('raid report limits transit to linked sessions and opens pin and task targets from each row',()=>{
 const view=readFileSync('ui/Raids.tsx','utf8')
 assert.match(view,/group\.length>1&&<section className="raidTransit"/)
 assert.doesNotMatch(view,/无转移记录|托管与转移|segment\(t\('战果',/)
 assert.match(view,/enter\(r,p\.world\)/)
 assert.match(view,/showTask\(id\)/)
 const shell=readFileSync('ui/main.tsx','utf8')
 assert.match(shell,/<Raids .*showTask=\{id=>\{journal\(\{id\}\);setPage\('tasks'\)\}\}/)
 assert.doesNotMatch(view,/raidTaskDetail|WikiGuide/)
 assert.match(view,/onConfirm=\{\(\)=>book.remove\(r\)\}/)
 const css=readFileSync('ui/raids.css','utf8')
 assert.match(css,/\.raidLists button\[data-slot\]\{[^}]*padding:6px 8px/)
 assert.doesNotMatch(css,/\.raidReport\{[^}]*max-width:/)
})

test('profile log totals remain separate and destructive shortcuts require confirmation',()=>{
 const profile=readFileSync('ui/ProfilePage.tsx','utf8')
 assert.match(profile,/已完成',log.done.length/)
 assert.match(profile,/推导完成',inferred/)
 assert.match(profile,/<details><summary>.*日志目录/)
 assert.equal(profile.match(/<AlertDialog /g)?.length,2)
 assert.doesNotMatch(profile,/恢复自动|Restore auto/)
 for(const path of ['ui/raids.css','ui/console.css','ui/Raids.tsx','ui/ProfilePage.tsx']){
  assert.doesNotMatch(readFileSync(path,'utf8'),/#[\da-f]{3,8}\b|·/i)
 }
})
