import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import catalog from '../ui/place-names.json' with {type:'json'}
import {taskPlace,exitName} from '../ui/places.ts'
import {activeExits} from '../ui/extracts.ts'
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
 assert.deepEqual([sites,legacy,points,entries],[720,80,134,146])
 assert.equal(exitName('streets-of-tarkov','E5'),'倒塌的吊车')
 assert.equal(exitName('streets-of-tarkov','scav_e5'),'堪察加街拱门')
 assert.deepEqual([1,2,3,4].map(i=>exitName('reserve','Exit'+i)),['山边围墙缺口','加热管道','库房密闭门','检查站围墙'])
})

test('Customs site signs, cut titles and task places agree across modes',()=>{
 const data=JSON.parse(readFileSync('maps/customs.json','utf8'))
 const names=catalog.maps.customs.by_id
 assert.equal(names[46].zh,'老加油站岗亭')
 for(const [id,key,title,text] of [[3,'fort','新烂尾','Fortress'],[7,'power','锅炉房','Power'],[11,'frame','老烂尾','Construction']]){
  assert.equal(names[id].zh,title)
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
