import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import catalog from '../ui/place-names.json' with {type:'json'}
import {taskPlace,exitName} from '../ui/places.ts'
import {withModeExits} from '../scripts/mode-exits.mjs'
import {activeExits,modePois} from '../ui/extracts.ts'
import {compileExits} from '../scripts/extracts.ts'
test('all scene labels, legacy places and existing extraction records are bilingual',()=>{
 let sites=0,points=0,entries=0,legacy=0
 for(const [key,m] of Object.entries(catalog.maps)){
  const data=JSON.parse(readFileSync('maps/'+key+'.json','utf8'))
  for(const v of Object.values(m.by_id)){
   sites++
   assert.ok(v.zh&&v.en&&!/建筑\s*\d|Building\s*\d|·/.test(v.zh+v.en),JSON.stringify(v))
  }
  for(const [uid,v] of Object.entries(m.legacy_task_places)){
   legacy++
   // A legacy UID can outlive the task or move between modes.
   const item=[data.marks,...Object.values(data.marksByMode)].flat().find(p=>p.uid===uid)??{uid,place:''}
   assert.equal(taskPlace(item,true),v.en);assert.equal(taskPlace(item,false),v.zh)
  }
  for(const p of data.pois.filter(p=>p.type==='extract')){
   points++
   for(const e of p.exits){
    entries++
    for(const en of [true,false]){
     const label=exitName(key,e.name,en)
     assert.ok(label&&activeExits(p,[e.faction||'unknown'],key,en).title.includes(label))
    }
    assert.equal(compileExits(key,[e],{})[0].name,exitName(key,e.name))
   }
  }
 }
 // This legacy dictionary still resolves task aliases, never live geometry IDs.
 assert.ok(sites>0)
 assert.deepEqual([legacy,points,entries],[80,138,149])
 assert.equal(exitName('streets-of-tarkov','E5'),'倒塌的吊车')
 assert.equal(exitName('streets-of-tarkov','scav_e5'),'堪察加街拱门')
 assert.deepEqual([1,2,3,4].map(i=>exitName('reserve','Exit'+i)),['山边围墙缺口','加热管道','库房密闭门','检查站围墙'])
})

test('Customs site signs, cut titles and task places agree across modes',()=>{
 const data=JSON.parse(readFileSync('maps/customs.json','utf8'))
 for(const [key,title,text] of [['fort','新烂尾','Fortress'],['power','锅炉房','Power'],['frame','老烂尾','Construction']]){
  assert.equal(data.data.labels.find(l=>l.text===text).zh,title)
  assert.ok(data.data.features.some(f=>f.tower===key&&f.group==='Buildings/'+title))
 }
 for(const marks of [data.marks,...Object.values(data.marksByMode)])
  for(const m of marks)assert.doesNotMatch(taskPlace(m,false),/^(动力厂|废弃动力厂|要塞|骷髅楼|框架楼|在建仓库)$/)
})

test('one sign per merged site, retaining independent landmarks and the B2 exit',()=>{
 const signs=Object.keys(catalog.maps).flatMap(key=>{
  const {data}=JSON.parse(readFileSync('maps/'+key+'.json','utf8'))
  return data.labels.filter(l=>!l.size)
 })
 assert.equal(signs.length,156)
 assert.ok(signs.every(l=>!l.scope))
 for(const name of ['Silos','Rafters'])assert.ok(signs.some(l=>l.text===name))
 const {data,pois}=JSON.parse(readFileSync('maps/customs.json','utf8'))
 assert.deepEqual(data.labels.filter(l=>l.text==='Power'||l.text==='Boiler Shelter').map(l=>l.zh),['锅炉房'])
 const ex=pois.find(p=>p.exits?.some(e=>e.name==='ex_customs_coop_boiler'))
 assert.equal(activeExits(ex,['shared'],'customs').floor,-2)
})

test('symbolic task locations reuse bilingual site names for every mode without masking point overrides',()=>{
 const seen=new Set()
 for(const [key,labels] of Object.entries(catalog.maps)){
  for(const [alias,id] of Object.entries(labels.task_place_ids??{})){
   assert.ok(!seen.has(alias),alias)
   seen.add(alias)
   const pair=labels.by_id[id]
   assert.ok(pair?.zh&&pair?.en,alias)
   for(const en of [false,true])assert.equal(taskPlace({place:alias},en),en?pair.en:pair.zh)
  }
  const scene=JSON.parse(readFileSync('maps/'+key+'.json','utf8'))
  for(const marks of [scene.marks,...Object.values(scene.marksByMode)]){
   for(const m of marks){
    if(!m.place)continue
    for(const en of [false,true])assert.ok(!taskPlace(m,en).includes('_'),m.place)
    if(labels.legacy_task_places[m.uid]||!m.place.includes('_'))continue
    assert.equal(labels.task_place_ids?.[m.place],m.bid)
   }
  }
  for(const p of scene.pois.filter(p=>p.type==='extract'&&p.name.includes('_'))){
   for(const en of [false,true])assert.ok(exitName(key,p.name,en)&&!exitName(key,p.name,en).includes('_'))
  }
 }
 assert.equal(taskPlace({place:'scav_bunker'},false),'Scav 地堡')
 assert.equal(taskPlace({place:'scav_bunker'},true),'Scav Bunker')
 const [uid,pair]=Object.entries(catalog.maps.customs.legacy_task_places)[0]
 assert.equal(taskPlace({uid,place:'zb1012'},true),pair.en)
 assert.equal(taskPlace({place:'Railway bridge'},true),'Railway bridge')
})

test('task map subtitle is suppressed only when it repeats the localized heading',()=>{
 const ui=readFileSync('ui/Tasks.tsx','utf8')
 assert.match(ui,/title=uiText\(names\[k\]\|\|k\),subtitle=k\.toUpperCase\(\)/)
 assert.match(ui,/title\.trim\(\)\.toUpperCase\(\)!==subtitle&&<small>\{subtitle\}<\/small>/)
})

const packet=key=>JSON.parse(readFileSync('maps/'+key+'.json'))
const exitsFor=(bundle,mode)=>modePois(bundle,mode).filter(p=>p.exits)
test('seasonal vehicles replace the base car, preserving one trigger and the actual euro fee',()=>{
 const fees={customs:150,woods:150,lighthouse:250,shoreline:200,interchange:150,'streets-of-tarkov':200,'ground-zero':100,'ground-zero-21':200}
 for(const {key} of packet('manifest').maps){
  const bundle=packet(key)
  const original=JSON.stringify(bundle.pois)
  assert.equal(!!bundle.exitsByMode,!!fees[key],key)
  assert.equal(bundle.extractFees,undefined)
  for(const mode of ['pve','pvp-season','regular','pvp-season','pve']){
   const points=exitsFor(bundle,mode)
   const cars=points.filter(p=>p.exits.some(e=>e.name.endsWith('_UN')))
   assert.equal(cars.length,mode==='pvp-season'&&fees[key]?1:0,key)
   if(!fees[key])continue
   const vehicles=points.flatMap(p=>p.exits).filter(e=>e.transferItem&&e.faction==='pmc'&&['5449016a4bdc2d6f028b456f','569668774bdc2da2298b4568'].includes(e.transferItem.item))
   assert.equal(vehicles.length,1,key)
   const [car]=vehicles
   assert.equal(car.name,car.name.trim())
   if(!cars.length){assert.equal(car.transferItem.item,'5449016a4bdc2d6f028b456f');continue}
   assert.equal(car.transferItem.count,fees[key])
   assert(car.outline.length>=3&&car.top>car.bottom)
   assert.equal(activeExits(cars[0],['shared','scav']),undefined)
   for(const en of [false,true]){
    const title=activeExits(cars[0],['pmc'],key,en).title
    assert.match(title,en?/UN V-Ex/:/联合国车辆撤离/)
    assert(title.includes('€'+fees[key]))
    assert.doesNotMatch(title,/卢布|RUB|[a-f0-9]{24}/)
   }
  }
  assert.equal(JSON.stringify(bundle.pois),original)
 }
})
test('north roadblock folds coincident triggers, keeps both filters and loses PMC in seasonal only',()=>{
 const bundle=packet('woods')
 for(const mode of ['regular','pve','pvp-season']){
  const north=exitsFor(bundle,mode).filter(p=>p.exits.some(e=>e.name.startsWith('un-sec')))
  assert.equal(north.length,1)
  assert.equal(activeExits(north[0],['shared']).badge,'shared')
  assert.equal(!!activeExits(north[0],['pmc']),mode!=='pvp-season')
  assert.equal(north[0].exits.length,mode==='pvp-season'?1:2)
 }
})
test('mode compiler rejects detached Ground Zero points, keeps survey cuts and replaces changed geometry',()=>{
 const b=packet('ground-zero'),p=b.pois.find(p=>p.exits?.some(e=>e.name==='Sandbox_VExit'))
 const [e]=p.exits
 const outside={...e,position:{...e.position,x:-500}}
 const newer={...e,top:e.top+1,outline:e.outline.slice(0,3)}
 const compiled=withModeExits(b,{pve:[e,outside],regular:[e],'pvp-season':[newer]}, {},()=>99)
 assert.equal(compiled.exitsByMode.regular,undefined)
 const [point]=exitsFor(compiled,'pvp-season')
 assert.equal(point.floor,p.floor)
 assert.deepEqual(point.exits[0].outline,newer.outline)
 assert.equal(point.exits[0].top,newer.top)
 assert.equal(exitsFor(compiled,'pve').length,1)
})
