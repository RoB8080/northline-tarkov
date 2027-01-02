import test from 'node:test'
import {Matrix4,DataUtils,Vector4} from 'three'
import {appendRim,scanRim,screenRim,rows} from '../ui/v3/zone-rim.mjs'
import {drape,zoneSupport} from '../ui/v3/support.mjs'
import {transitsFor} from '../ui/transit.ts'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {playLayers} from '../ui/v3/play.mjs'
import {indexQuestZones,exitPieces,questPieces,planZones,sides} from '../ui/zones.ts'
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
 const u={zoneData:{},zoneSize:{},zoneGrid:{value:{set(){}}}},layer=zoneLayer(u)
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
 for(const [mode,total,light] of [['regular',615,15],['pve',615,15],['pvp-season',603,15]]){
  const {tasks}=JSON.parse(gunzipSync(readFileSync('public/catalog/'+mode+'.pack')))
  const unlisted=tasks.flatMap(t=>t.goals.flatMap(g=>g.zones??[])).filter(z=>!packets.some(b=>b.data.id===z.map))
  assert.equal(unlisted.length,12)
  assert.ok(unlisted.every(z=>z.map==='6a294a5b5eb5f9a1700417b7'))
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

const tactical=(pois,risks,on=[],target,only)=>planZones(
 {data:{key:'here'},pois,marks:[]},on,target,only,undefined,risks)
const danger=(group,x,z,w,h,lo=0,hi=3)=>({...rect(x,z,w,h,'',lo,hi),group})
test('tactical zones: one Boolean partition across separate icons, sniper and faction filters',()=>{
 const a=rect(0,0,8,5),b=rect(2,0,8,5,'scav')
 const exit={type:'extract',exits:[a]},scav={type:'extract',exits:[b]}
 const risks=[danger('SniperFiringZone',4,0,8,5)]
 const on=['pmc','scav','exit-zones']
 const ps=tactical([exit,scav],risks,on,{exit})
 assert.equal(sum(ps),60)
 assert.deepEqual(ps.map(p=>[p.mask,p.focusMask,area(p)]).sort((a,b)=>a[0]-b[0]),
  [[1,1,10],[3,1,10],[128,0,10],[130,0,10],[131,1,20]])
 const dual={type:'extract',exits:[a,b]}
 const pin=tactical([dual],risks,both,{exit:dual},a)
 assert.equal(sum(pin.filter(p=>p.mask===(sides.pmc|sides.sniper))),20)
 assert(!pin.some(p=>p.mask&sides.scav))
 assert.equal(tactical([dual],risks,['hide-sniper']).length,0)
 assert.deepEqual(tactical([dual],risks).map(p=>p.mask),[128])
})
test('tactical zones: task and mine overlap only in their common vertical slab',()=>{
 const task={task:'m',objectives:['q'],zones:[rect(0,0,10,10,'',1,4)]}
 const risks=[danger('Minefield',5,0,10,10,0,2)]
 const ps=tactical([],risks,[],{tasks:[task]})
 const at=y=>ps.filter(p=>p.bottom<=y&&p.top>y)
 assert.equal(sum(at(.5)),100)
 assert.equal(sum(at(1.5)),150)
 assert.equal(sum(at(3)),100)
 const common=ps.find(p=>p.mask===(sides.quest|sides.mine))
 assert.deepEqual([area(common),common.bottom,common.top,common.focusMask],[50,1,2,sides.quest])
 assert.deepEqual(tactical([],risks,['hide-mine'],{tasks:[task]}).map(p=>p.mask),[32])
 assert.equal(tactical([],risks,['hide-sniper']).length,1)
 assert.equal(tactical([],risks,[],{tasks:[{...task,zones:[]} ]})[0].mask,64)
})
test('tactical zones: native box envelope uses eight corners and keeps directional mines as points',()=>{
 const corners=[[0,1,0],[2,1,0],[0,1,2],[2,1,2],[.5,4,.5],[2.5,4,.5],[.5,4,2.5],[2.5,4,2.5]]
 const {hazards,mines}=playLayers({spawns:[],hazards:[
  {kind:'Minefield',boxes:[corners]},{kind:'MineDirectional',pos:[1,0,1]}]})
 assert.deepEqual(mines,[[1,0,1]])
 assert.deepEqual(hazards.map(p=>[p.bottom,p.top,p.outline.length]),[[1,4,6]])
 assert.equal(sum(tactical([],hazards)),6)
})

test('tactical zones: reusing a scene cannot leak cached geometry across independent danger toggles',()=>{
 const risks=[danger('SniperFiringZone',1,0,2,4),danger('Minefield',20,0,3,4),
  danger('Minefield',40,0,4,4),danger('SniperFiringZone',50,0,5,4)]
 for(const [flags,expected] of [[[],56],[['hide-sniper'],28],[['hide-mine'],28],
   [['hide-mine','hide-sniper'],0],[[],56]]){
  const actual=tactical([],risks,flags)
  assert.equal(sum(actual),expected)
  assert.deepEqual(actual,tactical([],risks.slice(),flags))
 }
})
test('tactical zones: spatial lookup preserves a focused task + mine cell and does not visit remote contours',()=>{
 let grid
 const u={zoneData:{},zoneSize:{},zoneGrid:{value:{set(...v){grid=v}}}}
 const layer=zoneLayer(u),task={task:'m',objectives:['q'],zones:[rect(0,0,8,8)]}
 const ps=tactical([],[danger('Minefield',3,0,8,8),danger('SniperFiringZone',512,512,4,4)],[],{tasks:[task]})
 layer.sync(ps,'',[])
 const [x,z,sx,sz]=grid,data=u.zoneData.value.image.data
 const loc=4*(u.zoneSize.value+32*Math.floor((4-z)*sz)+Math.floor((4-x)*sx))
 const masks=[]
 for(let j=data[loc];j<data[loc+1];j++)masks.push(data[4*data[4*j]+6])
 assert.ok(masks.includes((32<<8)|96))
 assert.ok(!masks.includes(-128))
 layer.dispose()
})

test('tactical zones: exact rim includes the implicit closing edge and both sides of a concave notch',()=>{
 const data=[1,2,3,4],rim=new Vector4()
 appendRim(data,[[0,0],[8,0],[8,8],[5,8],[5,3],[2,3],[2,8],[0,8]],rim)
 assert.deepEqual(rim.toArray(),[1,0,rows/8,8])
 function hits(z){
  const j=4*(rim.x+Math.floor(z*rim.z)),xs=[]
  for(let i=data[j];i<data[j+1];i++){
   const [x,y,X,Y]=data.slice(4*i,4*i+4)
   if((z>y)!==(z>Y))xs.push(x+(X-x)*(z-y)/(Y-y))
  }
  return xs.sort((a,b)=>a-b)
 }
 assert.deepEqual(hits(1),[0,8])
 assert.deepEqual(hits(4),[0,2,5,8])
})

const segments=loop=>loop.flatMap((a,i)=>[...a,...loop[(i+1)%loop.length]])
test('tactical zones: projected gold line has even crossings at the horizon, with no stale rows on resize',()=>{
 const lines=Array.from({length:8},()=>[]),vp=new Matrix4()
 const loop=segments([[-1,-1,0],[1,-1,0],[1,1,0],[.5,1,0],[.5,0,0],[0,0,0],[0,1,0],[-1,1,0]])
 scanRim(loop,vp,8,8,lines)
 assert.deepEqual(lines[0],[0,8])
 assert.deepEqual(lines[7],[0,4,6,8])
 const u={zoneScreen:{}},cache=screenRim(u,loop)
 const camera={projectionMatrix:vp,matrixWorldInverse:new Matrix4()}
 cache.update(camera,8,8)
 const tex=u.zoneScreen.value,v=tex.version
 cache.update(camera,8,8)
 assert.equal(tex.version,v)
 cache.update(camera,12,12)
 assert.equal(u.zoneScreen.value.image.height,12)
 cache.dispose()
 vp.elements[15]=0;vp.elements[11]=1
 scanRim(segments([[-1,-1,1],[1,-1,1],[1,1,-.5],[-1,1,-.5]]),vp,8,8,lines)
 assert(lines.every(a=>a.length===2&&a.every(Number.isFinite)))
})

test('tactical zones: cache bridge and native ground independently, preserving missing ground',()=>{
 let calls=0
 const land={bounds:{minX:0,minZ:0,maxX:2,maxZ:1},surface:x=>{calls++;return x<1?-1:null}}
 const layer=zoneSupport(land,{deck:()=>6},0)
 layer.sync([])
 assert.equal(calls,0)
 const volume=[{polygon:[[[0,0],[1,0],[1,1]]]}]
 layer.sync(volume);layer.sync(volume.slice())
 assert.equal(calls,2)
 assert.deepEqual(Array.from(layer.tex.image.data,n=>DataUtils.fromHalfFloat(n)),[-1,6,-4096,6])
 layer.dispose()
})

test('tactical zones: mesh streets fill sparse queries from the lowest paving, never an isolated bridge',()=>{
 const bin=new ArrayBuffer(42)
 new Float32Array(bin,0,9).set([0,0,0,2,0,0,0,0,2])
 new Uint16Array(bin,36,3).set([0,1,2])
 const scene={prototypes:[{position_offset:0,index_offset:36,index_count:3,vertex_count:3}],
  instances:[['bridge',10],['road',3],['pavement',3.2]].map(([category,y])=>({
   category,matrix:new Matrix4().makeTranslation(0,y,0).toArray(),prototype_id:0}))}
 const land={bounds:{minX:0,minZ:0,maxX:1,maxZ:1},surface:()=>null,queryOnly:true}
 function sample(){
  const layer=zoneSupport(land,drape(scene,bin,land),0)
  layer.sync([{polygon:[[[0,0],[1,0],[1,1]]]}])
  const heights=Array.from(layer.tex.image.data,n=>DataUtils.fromHalfFloat(n))
  layer.dispose()
  return heights
 }
 assert.deepEqual(sample(),[3,10])
 scene.instances.length=1
 assert.deepEqual(sample(),[-4096,10])
})

test('tactical zones: missing legacy Y preserves a real top of zero',()=>{
 const {hazards}=playLayers({spawns:[],hazards:[
  {kind:'Minefield',rings:[[[0,0],[2,0],[2,2],[0,2]]]},
  {kind:'SniperFiringZone',outline:rect(5,0,1,1).outline,bottom:-2,top:0},
  {kind:'Minefield',outline:rect(7,0,1,1).outline,top:0}]})
 const parts=tactical([],hazards)
 assert.deepEqual(parts.map(p=>[p.bottom,p.top]),[[-4096,4096],[-2,0],[-4096,0]])
})

test('tactical zones: a volume split by another Y slab never jumps from the ground to an overpass',()=>{
 const ps=tactical([],[danger('Minefield',0,0,10,10,0,9),danger('SniperFiringZone',4,4,3,3,1,3)])
 const upper=ps.find(p=>p.bottom===3)
 assert.equal(upper.top,9)
 assert.equal(upper.supportBottom,0)
})
