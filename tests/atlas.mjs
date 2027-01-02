import {gunzipSync} from 'node:zlib'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import test from 'node:test'
import {compile,progress,tasksFrom,inheritGroundFactions} from '../scripts/sync.ts'
import {raidGoals,selected,router,refresh} from '../ui/atlas.ts'
import {model,beacon,deck} from '../ui/model.ts'
import {network} from '../ui/grid.ts'
import {lines} from '../ui/ribbon.ts'
const read=p=>JSON.parse(readFileSync(p))
const pack=k=>read('maps/'+k+'.json')
// Public task IDs exercise six Customs stops across the bridge and seven Woods stops.
const sample={enabled:true,game_mode:'pve',generated_at:'',direct_completed_task_ids:['completed'],active_task_ids:[
 '597a0f5686f774273b74f676','6834254f2f0e2a7eb90b62ef','5967725e86f774601a446662','597a0b2986f77426d66c0633',
 '68400953506db3b4db0700e7','63966fe7ea74a47c2d3fc0e6'
]}
const state={tasks:{},skip:[]},log=progress(sample)
const data=pack('customs'),goals=selected(data.marks,log,state)
test('map:sync compiles both cached public SVGs, preserves local overrides and produces loadable mesh / raster',()=>{
 const raw=read('.local/downloads.json'),worlds=Object.values(read(raw.pve).data.maps)
 const cat=read('sources/static-pve-catalog.json')
 const {tasks,byMap}=tasksFrom(cat,Object.values(read('sources/static-pve-maps.json').data.maps))
 assert.deepEqual(JSON.parse(JSON.stringify(tasks)),read('maps/tasks.json'))
 assert.equal(tasks.length,cat.tasks.length)
 const originals=read('overrides/customs.shortcuts.json')
 const manifest=read('maps/manifest.json')
 for(const key of ['customs','woods']){
  const w=worlds.find(w=>w.normalizedName===key)
  const override=key==='customs'?structuredClone(originals):{}
  const {mesh,bundle,entry}=compile(key,read('.local/'+key+'.geo.json'),w,cat,byMap[w.id],override)
  if(key==='customs'){
   for(const [text,zh] of [['Fortress','新烂尾'],['Construction','老烂尾']]){
    assert.equal(bundle.data.labels.find(l=>l.text===text).zh,zh)
    assert.ok(bundle.data.features.some(f=>f.group==='Buildings/'+zh))
   }
  }
  assert.deepEqual(manifest.maps.find(m=>m.key===key),entry)
  assert.ok(mesh.length>0&&mesh.length===entry.vertexCount*32)
  assert.ok(mesh.equals(gunzipSync(readFileSync('maps/'+key+'.bin'))))
  const geo=model(bundle.data)
  const {raster,...cfg}=bundle.cfg
  const baked=network(bundle.data,geo,bundle.cfg)
  assert.deepEqual(baked.outside.cost,network(bundle.data,geo,cfg).outside.cost)
  if(key==='customs'){assert.deepEqual(originals,override);assert.deepEqual(bundle.cfg.links,originals.links)}
 }
})
test('confirmed events override manual state but inference and proximity are never completion evidence',()=>{
 assert.deepEqual(log.done,['completed'])
 assert.throws(()=>progress({...sample,enabled:false}),/Invalid PvE/)
 const p=goals[0],active={...log,done:[p.task],active:[p.task]}
 assert.equal(selected(goals,active,{tasks:{[p.task]:'active'},skip:[]}).filter(g=>g.task===p.task).length,0)
 assert.equal(selected(goals,log,{tasks:{},skip:[p.uid]}).length,goals.length-1)
 const multi=goals.find(g=>new Set(g.objectives).size>1)
 assert.ok(selected(goals,{...log,objectives:[...new Set(multi.objectives)].slice(1)},state).includes(multi))
 assert.ok(!selected(goals,{...log,objectives:multi.objectives},state).includes(multi))
 assert.ok(!selected(goals,log,{tasks:{[p.task]:'done'},skip:[]}).includes(p))
})
test('on target, passing it, returning and deviating all retain every selected position',()=>{
 const solve=router(data)
 const initial=solve(data.spawn,goals)
 assert.equal(initial.blocked.length,0)
 assert.equal(initial.direct.legs.length,6)
 assert.ok(lines(initial).segments.some(s=>s.kind==='bridge'))
 const first=initial.stops[initial.direct.legs[0].to]
 const arrival=solve(first,goals)
 assert.equal(arrival.direct.legs[0].meters,0)
 const branch=solve({...data.spawn,x:data.spawn.x+16,z:data.spawn.z+18},goals)
 const again=solve(data.spawn,goals)
 for(const plan of [arrival,branch,again]){
  assert.equal(plan.direct.legs.length,goals.length)
  assert.deepEqual(new Set(plan.direct.legs.map(l=>plan.stops[l.to].uid)),new Set(goals.map(g=>g.uid)))
 }
 assert.notEqual(branch.direct.meters,initial.direct.meters)
 assert.equal(again.direct.meters,initial.direct.meters)
 assert.equal(first.floor,2)
 assert.ok(branch.stops[0].snap<4)
 console.log('Customs ms cold / offset / return',...[initial,branch,again].map(p=>p.time.toFixed(2)))
})
test('bridge midpoint stays on deck, a disconnected target remains explicitly blocked',()=>{
 const solve=router(data)
 const edge=solve(data.spawn,goals).direct.legs[0].edges.find(e=>e.kind==='bridge')
 const [x,z]=edge.line[Math.floor(edge.line.length/2)]
 const mid=solve({x,z,y:1,floor:1},goals)
 assert.equal(mid.stops[0].k,-1)
 assert.equal(mid.direct.legs[0].edges[0].kind,'bridge')
 const bad={...goals[0],floor:99}
 assert.deepEqual(solve(data.spawn,[bad]).blocked,[bad])
})
test('Woods uses its own bounds and seven active locations without Customs links',()=>{
 const woods=pack('woods'),goals=selected(woods.marks,log,state)
 assert.equal(goals.length,7);assert.equal(woods.cfg.bridge,undefined)
 const solve=router(woods),a=solve(woods.spawn,goals),b=solve({...woods.spawn,x:woods.spawn.x+10},goals)
 assert.equal(a.direct.legs.length,7);assert.equal(b.direct.legs.length,7)
 assert.notEqual(a.direct.meters,b.direct.meters)
 assert.ok(!lines(b).segments.some(e=>e.kind==='bridge'))
 console.log('Woods ms cold / offset',a.time.toFixed(2),b.time.toFixed(2))
})

test('partial passive refresh cannot retire active tasks or revive verified completions',()=>{
 const partial={...log,active:[],done:[],objectives:[]}
 assert.deepEqual(refresh(log,partial),log)
 const id=goals[0].task
 const next=refresh(log,{...partial,done:[id]})
 assert.ok(!next.active.includes(id)&&next.done.includes(id))
 assert.ok(!refresh(next,log).active.includes(id))
})
import {appendTrail,observation,visibleTrail} from '../ui/trail.ts'
import {layout,matches,clean,zoomAt,W,H} from '../ui/questGraph.ts'

test('footprints use only raw samples independently of the route, hidden and clearable',()=>{
 const geo=model(data.data)
 const a=observation(geo,data.spawn),b=observation(geo,{...data.spawn,x:data.spawn.x+.16})
 let track=appendTrail([],a)
 assert.equal(appendTrail(track,a),track)
 track=appendTrail(track,b)
 assert.equal(track.length,2)
 assert.equal(visibleTrail(track,false).length,0)
 assert.equal(visibleTrail(track,true)[1].x,b.x)
 assert.equal(visibleTrail([],true).length,0)
})
test('full DAG contains all tasks and requirements, no duplicate slots or backward edges',()=>{
 const tasks=read('maps/tasks.json'),g=layout(tasks)
 assert.equal(g.cells.size,tasks.length)
 const all=tasks.flatMap(t=>t.parents.map(r=>[r,t]))
 assert.equal(all.length,g.index.tasks.flatMap(g.index.parents).length)
 const drawn=all.filter(([r,t])=>!(r.status.includes('active')&&g.index.choices.get(r.id)?.includes(t)))
 assert.deepEqual(g.edges.map(e=>[e.a.task.id,e.b.task.id,e.status]),drawn.map(([r,t])=>[r.id,t.id,r.status]))
 assert.equal(new Set([...g.cells.values()].map(p=>[p.x,p.y].join())).size,tasks.length)
 for(const {a,b} of g.edges){
  assert.ok(a.x+W<b.x)
  assert.ok(g.children.get(a.task.id).includes(b.task))
  assert.ok(g.parents(b.task).includes(a.task))
 }
 const t=tasks[0]
 assert.throws(()=>layout([{...t,parents:[{id:t.id,status:['complete']}]}]),/循环/)
})
test('tree filters and zoom preserve pointer focus; detail keeps objective FIR, quantity and map keys',()=>{
 const ts=read('maps/tasks.json'),p=ts.find(t=>t.name==='水瓶座行动')
 assert.ok(matches(p,{...clean,term:'水瓶座',maps:['customs'],traders:[p.trader],stages:['locked','available']},()=> 'pending'))
 assert.ok(!matches(p,{...clean,stages:['active']},()=> 'done'))
 assert.equal(p.trader,'Therapist')
 assert.equal(ts.find(t=>t.name==='蛋卷冰淇淋').trader,'Prapor')
 assert.ok(p.keys.some(l=>l.items.includes('宿舍206房间钥匙')))
 assert.ok(p.goals.some(g=>g.fir&&g.count===3&&g.items.length===5))
 const v={x:60,y:70,scale:1.2},w=zoomAt(v,.5,400,320)
 assert.ok(Math.abs((400-v.x)/v.scale-(400-w.x)/w.scale)<1e-6)
 assert.ok(Math.abs((320-v.y)/v.scale-(320-w.y)/w.scale)<1e-6)
})

import {looseCatalog,suggestions,filterLoot,needs,playerSymbol,visible,off} from '../ui/loot.ts'
import {compileLoot} from '../scripts/loot.ts'
test('loot packets preserve coordinates, quantities, item IDs and normalized container groups',()=>{
 for(const id of ['customs','woods']){
  const latest=Object.values(read('sources/static-pve-maps.json').data.maps).find(x=>x.normalizedName===id)
  const {points,counts}=read('maps/'+id+'.loot.json')
  assert.deepEqual(counts,pack(id).lootCounts)
  assert.equal(points.reduce((n,p)=>n+p.count,0),latest.lootContainers.length+latest.lootLoose.length)
  const loose=points.filter(p=>p.group==='loose')
  assert.deepEqual(loose.map(p=>p.items.map(i=>i.itemId)),latest.lootLoose.map(p=>p.items))
  assert.deepEqual(loose.map(({x,y,z})=>[x,y,z]),latest.lootLoose.map(({position:p})=>[p.x,p.y,p.z]))
  assert.ok(loose.some(p=>p.items.some(i=>/[一-龥]/.test(i.name))))
  assert.ok(points.some(p=>p.group==='drawer'&&p.count===4))
 }
 const position={x:12,y:7,z:8}
 const world={lootContainers:['A','A','B'].map(lootContainer=>({position,lootContainer})),lootLoose:[]}
 assert.deepEqual(compileLoot(data.data,world,{A:{normalizedName:'drawer'},B:{normalizedName:'drawer'}},{}).points.map(p=>[p.templateId,p.count]),[['A',2],['B',1]])
})
import {pyramid,levelFor,LootLevels} from '../ui/loot-levels.ts'
test('world hierarchy preserves category, floor, weighted center, counts and unique ancestry',()=>{
 const dot=(x,z,group,count=1,floor=1)=>({x,z,group,count,floor})
 const points=[dot(31,30,'drawer',4),dot(63,30,'drawer'),dot(31,30,'drawer',1,2),dot(33,30,'safe')]
 const levels=pyramid(points)
 const level=levelFor(834,834)
 assert.deepEqual(levels[level].map(p=>p.count),[5,1,1])
 assert.equal(levels[level][0].x,(31*4+63)/5)
 assert.equal(levels[level-1].length,4)
 for(let n=1;n<levels.length;n++){
  const prev=levels[n-1],parents=levels[n]
  const children=parents.flatMap(p=>p.children)
  assert.equal(children.length,prev.length)
  assert.ok(prev.every(p=>children.includes(p)))
  assert.equal(parents.reduce((sum,p)=>sum+p.count,0),7)
  assert.ok(parents.every(p=>p.points.every(m=>m.floor===p.floor&&m.group===p.group)))
 }
})
test('pan, rotation, pitch and viewport-edge crossings keep the identical cluster set across both maps',()=>{
 for(const key of ['customs','woods']){
  const points=read('maps/'+key+'.loot.json').points,index=new LootLevels()
  const select=(range,actor)=>index.select(points,range,834,'C',1,actor,23)
  const first=select(445,null)
  assert.ok(first.rebuilt&&!first.changed)
  for(let n=1;n<=80;n++){
   const same=select(445,{x:n*53,z:-n*7,yaw:n/8,bid:0})
   assert.strictEqual(same.clusters,first.clusters)
   assert.equal(same.revision,first.revision)
   assert.equal(same.changed,false)
  }
  const out=select(890,null)
  assert.equal(out.revision,first.revision)
  assert.ok(out.changed&&out.level>first.level)
  assert.strictEqual(select(445,null).clusters,first.clusters)
 }
})
test('hysteresis suppresses oscillation near discrete zoom boundaries',()=>{
 const n=levelFor(834,834),threshold=834*2**.25
 assert.equal(levelFor(threshold*1.03,834,n),n)
 assert.equal(levelFor(threshold*.97,834,n+1),n+1)
 assert.equal(levelFor(threshold*1.06,834,n),n+1)
 assert.equal(levelFor(threshold*.94,834,n+1),n)
})
test('loot disabled by default, search and FIR highlight ignore completed objectives',()=>{
 const tasks=[{id:'t',goals:[{id:'a',itemIds:['n'],fir:true},{id:'b',itemIds:['z']},{id:'c',itemIds:['x']}]}]
 const req=needs(tasks,()=> 'active',['b'])
 assert.deepEqual([...req],[['n',true],['x',false]])
 assert.equal(needs(tasks,()=> 'done',[]).size,0)
 const points=[{group:'loose',items:[{name:'显卡',itemId:'n'}]},{group:'loose',items:[{name:'风扇',itemId:'x'}]}]
 assert.deepEqual(filterLoot(points,off,req),[])
 const matches=filterLoot(points,{...off,enabled:['loose'],query:'显'},req,new Set(['n']))
 assert.ok(matches.length===1&&matches[0].needed&&matches[0].fir)
})
test('loot clipping follows radial and individual building cuts',()=>{
 const p={x:2,z:4,bid:2,floor:2},a={x:1,z:4,bid:2}
 for(const m of 'BC'){
  assert.equal(visible(p,m,1,a,23),false)
  assert.equal(visible(p,m,2,a,23),true)
 }
 assert.equal(visible(p,'B',1,{...a,x:80},23),true)
 assert.equal(visible(p,'C',1,{...a,bid:1},23),true)
})
import {advance,mapKey} from '../ui/controls.ts'
test('Q/E continuously rotate at 100 degrees per second, independent of refresh rate',()=>{
 const start={x:0,z:0,yaw:Math.PI,pitch:45,range:400}
 for(const hz of [30,60,144]){
  let v=start
  for(let i=0;i<hz;i++)v={...v,...advance(v,new Set(['e']),1/hz)}
  assert.ok(Math.abs((Math.PI-v.yaw)*180/Math.PI-100)<1e-7)
 }
 const v=advance(start,new Set('q'),.024)
 assert.ok(Math.abs((v.yaw-start.yaw)*180/Math.PI-2.4)<1e-7)
 assert.equal(advance(start,new Set('qe'),.1).yaw,start.yaw)
})
test('pan follows camera yaw, zoom, projected inclination and normalized diagonals',()=>{
 const p={x:0,z:0,yaw:Math.PI,pitch:45,range:400}
 const move=(keys,patch={})=>advance({...p,...patch},new Set(keys),.05)
 assert.ok(move('w').z<0&&move('a').x>0&&move('d').x<0&&move('s').z>0)
 assert.ok(move('w',{yaw:Math.PI/2}).x>0&&move('d',{yaw:Math.PI/2}).z<0)
 assert.equal(move('a').x,move('a',{range:40}).x*10)
 assert.ok(Math.abs(move('wd').z*Math.SQRT2-move('w').z)<1e-8)
 assert.equal(move('wsad').z,0)
})
test('all camera keys guard form controls, composition and modifier keys',()=>{
 for(const key of 'WasdQE'){
  assert.equal(mapKey({key},null),key.toLowerCase())
  for(const target of [{tagName:'INPUT'},{tagName:'TEXTAREA'},{tagName:'SELECT'},{isContentEditable:true},{closest:()=>true}])assert.equal(mapKey({key},target),'')
  for(const opts of [{isComposing:true},{ctrlKey:true},{metaKey:true},{altKey:true},{defaultPrevented:true}])assert.equal(mapKey({key,...opts},null),'')
 }
})
test('player cone follows arrow size 3:1 and never exceeds 42m',()=>{
 for(const d of [18,80,190,770,2400]){
  const {scale,radius,angle}=playerSymbol(d)
  assert.ok(Math.abs(radius-scale*2.57*3)<1e-6&&radius<=42)
  assert.ok(Math.abs(angle*180/Math.PI-70)<1e-6)
 }
})

import {compileExits} from '../scripts/extracts.ts'
import {mapLabels,activeExits} from '../ui/extracts.ts'
const rawExits=key=>Object.values(read('sources/static-pve-maps.json').data.maps).find(m=>m.normalizedName===key).extracts
const exits=key=>pack(key).pois.filter(p=>p.type==='extract')
test('exit packets are lossless for both factions, switch IDs, fees and original geometry',()=>{
 for(const [key,total,dual,pmc,scav] of [['customs',22,5,10,16],['woods',19,2,9,10]]){
  const source=rawExits(key),list=exits(key)
  assert.equal(list.length,total)
  assert.equal(list.filter(p=>p.exits.length===2).length,dual)
  const all=list.flatMap(p=>p.exits)
  assert.equal(all.length,source.length)
  for(const original of source){
   const saved=all.find(r=>r.id===original.id&&r.faction===original.faction)
   const {label,feeName,coop,...rest}=saved
   assert.deepEqual(rest,original)
  }
  assert.equal(mapLabels(list,['pmc']).length,pmc)
  assert.equal(mapLabels(list,['scav']).length,scav)
  assert.equal(mapLabels(list,['shared']).length,key==='woods'?2:1)
  assert.equal(mapLabels(list,['pmc','scav','shared']).length,total)
  assert.equal(mapLabels(list,[]).length,0)
  for(const p of list.filter(p=>p.exits.length===2)){
   const dual=activeExits(p,['pmc','scav'])
   assert.equal(dual.badge,'dual')
   assert.match(dual.title,/PMC[\s\S]+SCAV/)
   for(const r of p.exits){
    const shown=activeExits(p,[r.faction])
    assert.equal(shown.badge,r.faction)
    assert.deepEqual([shown.x,shown.z],[r.position.x,r.position.z])
   }
  }
 }
})
test('car, old gate and Woods RUAF remain separate, shared does not imply cooperation',()=>{
 const find=(map,name)=>exits(map).find(p=>p.exits.some(r=>r.name===name))
 const car=find('customs','ex_customs_pmc_auto'),gate=find('customs','Old Road Gate')
 assert.notEqual(car.name,gate.name)
 assert.equal(car.exits.length,1)
 assert.match(activeExits(car,['pmc']).title,/卢布 ×20,000/)
 assert.doesNotMatch(activeExits(gate,['scav']).title,/卢布/)
 assert.equal(find('woods','RUAF Gate').exits.length,1)
 assert.equal(find('woods','RUAF Roadblock').exits.length,1)
 assert.equal(find('woods','Factory Gate').exits[0].coop,true)
 const train=compileExits('reserve',rawExits('reserve'),{}).find(p=>p.exits[0].name==='EXFIL_Train')
 assert.equal(train.exits[0].coop,false)
 assert.equal(activeExits(train,['shared']).badge,'shared')
})
test('reject ambiguous pair, fee/switch mismatch, nonoverlap, missing side and same-side aliases',()=>{
 const [a,b]=exits('woods').find(p=>p.exits.length===2).exits
 const join=(...items)=>compileExits('woods',items,{}).length
 assert.equal(join(a,b),1)
 assert.equal(join(a,b,b),3)
 for(const patch of [{switch:'X'},{switches:['a']},{transferItem:{item:'RUB',count:99}},
  {faction:undefined},{faction:'pmc'},{position:{...b.position,y:a.position.y+8}},
  {outline:b.outline.map(q=>({...q,x:q.x+500}))},{bottom:a.top+4},{outline:[]}]){
  assert.equal(join(a,{...b,...patch}),2)
 }
 // The original night survey omitted sides. The current feed supplies them.
 const legacy=Object.values(read('sources/atlas-pve.json').data.maps).find(m=>m.normalizedName==='night-factory')
 const unknown=compileExits('night-factory',legacy.extracts,{})
 assert.equal(mapLabels(unknown,['pmc','scav','shared']).length,0)
 assert.equal(mapLabels(unknown,['unknown']).length,9)
})

import {LootMotion} from '../ui/loot-motion.ts'
function fixture(){
 const motion=new LootMotion()
 const a={name:'A'},b={name:'B'}
 const chip=(sx,...points)=>({sx,sy:20,w:20,h:14,group:{points}})
 const merged=[chip(20,a,b)],separate=[chip(20,a),chip(100,b)]
 return {motion,merged,separate,a,b,chip}
}
test('split uses 200ms cubic easing, stable identities and live destination after camera translation',()=>{
 const {motion,merged,separate,chip,a,b}=fixture()
 motion.layout(merged,0)
 assert.equal(motion.sample(0).moving,false)
 motion.layout(separate,60)
 const start=motion.sample(60)
 assert.equal(start.splits,2)
 assert.equal(start.poses[1].x,20)
 assert.ok(start.poses[1].opacity>0&&start.poses[1].opacity<.4)
 assert.equal(motion.sample(160).poses[1].x,90)
 motion.layout([chip(30,a),chip(110,b)],160)
 assert.equal(motion.sample(160).poses[1].x,100)
 assert.equal(motion.sample(260).moving,false)
 assert.equal(motion.sample(260).poses[1].x,110)
 assert.equal(motion.sample(260).poses[1].opacity,1)
})
test('merge leaves one noninteractive fading chip, pulses target, releases every frame at 200ms',()=>{
 const {motion,merged,separate}=fixture()
 motion.layout(separate,0)
 motion.layout(merged,10)
 const begin=motion.sample(10)
 assert.equal(begin.merges,1)
 assert.equal(begin.pulses,1)
 assert.ok(begin.poses[0].ghost)
 assert.equal(begin.poses[0].x,100)
 assert.equal(begin.poses[1].scale,1.08)
 motion.layout(merged,110)
 assert.equal(motion.sample(110).poses[0].x,30)
 assert.equal(motion.sample(110).poses[1].scale,1.01)
 assert.equal(motion.sample(210).poses.length,1)
 assert.equal(motion.sample(210).moving,false)
})
test('rapid reversal continues from the onscreen pose, filters, reduction and cleanup leave no ghost',()=>{
 const {motion,merged,separate}=fixture()
 motion.layout(separate,0);motion.layout(merged,20)
 const mid=motion.sample(90).poses[0]
 motion.layout(separate,90)
 const child=motion.sample(90).poses[1]
 assert.equal(child.x,mid.x)
 assert.equal(child.opacity,mid.opacity)
 motion.layout(merged,100,true)
 assert.equal(motion.sample(100).moving,false)
 motion.layout(separate,110);motion.layout([],140)
 assert.deepEqual(motion.sample(150).poses,[])
 motion.layout(separate,170);motion.clear()
 assert.equal(motion.sample(180).moving,false)
})

test('changing visible anchors without changing level never starts a merge or split',()=>{
 const {motion,merged,separate}=fixture()
 motion.layout(merged,0,false,false)
 motion.layout(separate,40,false,false)
 assert.equal(motion.sample(40).moving,false)
 motion.layout(merged,80,false,false)
 assert.equal(motion.sample(80).moving,false)
})

const coin={itemId:'btc',name:'实体比特币'},card={itemId:'gpu',name:'显卡'},food={itemId:'tea',name:'茶'}
const spawn=(...items)=>({group:'loose',x:1,z:1,floor:1,count:1,items})
const spawns=[spawn(coin,card),spawn(coin),spawn(food),{...spawn(food),group:'safe'}]
test('suggestions use unique local sites, rank outstanding needs, exclude pinned items and container contents',()=>{
 const c=looseCatalog([...spawns,spawn(card,card)])
 const req=new Map([['tea',false],['gpu',true],['absent',true]])
 assert.deepEqual(suggestions(c,'',req,[]).map(i=>[i.itemId,i.count]),[['gpu',2],['tea',1],['btc',2]])
 assert.deepEqual(suggestions(c,'比 特',req,[]),[{...coin,count:2}])
 assert.deepEqual(suggestions(c,'GPU',req,[]),[{...card,count:2}])
 assert.deepEqual(suggestions(c,'茶',req,['tea']),[])
})
test('pins override the master switch and query without duplicating shared spawns',()=>{
 const req=new Map([['tea',true]])
 const filter={...off,pins:['btc','gpu'],query:'茶'}
 const hits=filterLoot(spawns,filter,req)
 assert.deepEqual(hits.map(h=>h.pinned.map(i=>i.itemId)),[['btc','gpu'],['btc']])
 assert.equal(filterLoot(spawns,{...filter,pins:['gpu']},req).length,1)
 assert.equal(filterLoot(spawns,{...filter,pins:[]},req).length,0)
 assert.deepEqual(filterLoot(spawns,{...filter,enabled:['safe','loose']},req),hits)
})
test('pinning filters out unrelated auto-visible quest loot and clearing restores it',()=>{
 const required=new Map([['tea',true]]),quest=new Set(['tea'])
 const filter={...off,enabled:['loose'],pins:['btc']}
 const hits=filterLoot(spawns,filter,required,quest)
 for(const tier of pyramid(hits))assert.deepEqual(tier.map(c=>[c.group,c.count,c.pinned,c.fir]),[['loose',2,true,false]])
 const restored=filterLoot(spawns,{...filter,pins:[]},required,quest)
 assert.equal(restored.length,4)
 assert.equal(restored.filter(p=>p.fir).length,2)
})
test('pin search counts agree with both current map packets',()=>{
 for(const id of ['customs','woods']){
  const {points}=read('maps/'+id+'.loot.json')
  const list=looseCatalog(points)
  for(const i of list.values()){
   assert.equal(i.count,points.filter(p=>p.group==='loose'&&p.items.some(v=>v.itemId===i.itemId)).length)
  }
 }
})

test('Ground Zero variants preserve their own loot, goals, locks and mapped elevations',()=>{
 const worlds=Object.values(read('sources/atlas-pve.json').data.maps)
 for(const key of ['ground-zero','ground-zero-21']){
  const raw=worlds.find(w=>w.normalizedName===key)
  const bundle=pack(key),loot=read('maps/'+key+'.loot.json')
  assert.equal(bundle.data.id,raw.id)
  assert.equal(loot.counts.loose,read('sources/static-pve-maps.json').data.maps[raw.id].lootLoose.length)
  assert.equal(bundle.pois.filter(p=>p.type==='lock').length,raw.locks.length)
  assert.deepEqual(new Set(loot.points.map(p=>p.floor)),new Set([-1,1,2,3]))
  assert.ok(bundle.marks.length>0)
  const exits=bundle.pois.flatMap(p=>p.exits||[])
  const latest=read('sources/static-pve-maps.json').data.maps[raw.id].extracts
  assert.equal(exits.length,7)
  for(const e of exits){
   const original=latest.find(r=>r.id===e.id)
   assert.deepEqual(e.position,original.position)
   assert.deepEqual(e.transferItem,original.transferItem)
   assert.equal(e.faction,original.faction)
  }
 }
})
test('Ground Zero cannot inherit ambiguous or mismatched faction records',()=>{
 const e={name:'stairs',position:{x:0,y:0,z:0}},src={...e,faction:'shared'}
 assert.equal(inheritGroundFactions([e],[src])[0].faction,'shared')
 for(const list of [[src,src],[{...src,name:'other'}],[{...src,position:{x:0,y:.1,z:0}}]]){
  assert.equal(inheritGroundFactions([e],list)[0].faction,undefined)
 }
 assert.equal(inheritGroundFactions([{...e,faction:'pmc'}],[src])[0].faction,'pmc')
})

import {stage} from '../ui/questGraph.ts'
test('availability requires every parent done, active/done take precedence',()=>{
 const t={id:'c',parents:[{id:'a',status:['complete']},{id:'b',status:['complete']}]}
 assert.equal(stage(t,k=>k==='a'?'done':'pending'),'locked')
 assert.equal(stage(t,k=>k==='c'?'pending':'done'),'available')
 assert.equal(stage({...t,parents:[]},()=> 'pending'),'available')
 for(const k of ['active','done'])assert.equal(stage(t,()=>k),k)
})
test('journal unions within facets and intersects across facets',()=>{
 const t={id:'x',name:'Q',trader:'Skier',maps:['woods'],parents:[]}
 const f={...clean,maps:['customs','woods'],traders:['Prapor','Skier']}
 assert.ok(!matches(t,f,()=> 'pending'))
 assert.ok(matches(t,{...f,stages:['available']},()=> 'pending'))
 assert.ok(matches(t,f,()=> 'active'))
 assert.ok(!matches(t,f,()=> 'done'))
 assert.ok(!matches(t,{...f,maps:['factory']},()=> 'active'))
 assert.ok(!matches(t,{...f,traders:['Prapor']},()=> 'active'))
})
test('LL, merchant lanes and matrix retain all tasks without overlapping slots',()=>{
 const ts=read('maps/tasks.json')
 for(const mode of ['ll','trader','matrix']){
  const g=layout(ts,mode)
  assert.equal(g.cells.size,ts.length)
  assert.equal(new Set([...g.cells.values()].map(c=>[c.x,c.y].join())).size,ts.length)
  if(mode==='matrix')assert.equal(new Set(g.matrix.flat(2)).size,ts.length)
  for(const {task:t,lane,x} of g.cells.values()){
   assert.equal(lane,mode==='ll'?('LL'+(t.ll||1)):t.trader)
   if(mode==='matrix')assert.equal(g.sections.find(s=>x>=s.x&&x<s.x+s.w)?.name,'LL'+(t.ll||1))
  }
  for(const {a,b} of g.edges)if(a.lane===b.lane&&(mode!=='matrix'||(a.task.ll||1)===(b.task.ll||1)))assert.ok(a.x+W<b.x)
 }
 assert.equal(layout([{id:'x',level:50,parents:[],ll:0}],'ll').cells.get('x').lane,'LL1')
})
test('both LL views combine implicit and explicit first tier without changing raw data',()=>{
 const tasks=[0,1,2,3,4,undefined].map((ll,i)=>({id:String(i),ll,level:50,trader:'Skier',parents:[]}))
 const names=['LL1','LL2','LL3','LL4']
 const g=layout(tasks,'ll'),m=layout(tasks,'matrix')
 assert.deepEqual(g.lanes.map(l=>l.name),names)
 assert.deepEqual(g.lanes.map(l=>l.count),[3,1,1,1])
 assert.deepEqual(m.sections.map(s=>s.name),names)
 assert.deepEqual(m.matrix[m.lanes.findIndex(l=>l.name==='Skier')].map(c=>c.length),[3,1,1,1])
 assert.equal(tasks[0].ll,0)
 assert.equal(tasks[5].ll,undefined)
})
test('isolates collapse without deleting edges and selected paths span merchants',()=>{
 const ts=read('maps/tasks.json'),g=layout(ts,'clusters')
 assert.equal(g.cells.size+g.singles.length,ts.length)
 assert.equal(layout(ts,'clusters',true).cells.size,ts.length)
 assert.equal(g.edges.length,layout(ts).edges.length)
 const h=layout(ts,'trader'),edge=h.edges.find(e=>e.a.lane!==e.b.lane)
 assert.ok(h.chain(edge.b.task.id).has(edge.a.task.id))
 assert.ok(h.chain(edge.a.task.id).has(edge.b.task.id))
})

import {createHash} from 'node:crypto'
import {traders as journalTraders} from '../ui/questGraph.ts'
test('every quest trader has a distinct verified local WebP portrait',()=>{
 const assets=read('public/traders/manifest.json')
 const names=[...new Set(read('maps/tasks.json').map(t=>t.trader))].sort()
 assert.deepEqual(Object.keys(assets).sort(),names)
 assert.deepEqual([...journalTraders].sort(),names)
 assert.equal(new Set(Object.values(assets).map(a=>a.sha256)).size,names.length)
 for(const name of names){
  const asset=assets[name]
  assert.equal(asset.file,name.toLowerCase().replaceAll(' ','-')+'.webp')
  const data=readFileSync('public/traders/'+asset.file)
  assert.equal(data.toString('ascii',8,12),'WEBP')
  assert.equal(createHash('sha256').update(data).digest('hex'),asset.sha256)
 }
})

import {checks as gateChecks,project as frontier} from '../ui/advance.ts'
const sampleQuest=(id,...ids)=>({id,name:id,trader:'Mechanic',level:1,ll:1,parents:ids.map(id=>({id,status:['complete']}))})
const journalFixture=()=>layout([sampleQuest('A'),sampleQuest('B','A'),sampleQuest('C','B'),sampleQuest('D','C'),{...sampleQuest('E','D','C'),level:32,ll:4},sampleQuest('other','C'),sampleQuest('solo'),sampleQuest('open','B')])
const sampleStatus=id=>['A','B'].includes(id)?'done':id==='C'?'active':'pending'
test('前沿只展开已完成直接前置、当前和下一跳，可分别展开历史和独立任务',()=>{
 const base=journalFixture()
 const ids=(a,b)=>[...frontier(base,sampleStatus,a,b).graph.cells.keys()].sort()
 assert.deepEqual(ids(false,false),['B','C','D','other'])
 assert.ok(frontier(base,sampleStatus,false,false,undefined,{all:true}).graph.cells.has('open'))
 assert.ok(ids(true,false).includes('A')&&!ids(true,false).includes('solo'))
 assert.ok(ids(false,true).includes('solo')&&!ids(false,true).includes('A'))
})
test('聚焦只取完整上游，共用前置计一次，等级上限含目标',()=>{
 const {graph,summary}=frontier(journalFixture(),sampleStatus,false,false,'E')
 assert.deepEqual([...graph.cells.keys()].sort(),['A','B','C','D','E'])
 assert.deepEqual(summary,{remaining:2,level:32,ll:4,name:'E'})
 assert.ok(graph.edges.every(e=>e.a.x<e.b.x))
})
test('未设等级、跨商人 LL、负声望严格边界及默认 LL1',()=>{
 const t={...sampleQuest('test'),level:26,gates:[{trader:'Skier',type:'level',value:3,op:'>='},{trader:'Fence',type:'reputation',op:'<',value:-1}]}
 assert.deepEqual(gateChecks(t,{ll:{Mechanic:4}}).map(g=>g.pass),[null,null,null])
 assert.deepEqual(gateChecks(t,{pmc:25,ll:{Skier:3},standing:-1}).map(g=>g.pass),[false,true,false])
 assert.deepEqual(gateChecks(t,{pmc:26,ll:{Skier:1},standing:-2}).map(g=>g.pass),[true,false,true])
 assert.equal(gateChecks(sampleQuest('test'),{ll:{}})[1].label,'LL1')
})
test('真实任务前沿展开无重叠，无悬空边',()=>{
 const tasks=read('maps/tasks.json'),base=layout(tasks)
 const {graph}=frontier(base,()=> 'done',true,true)
 assert.equal(new Set([...graph.cells.values()].map(c=>[c.x,c.y].join(','))).size,tasks.length)
 assert.ok(graph.edges.every(({a,b})=>graph.cells.has(a.task.id)&&graph.cells.has(b.task.id)))
})

function checkPacking(graph){
 const nodes=[...graph.cells.values()]
 for(const [i,a] of nodes.entries()){
  assert.ok(a.x>=0&&a.x+W<=graph.width&&a.y>=0&&a.y+H<=graph.height)
  for(const b of nodes.slice(i+1)){
   assert.ok(Math.abs(a.x-b.x)>=W||Math.abs(a.y-b.y)>=H,a.task.id+' overlaps '+b.task.id)
  }
 }
 for(const {a,b} of graph.edges){
  assert.equal(a.component,b.component)
  assert.ok(a.x+W<b.x)
 }
 const w=Math.max(...nodes.map(c=>c.x))+W,h=Math.max(...nodes.map(c=>c.y))+H
 return {aspect:w/h,fill:nodes.length*W*H/(w*h)}
}
test('前沿按可见分量排布，长链只保留直连前置，显式历史和聚焦可回溯',()=>{
 const tasks=[]
 for(let i=0;i<300;i++)tasks.push(i%50?sampleQuest('p'+i,'p'+(i-1)):sampleQuest('p'+i))
 for(let i=0;i<60;i++)tasks.push(i<6?sampleQuest('t'+i,'p'+(i*50+49)):sampleQuest('t'+i))
 const base=layout(tasks),get=id=>id.startsWith('p')?'done':'active'
 const {graph,legend}=frontier(base,get,false,false)
 assert.equal(graph.cells.size,66)
 assert.equal(graph.edges.length,6)
 assert.equal(graph.singles.length,54)
 assert.equal(legend.reduce((n,x)=>n+x.count,0),66)
 assert.ok(!graph.cells.has('p48')&&graph.cells.has('p49'))
 const {aspect,fill}=checkPacking(graph)
 assert.ok(aspect>1.4&&aspect<2.5&&fill>.40)
 const history=frontier(base,get,true,false).graph
 assert.equal(history.cells.size,360)
 assert.equal(history.edges.length,300)
 checkPacking(history)
 assert.equal(frontier(base,get,false,false,'t0').graph.cells.size,51)
})
test('无可见依赖的活跃任务按商人和状态组成稳定多列网格',()=>{
 const tasks=Array.from({length:60},(_,i)=>({...sampleQuest(String(i)),trader:i%2?'Therapist':'Prapor'}))
 const ordered=ts=>frontier(layout(ts),()=> 'active',false,false).graph
 const g=ordered(tasks),{aspect,fill}=checkPacking(g)
 assert.equal(g.cells.size,60)
 assert.ok(aspect>1.4&&aspect<2.5&&fill>.47)
 assert.deepEqual([...g.cells.keys()],[...ordered(tasks.reverse()).cells.keys()])
 assert.deepEqual([...g.cells.values()].map(c=>c.task.trader),tasks.map(t=>t.trader).sort())
})
test('共享前置的宽分支按子列分摊，不把已完成直连前置串回历史',()=>{
 const tasks=[sampleQuest('p'),sampleQuest('q','p'),sampleQuest('r','p')]
 for(let i=0;i<60;i++)tasks.push(sampleQuest('t'+i,'q'))
 const base=layout(tasks),get=id=>['p','q'].includes(id)?'done':'active'
 const {graph}=frontier(base,get,false,false)
 assert.equal(graph.edges.length,61)
 assert.equal(frontier(base,get,true,false).graph.edges.length,62)
 const {aspect,fill}=checkPacking(graph)
 assert.ok(aspect>1.3&&aspect<2.6&&fill>.35)
 assert.ok(graph.chain('q').has('t59'))
})
test('中后期前沿和展开历史都保持紧凑，实际卡片区域无重叠',()=>{
 const tasks=read('maps/tasks.json'),base=layout(tasks)
 const rows=[...base.cells.values()].sort((a,b)=>a.x-b.x||a.y-b.y)
 const done=new Set(rows.slice(0,300).map(c=>c.task.id))
 const active=new Set(rows.slice(300,360).map(c=>c.task.id))
 for(const history of [false,true])for(const isolates of [false,true]){
  const {graph}=frontier(base,id=>done.has(id)?'done':active.has(id)?'active':'pending',history,isolates)
  for(const id of active)assert.ok(graph.cells.has(id))
  const {aspect,fill}=checkPacking(graph)
  assert.ok(aspect>1.35&&aspect<2.6&&fill>.27,JSON.stringify({history,isolates,aspect,fill}))
 }
})

test('任务信标在各层普通地板上方 5 cm，缩放不改变落点',()=>{
 for(const f of [-1,1,2,3]){
  const near=beacon(f,18),far=beacon(f,850)
  assert.ok(Math.abs(near.base-(deck(f)+.04)-.05)<1e-8)
  assert.equal(near.base,far.base)
  assert.ok(near.radius<.6&&near.tip>near.base&&near.tip<near.base+3.55)
  assert.ok(far.tip>near.tip&&far.radius>near.radius)
 }
})

import {geometry as stairMesh} from '../ui/geometry.ts'
test('楼梯井贴合相邻楼板，顶层不穿顶，立体块与轮廓共用地形批次',()=>{
 for(const key of ['customs','streets-of-tarkov']){
  const features=pack(key).data.features
  const rows=[]
  const g=stairMesh(features,row=>rows.push(row))
  const pos=g.getAttribute('position'),info=g.getAttribute('info'),tint=g.getAttribute('tint')
  const bodies=g.userData.terrain.stairBodies
  assert.ok(bodies.length>0)
  for(const {index,start,count} of rows.filter(r=>r.style==='stairs')){
   const {level,bid}=features[index],body=bodies.find(r=>r[0]===start)
   const heights=new Set()
   for(let i=start;i<start+count;i++){
    heights.add(pos.getY(i))
    assert.equal(info.getY(i),bid??0)
    assert.ok(tint.getX(i)>tint.getZ(i))
   }
   if(!body){
    assert.equal(heights.size,1)
    assert.ok(Math.abs(pos.getY(start)-deck(level)-.06)<1e-5)
    continue
   }
   const [,edge,end,lo,hi]=body
   assert.equal(start+count,end)
   assert.ok(edge>start&&edge<end)
   assert.equal(info.getX(start),lo)
   assert.equal(hi,lo===hi?lo:lo===-1?1:lo+1)
   assert.ok(Math.abs(Math.min(...heights)-deck(lo)-.04)<1e-5)
   assert.ok(Math.abs(pos.getY(start)-deck(hi)-.04-(hi===lo?.95:0))<1e-5)
   if(key==='customs'&&bid===27)assert.ok(hi<=3&&lo<hi)
  }
  g.dispose()
 }
})

test('撤离点不显示空条件或海关共用开关 ID，保留已知要求',()=>{
 const show=e=>activeExits({exits:[e]},[e.faction||'unknown']).title
 const exits=data.pois.flatMap(p=>p.exits||[])
 const plain=exits.find(e=>e.label==='十字路口'&&e.faction==='pmc')
 assert.equal(show(plain),'PMC　十字路口')
 assert.equal(show({...plain,faction:undefined,switch:false,switches:[]}),'十字路口')
 assert.equal(show({...plain,switchLabel:'开启电源',singleUse:true}),'PMC　十字路口\n开启电源，一次性')
 assert.match(show({...plain,switch:true}),/需启动开关/)
 assert.match(show(exits.find(e=>e.coop)),/PMC 与 Scav 合作/)
 assert.match(show(exits.find(e=>e.transferItem)),/×/)
 for(const {key} of read('maps/manifest.json').maps){
  for(const e of pack(key).pois.flatMap(p=>p.exits||[])){
   assert.doesNotMatch(show(e),/待确认|未标注|\n$|\n\n|[a-f0-9]{40}/)
  }
 }
})

import {scope,identity} from '../ui/profile.ts'
test('阵营按单边日志命中探测，空白、冲突及手动覆盖',()=>{
 const rows=read('maps/tasks.json')
 assert.deepEqual(['Any','BEAR','USEC'].map(side=>rows.filter(t=>t.factionName===side).length),[477,23,23])
 const bear=rows.find(t=>t.factionName==='BEAR').id,usec=rows.find(t=>t.factionName==='USEC').id
 for(const [done,active,result] of [[[],[],'全部'],[[bear],[bear],'BEAR'],[[],[usec],'USEC'],[[bear],[usec],'全部']]){
  assert.equal(identity(rows,{done,active},'自动探测').side,result)
  assert.equal(identity(rows,{done,active},'USEC').side,'USEC')
 }
 assert.equal(scope(rows,'全部').length,523)
 for(const side of ['BEAR','USEC']){
  const tasks=scope(rows,side),ids=new Set(tasks.map(t=>t.id))
  assert.equal(tasks.length,500)
  assert.ok(tasks.every(t=>t.parents.every(p=>ids.has(p.id))&&[side,'Any'].includes(t.factionName)))
  assert.equal(layout(tasks).cells.size,500)
 }
})

test('new regions preserve PvE extractions, independent task sets and local floor images',()=>{
 const all=Object.values(read('sources/atlas-pve.json').data.maps)
 const {byMap}=tasksFrom(read('sources/static-pve-catalog.json'),all)
 for(const key of ['factory','night-factory','reserve','interchange','shoreline','the-lab','the-labyrinth']){
  const region=all.find(m=>m.normalizedName===key),bundle=pack(key)
  const ids=new Set(bundle.pois.flatMap(p=>p.exits||[]).map(e=>e.id))
  for(const exit of rawExits(key))assert.ok(ids.has(exit.id),key+' '+exit.name)
  assert.equal(bundle.marks.length,new Set(byMap[region.id].map(p=>[p.task,p.x,p.y,p.z].join('/'))).size)
  for(const f of bundle.data.raster?.floors||[])assert.equal(readFileSync('maps/'+key+'.'+f+'.webp').toString('ascii',8,12),'WEBP')
  assert.ok(read('maps/'+key+'.loot.json').points.length>0)
 }
 assert.deepEqual(pack('factory').data.features,pack('night-factory').data.features)
 assert.deepEqual([...new Set(pack('interchange').data.features.filter(f=>f.tower==="mall"&&f.kind==="floor").map(f=>f.level))].sort(),[-1,1,2])
})

test('raid previews bypass completed objectives without writing progress or leaking hidden siblings',()=>{
 const points=[{task:'mine',uid:'a',objectives:['one','two']},{task:'done',uid:'b',objectives:['three']},{task:'future',uid:'c',objectives:['four']}]
 const log={active:['mine'],done:['done'],objectives:['mine:one','three']}
 const profile={tasks:{},skip:['a']}
 const before=structuredClone({points,log,profile})
 const view=(preview,hidden=[])=>raidGoals(points,log,profile,new Set(['mine','done','future']),preview,hidden,['mine:two'])
 const rows=view(['done','future','mine'])
 assert.deepEqual(rows.map(p=>[p.uid,p.preview,p.priority,p.objectives]),[['a',false,true,['two']],['b',true,false,['three']],['c',true,false,['four']]])
 assert.deepEqual(view([],['mine:two']),[])
 assert.deepEqual(view([]).map(p=>p.uid),['a'])
 assert.deepEqual({points,log,profile},before)
})
