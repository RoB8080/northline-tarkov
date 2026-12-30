import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import catalog from '../ui/place-names.json' with {type:'json'}
import {taskPlace,exitName} from '../ui/places.ts'
import {siteSigns,signVisible} from '../ui/v3/play.mjs'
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

test('only scoped signs switch on a matching owner and remapped floor',()=>{
 const ordinary=[],scoped=[]
 for(const key of Object.keys(catalog.maps)){
  const {data}=JSON.parse(readFileSync('maps/'+key+'.json','utf8'))
  for(const l of data.labels.filter(l=>!l.size)){
   ordinary.push(l.text)
   if(l.scope)scoped.push([key,l.text,l.scope.role])
  }
 }
 assert.equal(ordinary.length,157)
 assert.deepEqual(scoped,[['customs','Power','primary'],['customs','Boiler Shelter','floor']])
 const {data,pois}=JSON.parse(readFileSync('maps/customs.json','utf8'))
 const owner={key:'power',id:917,levels:[{ordinal:-2,floor_y:-5.69644}]}
 const signs=siteSigns(data.labels,[owner])
 const visible=cuts=>signs.filter(s=>signVisible(s,cuts)).map(s=>s.zh)
 assert.ok(visible().includes('锅炉房'))
 assert.ok(!visible().includes('锅炉房掩体'))
 for(const cut of [[[7,-2]],[[917,-1]],[[917,1]],[[917,2]]])
  assert.deepEqual(visible(new Map(cut)),visible())
 const b2=visible(new Map([[917,-2]]))
 assert.deepEqual(b2.sort(),visible().map(n=>n==='锅炉房'?'锅炉房掩体':n).sort())
 const child=signs.find(s=>s.local)
 assert.deepEqual([child.floor,child.y],[-2,-5.69644])
 const ex=pois.find(p=>p.exits?.some(e=>e.name==='ex_customs_coop_boiler'))
 assert.equal(activeExits(ex,['shared'],'customs').floor,-2)
 const legacy=siteSigns([{text:'Silos',position:[child.x,child.z]}],[owner])[0]
 assert.ok(signVisible(legacy,new Map([[917,-2]])))
})
