import test from 'node:test'
import {transitsFor} from '../ui/transit.ts'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {indexQuestZones,exitPieces,questPieces,planZones} from '../ui/zones.ts'
import {zoneBand,zoneLayer} from '../ui/v3/zones.mjs'
import {loadMapPrefs,saveLayers} from '../ui/map-preferences.ts'

const rect=(x,z,w,h,faction='pmc',bottom=0,top=3)=>({faction,bottom,top,
 outline:[[x,z],[x+w,z],[x+w,z+h],[x,z+h]].map(([x,z])=>({x,z}))})
const both=['pmc','scav']
function area({polygon}){
 return polygon.reduce((a,ring,i)=>a+(i?-1:1)*Math.abs(ring.slice(1).reduce((s,[x,z],j)=>s+x*ring[j][1]-z*ring[j][0],0))/2,0)
}
const sum=pieces=>pieces.reduce((a,p)=>a+area(p),0)

test('zones: crossing footprints partition into two differences and one shared part',()=>{
 const a=rect(0,0,8,5),b=rect(4,1,8,5,'scav')
 const parts=exitPieces([a,b],both,true)
 assert.deepEqual(parts.map(p=>[p.mask,area(p)]),[[1,24],[3,16],[2,24]])
 assert.deepEqual(exitPieces([a,b],both,true,b),exitPieces([a,b],['scav'],true))
 assert.equal(sum(exitPieces([a,b],['pmc'],false)),40)
 assert.equal(exitPieces([a,b],[],true).length,0)
})
test('zones: exact duplicate, holes, repeated faction and vertical separation',()=>{
 const a=rect(0,0,8,5),b={...a,faction:'scav'}
 assert.deepEqual(exitPieces([a,a,b],both,true).map(p=>p.mask),[3])
 const pieces=exitPieces([a,rect(2,2,3,2,'scav')],both,true)
 assert.equal(pieces[0].polygon.length,2)
 assert.equal(sum(pieces),40)
 assert.deepEqual(exitPieces([a,{...b,bottom:2,top:5}],both,true).map(p=>[p.mask,p.bottom,p.top]),[[1,0,2],[3,2,3],[2,3,5]])
 assert.deepEqual(exitPieces([a,{...b,bottom:4,top:8}],both,true).map(p=>p.mask),[1,2])
})
test('zones: clip to selected world Y band and reject top/bottom contact alone',()=>{
 const level={y:-3,cut:-1,detail:-.5}
 assert.deepEqual(zoneBand(-4,1,level),[-3.35,-.5])
 assert.equal(zoneBand(-.5,1,level),null)
 assert.equal(zoneBand(-4,-3.35,level),null)
 assert.deepEqual(zoneBand(-2,1),[-2,1])
 const u={zoneData:{},zoneSize:{}},layer=zoneLayer(u)
 const p=exitPieces([rect(1,1,2,2)],both,true)
 const b={box:[0,0,5,5],footprint:[[[[0,0],[5,0],[5,5],[0,5]]]]}
 layer.sync(p,'b1',[{b,l:level}])
 assert.equal(u.zoneSize.value,0)
 layer.sync(p,'1f',[{b,l:{y:0,cut:2.5}}])
 assert.equal(u.zoneSize.value,6)
 assert.deepEqual(Array.from(u.zoneData.value.image.data.slice(4,8)),[0,2.5,1,6])
 layer.sync([],'off',[])
 assert.equal(u.zoneSize.value,0)
 layer.dispose()
})
test('zones: many-to-many objectives retain mapped polygons, never draw point-only goals',()=>{
 const m={task:'a',objectives:['q','r'],zones:[rect(1,1,2,3),rect(5,5,2,2),{...rect(9,9,5,5),map:'elsewhere'}]}
 const n={task:'a',objectives:['r'],...rect(13,13,2,2)}
 const point={task:'a',objectives:['item'],type:'findQuestItem',x:4,z:8,radius:4}
 const marks=[m,n,point,{...n,task:'b',...rect(23,23,3,3)}]
 assert.equal(questPieces([point],marks,'here').length,0)
 const parts=questPieces([m],marks,'here')
 assert.equal(parts.length,3)
 assert.equal(sum(parts),14)
 assert(parts.every(p=>p.mask===32))
 const eol=JSON.parse(readFileSync('maps/end-of-the-line.json'))
 assert(questPieces(eol.marks,eol.marks,'end-of-the-line').some(p=>p.top===27.49))
})
test('zones: off by default, persisted independently, real merged Customs extracts and transit',()=>{
 const store=new Map(),storage={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)}
 const bundle=JSON.parse(readFileSync('maps/customs.json'))
 const prefs=loadMapPrefs(storage)
 assert.deepEqual(planZones(bundle,prefs.pois),[])
 saveLayers({...prefs,pois:[...prefs.pois,'exit-zones']},storage)
 assert(loadMapPrefs(storage).pois.includes('exit-zones'))
 const dual=bundle.pois.filter(p=>p.exits?.length===2)
 assert(dual.some(exit=>planZones(bundle,both,{exit}).some(p=>p.mask===3)))
 assert(planZones(bundle,['exit-zones','pmc']).every(p=>p.mask===1&&!p.focus))
 const transit=rect(1,1,2,3)
 assert.equal(planZones({...bundle,transits:[transit]},['transit'],{transit})[0].mask,16)
})

test('zones: every installed mode can enable the overlay without inventing point geometry',()=>{
 const maps=JSON.parse(readFileSync('maps/manifest.json')).maps
 const routes=JSON.parse(readFileSync('maps/transit.json'))
 const on=['exit-zones','pmc','scav','shared','unknown','transit']
 for(const {key} of maps){
  const bundle=JSON.parse(readFileSync('maps/'+key+'.json'))
  bundle.transits=transitsFor(routes,key)
  const plan=planZones(bundle,on)
  assert.equal(plan.some(p=>p.mask===16),bundle.transits.some(t=>t.outline?.length>=3),key)
  assert(plan.every(p=>p.bottom<p.top&&area(p)>0&&p.polygon.every(r=>
   r.length>=4&&r[0][0]===r.at(-1)[0]&&r[0][1]===r.at(-1)[1])),key)
 }
})

test('zones: full mode catalogs join the correct pins and retain disjoint areas with repeated IDs',()=>{
 const read=key=>JSON.parse(readFileSync('maps/'+key+'.json'))
 const packets=read('manifest').maps.map(m=>read(m.key))
 for(const [mode,total,light] of [['regular',577,0],['pve',611,15],['pvp-season',599,15]]){
  const {tasks}=JSON.parse(gunzipSync(readFileSync('public/catalog/'+mode+'.pack')))
  let count=0,chain=0
  for(const b of packets){
   const marks=b.marksByMode?.[mode]??b.marks
   const index=indexQuestZones(tasks,b.data)
   for(const [key,rows] of index){
    const [task,id]=key.split('/')
    const pin=marks.find(p=>p.task===task&&p.objectives.includes(id))
    assert.ok(pin,mode+' '+b.data.key+' '+key)
    const plan=planZones({...b,marks},[],{tasks:[{...pin,objectives:[id]}]},undefined,index)
    assert.ok(plan.every(p=>p.mask===32&&p.focus&&area(p)>0))
    for(const z of rows){
     assert.equal(z.map,b.data.id)
     assert.ok(plan.some(p=>p.bottom>=z.bottom&&p.top<=z.top),z.id)
     count++
     if(pin.name.startsWith('逐光而行'))chain++
    }
   }
  }
  assert.deepEqual([count,chain],[total,light])
 }
 const task={id:'a',goals:[{id:'b',zones:[0,4].map(x=>({...rect(x,0,2,2),id:'same',map:'id'}))}]}
 const index=indexQuestZones([task],{key:'here',id:'id'})
 assert.equal(indexQuestZones([task],{key:'elsewhere',id:'other'}).size,0)
 assert.equal(questPieces([{task:'a',objectives:['b']}],[],'here',index).length,2)
})
