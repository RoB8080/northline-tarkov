import test from 'node:test'
import {geometry,stairHeight} from '../ui/geometry.ts'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {decodeRelief} from '../ui/relief.ts'
import {router} from '../ui/atlas.ts'
import {model} from '../ui/model.ts'
import {network} from '../ui/grid.ts'

const read=name=>JSON.parse(readFileSync('maps/'+name))
const lab=read('the-lab.json'), {data,cfg}=lab,geo=model(data)
const features=k=>data.features.filter(f=>f.kind===k)
test('Lab vector topology, independent floors, props and shafts',()=>{
 assert.equal(data.raster,undefined)
 const svg=readFileSync('overrides/TheLab.svg','utf8')
 assert.doesNotMatch(svg,/<(?:image|script|text|use)\b|href=|COLLIDER/i)
 for(const layer of ['Underground_Level','First_Floor','Second_Floor'])assert.ok(svg.includes('id="'+layer+'"'))
 assert.deepEqual([-1,1,2].map(l=>features('landmark').filter(f=>f.level===l).length),[47,124,90])
 assert.equal(data.terrain.landmarkRanges.length,261)
 assert.equal(features('void').filter(f=>f.level===2).length,30)
 const links=features('stairs')
 assert.deepEqual(['B1:1F','1F:2F'].map(c=>links.filter(f=>f.connect===c).length),[6,23])
 assert.equal(data.terrain.stairBodies?.length??0,0)
 assert.equal(links.filter(f=>f.parts?.length).length,29)
 const directions=JSON.parse(readFileSync('overrides/StairDirections.json','utf8'))
 for(const link of links){
  const flights=link.parts.filter(p=>p.low)
  assert.deepEqual(link.parts,directions['the-lab'][link.stairId].parts)
  assert.ok(flights.length>0)
  assert.equal(link.baseY,link.level<0?-4.05:.05)
  assert.equal(link.topY,link.level<0?.05:4.15)
 }
})
test('Lab world anchors use original coordinates on the elevation grid',()=>{
 const exits=lab.pois.filter(p=>p.exits),points=read('the-lab.loot.json').points
 assert.deepEqual([exits.length,lab.marks.length,points.filter(p=>p.type!=='loose').length,points.filter(p=>p.type==='loose').length],[7,20,286,472])
 for(const p of [...exits,...lab.marks,...points]){
  assert.equal(p.floor,geo.elevation(p))
  assert.equal(geo.byPoint([p.x,p.z])?.id,1)
 }
})
test('Lab B1 to 2F route uses both real storey transitions, walls stay blocked',()=>{
 const nav=network(data,geo,cfg)
 assert.equal(nav.stairLinks.length,29)
 for(const wall of features('walls')){
  const grid=nav.layer(1,wall.level)
  for(const [x,z] of wall.rings[0])assert.equal(grid.cost[grid.at(x,z)],0)
 }
 const start=lab.pois.find(p=>p.name==='lab vent'),goal=lab.marks.find(p=>p.name==='医疗隐私 - 6')
 const route=router(lab)(start,[goal])
 assert.equal(route.blocked.length,0)
 assert.deepEqual(route.direct.legs[0].edges.filter(e=>e.kind==='stairs').map(e=>e.line.map(p=>p[2])),[[-1,1],[1,2]])
})
test('Labyrinth has a connected vector route from spawn to every marked exit and task',()=>{
 const maze=read('the-labyrinth.json'), {data,cfg}=maze
 assert.equal(data.raster,undefined)
 assert.equal(data.features.filter(x=>x.kind==='landmark').length,15)
 const graph=network(data,model(data),cfg),floor=graph.layer(1,1)
 const at=p=>floor.nearest([p.x,p.z],1)
 const start=at(maze.spawn),targets=[...maze.marks,...maze.pois.filter(p=>p.exits)]
 const search=graph.search(start,at(targets[0]))
 for(const target of targets)assert.ok(search(at(target)),target.name)
})
test('Surveyed floors and walls meet; cutaway clips the walls and shafts of the active storey',()=>{
 for(const key of ['the-lab','reserve']){
  const {data}=read(key+'.json')
  const survey=data.features.filter(f=>f.baseY!=null)
  if(key==='reserve'){
   assert.equal(new Set(survey.filter(f=>f.kind==="floor").map(f=>f.bid)).size,40)
   assert.equal(survey.filter(f=>f.kind==='landmark').length,216)
   assert.equal(survey.filter(f=>f.kind==='shaft').length,32)
   assert.ok(data.features.some(f=>f.level===-1))
  }
  for(const f of survey.filter(f=>f.topY!=null&&f.kind!=="cover")){
   const next=survey.find(g=>g.bid===f.bid&&g.level===(f.level===-1?1:f.level+1))
   if(key==="reserve"){assert.ok(survey.some(g=>g.bid===f.bid&&Math.abs(g.baseY-f.topY)<.01));continue}
   assert.equal(next.baseY,f.topY)
   assert.ok(Math.abs(next.altitude-f.altitude-(f.topY-f.baseY))<1e-6)
  }
  const mesh=read(key+'.json').data.terrain,bin=readFileSync('maps/'+key+'.bin')
  assert.equal(mesh.cuts.length,survey.reduce((n,f)=>n+(f.kind==="walls"?f.profile?.filter(a=>a[5]-a[4]>1.12).length??0:0),0)+survey.filter(f=>f.topY!=null&&!f.parts?.length&&['walls','stairs','shaft'].includes(f.kind)).length)
  for(const [start,end,base,trim] of mesh.cuts){
   const edge=mesh.stairBodies?.find(row=>row[0]===start)?.[1]??end
   let top=base
   for(let i=start;i<edge;i++)top=Math.max(top,bin.readFloatLE(i*12+4))
   assert.ok([.95,1.12].some(cap=>Math.abs(top-trim-base-cap)<1e-5))
  }
 }
})

test('Sills rise exactly 68 cm above each surveyed deck and never enter full-wall cuts',()=>{
 for(const [key,expected] of [['the-lab',230],['reserve',1513],['the-labyrinth',0]]){
  const {features}=read(key+'.json').data
  const rows=[]
  const mesh=geometry(features,row=>rows.push(row))
  const positions=mesh.getAttribute('position')
  const sills=rows.filter(row=>['half_wall','low_wall'].includes(features[row.index].kind))
  assert.equal(sills.length,expected)
  for(const {index,start,count} of sills){
   const item=features[index]
   assert.equal(item.extrudeM,.68)
   assert.equal(item.topY,undefined)
   const heights=Array.from({length:count},(_,i)=>positions.getY(start+i))
   if(item.profile){assert.ok(item.profile.every(a=>a[5]-a[4]<=.681));continue}
   assert.ok(Math.abs(Math.min(...heights)-item.baseY)<1e-5)
   assert.ok(Math.abs(Math.max(...heights)-item.baseY-.68)<1e-5)
   assert.ok(!mesh.userData.terrain.cuts?.some(([a,b])=>a<start+count&&b>start))
  }
  mesh.dispose()
 }
})

for(const [key,sills,objects,flights,sites,sheets] of [
 ['factory',233,108,26,1,4],['customs',1418,239,28,77,95]
])test(key+' V2 plates, concrete sills, measured connections and locked rooms',()=>{
 const {data}=read(key+'.json')
 const survey=data.features.filter(f=>f.tower)
 assert.equal(new Set(survey.map(f=>f.tower)).size,sites)
 const levels=new Map(survey.filter(f=>f.kind==='floor').map(f=>[f.tower+'/'+f.level,f.baseY]))
 assert.equal(levels.size,sheets)
 // Open-sided shelters stand directly on terrain without a separate floor slab.
 if(key==='customs'){
  const bytes=gunzipSync(readFileSync('maps/customs.relief.bin'))
  const {buildings}=decodeRelief(Uint8Array.from(bytes).buffer).m.building_sections
  for(const b of buildings.filter(b=>b.shelter_source))for(const l of b.levels)
   levels.set(b.building_id+'/'+l.ordinal,l.floor_y)
  assert.equal(levels.size,108)
 }
 assert.equal(survey.filter(f=>f.kind==='landmark').length,objects)
 assert.equal(survey.filter(f=>f.connect).length,flights)
 assert.ok(survey.every(f=>!['walking','candidate','unknown'].includes(f.kind)))
 for(const f of survey.filter(f=>f.kind!=='extent')){
  if(key==='customs'){
   if(f.kind==='cover')assert.ok(f.triangles.length&&f.topY>=f.baseY)
   else assert.ok(levels.has(f.tower+'/'+f.level)&&Number.isFinite(f.baseY),f.tower)
   continue
  }
  assert.equal(f.baseY,levels.get(f.tower+'/'+f.level))
  if(f.topY!=null)assert.equal(f.topY,levels.get(f.tower+'/'+f.upperLevel))
 }
 const rows=[],mesh=geometry(data.features,r=>rows.push(r))
 const attr=mesh.getAttribute('position'),colors=mesh.getAttribute('tint')
 let palette,seen=0,locks=0
 for(const {index,start,count} of rows){
  const f=data.features[index]
  assert.ok(!f.navOnly)
  if(f.kind==='locked'&&['dorm2','dorm3'].includes(f.tower)){
   locks++
   assert.ok(Math.abs(attr.getY(start)-f.baseY-.025)<1e-5)
  }
  if(!f.tower||!['walls','half_wall','low_wall'].includes(f.kind))continue
  let min=Infinity,max=-Infinity
  const tints=new Set()
  for(let k=start;k<start+count;k++){
   min=Math.min(min,attr.getY(k));max=Math.max(max,attr.getY(k))
   tints.add([colors.getX(k),colors.getY(k),colors.getZ(k)].join('/'))
  }
  if(['half_wall','low_wall'].includes(f.kind)){
   seen++
   if(!f.profile)assert.ok(Math.abs(max-min-.68)<1e-5)
   else assert.ok(f.profile.every(a=>a[5]-a[4]<=.681))
  }
  if(f.profile){
   assert.ok(Math.abs(min-Math.min(...f.profile.map(a=>a[4])))<1e-4)
   assert.ok(Math.abs(max-Math.max(...f.profile.map(a=>a[5])))<1e-4)
  }else assert.ok(Math.abs(min-f.baseY)<1e-5)
  palette??=tints
  assert.deepEqual(tints,palette)
 }
 assert.equal(seen,sills)
 if(key==='customs')assert.equal(locks,20)
 mesh.dispose()
})

test('Factory shares day/night geometry and routes through all three storey changes',()=>{
 assert.deepEqual(read('factory.json').data.features,read('night-factory.json').data.features)
 const bundle=read('factory.json'),{data,cfg}=bundle
 const g=model(data),nav=network(data,g,cfg)
 assert.equal(nav.stairLinks.length,26)
 const exit=name=>bundle.pois.find(p=>p.name===name)
 const solve=router(bundle)
 for(const name of ['camera bunker door','factory secret ark']){
  const result=solve(exit(name),[exit('office window')])
  assert.equal(result.blocked.length,0)
  assert.deepEqual(result.direct.legs[0].edges.filter(e=>e.kind==='stairs').map(e=>e.line.map(p=>p[2])),[[-1,1],[1,2],[2,3]])
 }
 assert.equal(g.height(3,17.83,39.89),8.14)
 assert.equal(g.height(-1,48,-29),-2.63)
})

test('Unique survey stairs render only measured parts, preserve endpoints and flat landings',()=>{
 const ids=new Set()
 const counts={collider:0,navmesh_fallback:0}
 const definitions=JSON.parse(readFileSync('overrides/StairDirections.json','utf8'))
 let flights=0,landings=0,wells=0
 for(const key of ['factory','customs','interchange','reserve','shoreline','the-lab','ground-zero','streets-of-tarkov']){
  const {features,terrain}=read(key+'.json').data
  const rows=[]
  const g=geometry(features,row=>rows.push(row)),pos=g.getAttribute('position')
  let batch=0
  for(const {index,start,count,style} of rows){
   const f=features[index]
   if(!f.stairId)continue
   if(key==='customs'&&f.stairId==='oldgas-01'){assert.equal(f.parts.length,4);batch+=f.parts.filter(p=>p.low).length;continue}
   const source=definitions[key][f.stairId]
   assert.equal(f.stairSource,source.source)
   assert.deepEqual(f.parts,source.parts)
   counts[f.stairSource]++
   const keyId=key+'/'+f.stairId
   assert.ok(!ids.has(keyId));ids.add(keyId)
   if(!f.parts.length){
    assert.ok(terrain.stairBodies.some(b=>b[0]===start));wells++;continue
   }
   assert.equal(style,'stair-parts')
   const vertices=new Set()
   const vertex=(x,y,z)=>[x,y,z].map(n=>Math.round(Math.fround(n)*1000)).join(',')
   for(let i=start;i<start+count;i++)vertices.add(vertex(-pos.getX(i),pos.getY(i),pos.getZ(i)))
   for(const p of f.parts){
    if(p.low){
     flights++
     assert.equal(stairHeight(p,p.low),p.low[2])
     assert.ok(Math.abs(stairHeight(p,p.high)-p.high[2])<1e-6)
     const [a,b]=terrain.flightRanges[batch++]
     assert.ok(a>=start&&b>a&&b<=start+count)
    }else landings++
    for(const rings of p.paths){

     for(const ring of rings)for(const point of ring){
      const expected=stairHeight(p,point)+f.baseY-f.altitude
      assert.ok(vertices.has(vertex(point[0],expected,point[1])),keyId)
     }

    }
   }

  }
  assert.equal(terrain.flightRanges.length,batch)
 }
 assert.deepEqual([ids.size,flights,landings,wells],[210,440,206,8])
 assert.deepEqual(counts,{collider:153,navmesh_fallback:57})
})

test('All 14 shared spiral seams have one surveyed height across their full width',()=>{
 const parts=read('ground-zero.json').data.features.find(f=>f.stairId==='gz-19').parts
 assert.equal(parts.length,15)
 for(let i=1;i<parts.length;i++){
  const a=parts[i-1],b=parts[i]
  const shared=a.paths.flat(2).filter(p=>b.paths.flat(2).some(q=>p[0]===q[0]&&p[1]===q[1]))
  assert.equal(shared.length,2)
  for(const p of shared){
   assert.equal(stairHeight(a,p),a.high[2])
   assert.equal(stairHeight(b,p),a.high[2])
  }
 }
})

// Area in XZ is unchanged by per-storey clipping. Vertical risers contribute zero.
function capArea(g,start=0,count=g.attributes.position.count){
 const p=g.attributes.position
 let area=0
 for(let i=start;i<start+count;i+=3){
  const x=p.getX(i),z=p.getZ(i)
  area+=Math.abs((p.getX(i+1)-x)*(p.getZ(i+2)-z)-(p.getZ(i+1)-z)*(p.getX(i+2)-x))/2
 }
 return area
}
function profiled(rings,kind='walls'){
 return {kind,group:'test',tower:'room',level:1,bid:1,baseY:0,rings,
  profile:rings.flatMap(r=>r.slice(1).map(([x,z],i)=>[...r[i],x,z,0,kind==='walls'?3:kind==='mid_wall'?1.4:.68]))}
}
test('profiled 38–70 cm walls fill the exact footprint, including corners and inner holes',()=>{
 for(const w of [.38,.54,.70])for(const kind of ['walls','low_wall','mid_wall']){
  const outer=[[0,0],[6,0],[6,4],[0,4],[0,0]]
  const inner=[[w,w],[w,4-w],[6-w,4-w],[6-w,w],[w,w]]
  const g=geometry([profiled([outer,inner],kind)])
  assert.ok(Math.abs(capArea(g)-(24-(6-2*w)*(4-2*w)))<.00001)
  const p=g.attributes.position
  for(let i=0;i<p.count;i+=3){
   const tint=g.attributes.tint
   for(const channel of ['getX','getY','getZ']){
    assert.equal(tint[channel](i),tint[channel](i+1))
    assert.equal(tint[channel](i),tint[channel](i+2))
   }
   const x=[0,1,2].reduce((n,j)=>n+p.getX(i+j),0)/-3,z=[0,1,2].reduce((n,j)=>n+p.getZ(i+j),0)/3
   assert.ok(x<=w+1e-6||x>=6-w-1e-6||z<=w+1e-6||z>=4-w-1e-6)
  }
  g.dispose()
 }
})
test('local height transitions retain the boundary runs and meet after cutaway',()=>{
 const f=profiled([[[0,0],[2,0],[4,0],[4,.5],[2,.5],[0,.5],[0,0]]])
 for(const i of [1,2,3])f.profile[i][5]=4
 const g=geometry([f]),p=g.attributes.position,t=g.userData.terrain
 assert.equal(capArea(g),2)
 const trim=new Float32Array(p.count)
 for(const [s,e,base,d] of t.cuts)for(let i=s;i<e;i++)if(p.getY(i)>base+.05)trim[i]=d
 for(const span of t.capTrims??[])for(let i=1;i<span.length;i++)trim[span[0]+i-1]=span[i]/1000
 for(let i=0;i<p.count;i++)if(p.getY(i)>0)assert.ok(Math.abs(p.getY(i)-trim[i]-1.12)<1e-5)
 for(const [x,z,u,v,,h] of f.profile){
  let found=false
  for(let i=0;i<p.count;i+=3){
   const tri=[i,i+1,i+2]
   const at=(x,z)=>tri.some(j=>p.getX(j)===-x&&p.getZ(j)===z&&p.getY(j)===h)
   if(at(x,z)&&at(u,v)&&tri.every(j=>p.getY(j)>0))found=true
  }
  assert.ok(found,'missing measured edge '+[x,z,u,v,h])
 }
 g.dispose()
})
test('a shared wall spanning two buildings emits one cap, assigned to both owners',()=>{
 const f=profiled([[[0,0],[1,0],[2,0],[2,.5],[1,.5],[0,.5],[0,0]]])
 const parts=[0,1].map(i=>({...f,bid:i+1,tower:'room'+i,profileSamples:null,
  profile:f.profile.filter(([x,,u])=>Math.min(x,u)===0?!i:!!i)}))
 parts[1].profile=parts[1].profile.map(r=>[...r.slice(0,4),12,15])
 const rows=[],g=geometry(parts,row=>rows.push(row))
 assert.ok(Math.abs(capArea(g)-1)<1e-6)
 for(const r of rows){
  assert.ok(capArea(g,r.start,r.count)>0)
  for(let j=r.start;j<r.start+r.count;j++){
   const h=g.attributes.position.getY(j)
   assert.ok(h>=r.index*12&&h<=r.index*12+3)
  }
 }
 g.dispose()
})
test('shared cap seams cannot be pulled below their own storey by adjacent cuts',()=>{
 const walls=read('ground-zero.json').data.features.filter(f=>f.profile&&f.profileSamples===null)
 assert.ok(walls.length)
 const rows=[],g=geometry(walls,row=>rows.push(row)),pos=g.attributes.position
 const trim=new Float32Array(pos.count)
 for(const [start,...mm] of g.userData.terrain.capTrims??[])mm.forEach((v,i)=>trim[start+i]=v/1000)
 for(const {index,start,count} of rows){
  const lo=Math.min(...walls[index].profile.map(r=>r[4]))
  for(let i=start;i<start+count;i++)assert.ok(pos.getY(i)-trim[i]>=lo-.001)
 }
 g.dispose()
})
test('both Customs dorms have full cap coverage across all five floors',()=>{
 const {features}=read('customs.json').data
 const walls=features.filter(f=>f.profile&&['dorm2','dorm3'].includes(f.tower))
 const rows=[],g=geometry(walls,row=>rows.push(row)),levels=new Set()
 for(const {index,start,count} of rows){
  const f=walls[index]
  levels.add(f.tower+'/'+f.level)
  const p=g.attributes.position,edges=new Set()
  const point=(x,z,h)=>[x,z,h].map(Math.fround).join(',')
  const edge=(a,b)=>a<b?a+'|'+b:b+'|'+a
  for(let j=start;j<start+count;j+=3){
   if(!capArea(g,j,3))continue
   const tri=[j,j+1,j+2].map(v=>point(-p.getX(v),p.getZ(v),p.getY(v)))
   tri.forEach((a,i)=>edges.add(edge(a,tri[(i+1)%3])))
  }
  for(const [x,z,u,v,,h] of f.profile){
   assert.ok(edges.has(edge(point(x,z,h),point(u,v,h))),f.tower+' missing cap boundary '+[x,z,u,v,h])
  }
  const area=f.rings.reduce((total,r,j)=>total+(j?-1:1)*Math.abs(r.slice(1).reduce((s,[x,z],i)=>s+Math.fround(r[i][0])*Math.fround(z)-Math.fround(r[i][1])*Math.fround(x),0))/2,0)
  assert.ok(Math.abs(capArea(g,start,count)-area)<.00025,f.tower+'/'+index)
 }
 assert.equal(levels.size,5)
 g.dispose()
})
