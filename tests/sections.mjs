import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {Slicer,sitesOf,matchLevel,undergroundCuts,cutRegion,clipGroundStoreys} from '../ui/sections.ts'
import {obstacles} from '../ui/support.ts'
import {cameraAim} from '../ui/camera-plane.ts'
const read=k=>JSON.parse(fs.readFileSync('maps/'+k+'.json'))
const footprint=[[0,0],[10,0],[10,10],[0,10],[0,0]]
const levels=[-2,-1,1,2].map((ordinal,i)=>({ordinal,label:String(ordinal),floor_y:(i-2)*3,ceiling_y:(i-1)*3,footprint}))
const meta={buildings:[{building_id:'wing',levels}],surfaces:[{id:'roof',building_id:'wing',bottom_y:6,top_y:7,is_cap:true,footprint}]}
const sites=sitesOf({features:[]},meta),site=sites[0]
const point=(x,range=80)=>({x,z:5,range})
test('16 compiled entrances each expose independently surveyed rooms',()=>{
 const maps=read('manifest').maps
 assert.equal(maps.length,16)
 for(const {key} of maps){
  const b=sitesOf(read(key).data)
  assert.ok(b.length,key)
  for(const s of b)assert.ok(s.levels.every(l=>l.ordinal!==0&&l.ceiling_y>l.floor_y),s.key)
 }
})
test('Free focus requires a continuous dwell, and releases only beyond the outer rim',()=>{
 const s=new Slicer(sites)
 s.free(point(-4,210),0);assert.equal(s.pending,0)
 s.free(point(-4),1);s.free(point(-5),100);s.free(point(-4),110)
 s.free(point(-4),289);assert.equal(s.active,undefined)
 s.free(point(-4),290);assert.equal(s.active,site)
 s.free(point(-8),400);assert.equal(s.active,site)
 s.free(point(-8.1),420);assert.equal(s.cuts.size,0)
})
test('Locked basement stays cut at a distance and skips ordinal zero',()=>{
 const s=new Slicer(sites)
 s.lock(site);s.step(-1);s.step(-1);s.free(point(80,350),400)
 assert.equal(s.cuts.get(1),-2)
 s.step(1);s.step(1);assert.equal(s.cuts.get(1),1)
 s.lock();assert.equal(s.cuts.size,0)
})
test('Door approach, adjustable radius and manual override expiry',()=>{
 const s=new Slicer(sites),follow=(x,r)=>s.follow({...point(x),y:.2},r)
 follow(-21);assert.equal(s.cuts.size,0)
 follow(-20);assert.equal(s.cuts.get(1),1)
 s.choose(2);follow(-12);assert.equal(s.cuts.get(1),2)
 follow(-11);assert.equal(s.cuts.get(1),1)
 follow(-25,25);assert.equal(s.cuts.get(1),1)
 s.choose(-1);s.reset();follow(-20);assert.equal(s.cuts.get(1),1)
})
test('Altitude hysteresis brackets both sides by 40 cm',()=>{
 assert.equal(matchLevel(site,3.39,1),1)
 assert.equal(matchLevel(site,3.41,1),2)
 assert.equal(matchLevel(site,2.61,2),2)
 assert.equal(matchLevel(site,2.59,2),1)
 assert.equal(matchLevel(site,-.41,1),-1)
})
test('Shoreline skybridge opens both wings at their own second deck, leaves admin closed',()=>{
 const relief=decodeRelief(Uint8Array.from(gunzipSync(fs.readFileSync('maps/shoreline.relief.bin'))).buffer)
 const s=new Slicer(sitesOf(read('shoreline').data,relief.m.building_sections))
 assert.equal(s.sites.find(b=>b.id===88).key,'link')
 s.follow({x:-251.5,z:-90,y:-.75})
 assert.deepEqual([...s.cuts].sort(),[[1,2],[2,2],[88,1]])
 s.preferred=1
 s.follow({x:-251.5,z:-90,y:-.75})
 s.choose(1);assert.deepEqual([...s.cuts].sort(),[[1,1],[2,2],[88,1]])
})
test('underground clipping hides whole ground skins across mask edges without removing B1 or changing focus',()=>{
 const above={...site,id:2,key:'surface',levels:site.levels.filter(l=>l.ordinal>0)}
 const remote={...above,id:3,levels:[{ordinal:1,footprint:footprint.map(([x,z])=>[x+50,z])}]}
 const cut=new Float32Array([99,-2,99,99])
 const mask=(x,z)=>x>=4&&x<=6&&z<1
 clipGroundStoreys([site,above,remote],cut,mask)
 assert.deepEqual([...cut],[99,-2,-1,99])
 cut.fill(99)
 clipGroundStoreys([site,above,remote],cut,mask)
 assert.deepEqual([...cut],[99,-1,-1,99])
 const mesh=obstacles({skirts:[['wing',0,-8,[[[0,0],[10,0]]]],['surface',0,-8,[[[10,0],[10,10]]]]],solids:[]},()=>0,[site,above])
 const tags=mesh.getAttribute('section')
 for(let i=0;i<mesh.index.count;i++){
  const v=mesh.index.getX(i)
  assert.equal(tags.getX(v),i<6?1:2)
  assert.equal(tags.getY(v),1)
 }
 mesh.dispose()
})
test('Section-only B2 buildings and solid caps are associated by building_id',()=>{
 assert.deepEqual(site.levels.map(l=>l.ordinal),[-2,-1,1,2])
 const mesh=obstacles({building_sections:meta,skirts:[],solids:[]},()=>0,sites)
 const tag=mesh.getAttribute('section')
 assert.ok(tag.count>0)
 for(let i=0;i<tag.count;i++){assert.equal(tag.getX(i),1);assert.equal(tag.getY(i),99)}
 mesh.dispose()
})
import {gunzipSync} from 'node:zlib'
import {decodeRelief} from '../ui/relief.ts'
for(const [k,n,total,count,limit] of [['woods',119,124,192,48],['lighthouse',105,140,391,57],['customs',77,108,463,70],['ground-zero',37,55,911,220],['reserve',40,64,693,82],['interchange',80,83,1215,251],['shoreline',125,157,381,63],['streets-of-tarkov',123,201,1169,107]]){
 test(k+' section v2 ownership, wall profiles, floor numbering and cover edge bounds',()=>{
  const r=decodeRelief(Uint8Array.from(gunzipSync(fs.readFileSync('maps/'+k+'.relief.bin'))).buffer)
  const {buildings}=r.m.building_sections
  assert.equal(buildings.length,n)
  const levels=buildings.flatMap(b=>b.levels)
  assert.equal(levels.length,total)
  assert.ok(levels.every(l=>l.ordinal!==0&&l.floor_y<l.ceiling_y&&l.sheet))
  if(k==='customs')assert.equal(levels.find(l=>l.sheet.endsWith('/boiler_shelter_B1.svg')).ordinal,-2)
  else if(k==='ground-zero'||k==='streets-of-tarkov')assert.equal(r.cells.length,0)
  if(k==='shoreline'||k==='streets-of-tarkov')assert.equal(r.m.props.colors.filter(([kind])=>kind==='vehicle').length,k==='shoreline'?65:386)
  const features=read(k).data.features
  if(k==='streets-of-tarkov'){
   const slicer=new Slicer(sitesOf({features},r.m.building_sections))
   const aim={x:183.33,z:121.23,range:35}
   for(const t of [0,180])slicer.free({...aim,x:188,z:109},t)
   assert.equal(slicer.active.key,'med')
   slicer.free(aim,200);assert.equal(slicer.active.key,'med')
   slicer.free(aim,381);assert.equal(slicer.active.key,'auto_7f9dcf27fc69')
   assert.equal(slicer.cuts.size,1)
  }
  if(['woods','lighthouse','customs'].includes(k)){
   const sites=sitesOf({features},r.m.building_sections)
   const cuts=sites.filter(s=>s.cut)
   assert.equal(cuts.length,k==='woods'?5:k==='lighthouse'?4:6)
   for(const b of cuts){
    const y=b.levels.find(l=>l.ordinal===-1).floor_y
    assert.deepEqual(cutRegion(b,-1),{terrain:y,rocks:y,polygons:b.cut.footprint})
    assert.equal(cutRegion(b,1),undefined)
   }
   if(k==='lighthouse'){
    assert.ok(features.some(f=>f.tower==='chalet'&&f.level===-1&&f.upperLevel===1&&f.parts?.length===1))
    assert.equal(r.m.surface_spans.find(a=>a[2]==='tilted_shell')[1],1360)
    assert.equal(r.m.surface_spans.find(a=>a[2]==='open_frame')[1],344)
   }
   if(k==='customs'){
    assert.equal(r.m.surface_spans.filter(a=>a[2]==='raised_deck').length,146)
    assert.equal(r.m.props.colors.filter(a=>a[0]==='tank').length,69)
   }
  }
  const covers=features.filter(f=>f.kind==='cover')
  if(k==='reserve'){
   const sites=sitesOf({features},r.m.building_sections,r.m.subsurface)
   const hangar=sites.find(s=>s.key==='auto_e20c25208e93')
   const lids=covers.filter(c=>c.bid===hangar.id&&c.feature!=='portal_leaf')
   const doors=covers.filter(c=>c.bid===hangar.id&&c.feature==='portal_leaf')
   assert.equal(doors.length,24)
   assert.ok(doors.every(d=>d.level===-1&&d.state==='unknown'))
   assert.deepEqual(['vault','portal_frame','gate'].map(kind=>lids.filter(c=>c.group==='Cover/'+kind).length),[4,1,8])
   assert.ok(hangar.terrainCut.length)
   assert.deepEqual(hangar.levels.map(l=>l.label),['south-001','south-003','south-004','south-006','B1'])
   assert.equal(hangar.levels.find(l=>l.sheet==='south-006').floor_y,-12.2506)
   const slicer=new Slicer(sites)
   slicer.lock(hangar)
   assert.equal(slicer.cuts.size,0)
   slicer.step(-1)
   assert.deepEqual(undergroundCuts(hangar,slicer.cuts.get(hangar.id)).map(l=>l.sheet),['south-001','south-003','south-004','south-006'])
   for(const l of hangar.levels){
    slicer.choose(l.ordinal)
    assert.ok(lids.every(f=>f.level>slicer.cuts.get(hangar.id)&&f.level<=1))
   }
   slicer.reset()
   assert.equal(slicer.cuts.size,0)
  }
  const index=new Map(covers.map(c=>[c.surfaceIndex,c]))
  const expectedShelters={customs:13,woods:28,interchange:11,lighthouse:13,shoreline:37}[k]
  if(expectedShelters){
   const shelters=buildings.filter(b=>b.shelter_source)
   assert.equal(shelters.length,expectedShelters)
   for(const b of shelters){
    assert.equal(b.cover_indices.length,1)
    assert.ok(index.get(b.cover_indices[0]).triangles.length>0)
    assert.ok(features.some(f=>f.tower===b.building_id&&['walls','mid_wall','low_wall'].includes(f.kind)))
   }
  }
  assert.equal(index.size,count)
  assert.equal(covers.length,count)
  for(const b of buildings)for(const i of b.cover_indices)assert.equal(index.get(i).tower,b.building_id)
  for(const f of covers)for(const tri of f.triangles){
   assert.equal(tri.length,3)
   tri.forEach((p,i)=>{
    const delta=p.map((x,j)=>x-tri[(i+1)%3][j])
    if(f.feature==='facade'){
     assert.ok(p[1]>=f.playable_top_y-.05&&p[1]<=f.topY+.05&&Math.abs(delta[1])<400)
     delta[1]=0 // measured vertical LOD panels may span the full tower
    }
    assert.ok(Math.hypot(...delta)<limit)
   })
  }
  const profiles=features.flatMap(f=>f.profile??[])
  assert.ok(profiles.length>1000&&profiles.every(a=>a.every(Number.isFinite)&&a[5]>a[4]))
 })
}

test('Shoreline free cut links the skybridge and both adjoining 2F levels across different ordinals',()=>{
 const m=decodeRelief(Uint8Array.from(gunzipSync(fs.readFileSync('maps/shoreline.relief.bin'))).buffer).m
 const s=new Slicer(sitesOf(read('shoreline').data,m.building_sections))
 for(const t of [0,181])s.free({x:-220,z:-88,range:80},t)
 assert.equal(s.active.key,'west')
 s.choose(2)
 const cuts=()=>Object.fromEntries(s.sites.filter(b=>s.cuts.has(b.id)).map(b=>[b.key,s.cuts.get(b.id)]))
 assert.deepEqual(cuts(),{west:2,admin:3,east:2,link:1})
 assert.equal(s.linkedCount,3)
 s.lock(s.active);s.free(point(500),400)
 assert.equal(s.cuts.size,4)
 s.choose(3);assert.deepEqual(cuts(),{west:3})
 s.choose(2);s.lock();assert.equal(s.cuts.size,0)
})
test('No relaying through ordinary buildings, shared solid walls or nearby disconnected rooms',()=>{
 const buildings=[0,10,20,30.5].map((offset,i)=>({building_id:String(i),levels:[{...levels[2],footprint:footprint.map(([x,z])=>[x+offset,z])}]}))
 const cut=(features=[],portals=[])=>{
  const s=new Slicer(sitesOf({features},{buildings,portals}))
  s.lock(s.sites[0]);return [...s.cuts.keys()]
 }
 assert.deepEqual(cut(),[1,2])
 const walls=[{bid:1,group:'wall',profile:[[10,0,10,10,0,3]]}]
 assert.deepEqual(cut(walls),[1])
 assert.deepEqual(cut(walls,[{from:{building_id:'0',ordinal:1},to:{building_id:'1',ordinal:1}}]),[1,2])
})

test('Terrain and rock cuts have independent switches and a strict local threshold',()=>{
 const site={levels,cut:{below:-1,terrain:false,rocks:true,footprint:[[footprint]]}}
 assert.equal(cutRegion(site,-1),undefined)
 const r=cutRegion(site,-2)
 assert.equal(r.rocks,-6)
 assert.ok(r.terrain>1000)
 assert.deepEqual(r.polygons,[[footprint]])
})

import {restoreSlice,cameraFrame,refreshKey} from '../ui/map-refresh.ts'
test('map swap keeps camera, lock, linked cuts and manual floors across renumbering',()=>{
 const sites=['west','east','gone'].map((key,i)=>({key,id:i+1,levels:[{ordinal:2}]}))
 const prev=new Slicer(sites)
 prev.active=sites[0];prev.locked=true;prev.preferred=2
 prev.cuts=new Map([[1,2],[2,2],[3,2]])
 prev.manual.set(2,{level:2,origin:{x:3,z:6}})
 const next=restoreSlice(prev,[{...sites[1],id:1},{...sites[0],id:2}])
 assert.equal(next.active.key,'west');assert.ok(next.locked)
 assert.equal(next.preferred,1);assert.equal(next.manual.get(1).level,2)
 assert.deepEqual([...next.cuts],[[2,2],[1,2]])
 const v={x:22,z:35,range:47,yaw:1.72,pitch:42}
 assert.deepEqual(cameraFrame(v,-11),{...v,pivotY:-11})
 assert.ok(refreshKey({code:'KeyR',ctrlKey:true,shiftKey:true}))
 assert.ok(!refreshKey({code:'KeyR',ctrlKey:true}))
})

test('tactical eye distances enter with dwell and release with zoom hysteresis',()=>{
 const s=new Slicer(sites)
 for(const t of [0,181])s.free(point(5,193),t)
 assert.equal(s.cuts.get(site.id),1)
 s.free(point(5,225),200);assert.equal(s.active,site)
 s.free(point(5,240),210);assert.equal(s.active,undefined)
 for(const t of [250,500])s.free(point(5,225),t)
 assert.equal(s.cuts.size,0)
})

test('Reserve oblique rooftop sightline opens Black Pawn with the ground target outside all sites',()=>{
 const data=read('reserve').data
 const {m}=decodeRelief(Uint8Array.from(gunzipSync(fs.readFileSync('maps/reserve.relief.bin'))).buffer)
 const s=new Slicer(sitesOf(data,m.building_sections,m.subsurface))
 const aim=cameraAim({x:-164,z:21,pitch:39,yaw:Math.PI,range:68},-7.078,42)
 assert.equal(s.near(aim,4).length,0)
 s.free(aim,0);s.free(aim,179);assert.equal(s.active,undefined)
 s.free(aim,180);assert.equal(s.active.key,'bp')
 assert.equal(s.cuts.get(s.active.id),1)
 s.choose(4);s.free(aim,500);assert.equal(s.cuts.get(s.active.id),4)
})

test('nearest visible volume beats a building at the pivot, respecting dwell, zoom and basement controls',()=>{
 const tower={building_id:'tower',levels:[{...levels[2],ceiling_y:20}]}
 const low={building_id:'low',levels:[{...levels[2],footprint:footprint.map(([x,z])=>[x+20,z])}]}
 const s=new Slicer(sitesOf({features:[]},{buildings:[low,tower]}))
 const aim=range=>cameraAim({x:25,z:5,yaw:Math.PI/2,pitch:40,range:2*range*Math.tan(Math.PI/4)},0,90)
 const miss={...aim(100),eye:{x:25,y:100,z:5}}
 s.free(aim(210),0);assert.equal(s.pending,0)
 s.free(aim(100),1);s.free(miss,175);s.free(aim(100),190)
 s.free(aim(100),369);assert.equal(s.active,undefined)
 s.free(aim(100),370);assert.equal(s.active.key,'tower')
 s.free(aim(239),400);assert.equal(s.active.key,'tower')
 s.free(aim(240),401);assert.equal(s.active,undefined)
 s.lock(s.sites[0]);s.free(aim(100),700);s.free(aim(100),900)
 assert.equal(s.active.key,'low')
})

test('facades and roof meshes are pickable without filling empty corners or looking behind the pivot',()=>{
 const aim={x:25,y:0,z:5,range:50,eye:{x:-15,y:40,z:5}}
 const pick=(ceiling_y,outline=footprint,features=[])=>{
  const s=new Slicer(sitesOf({features},{buildings:[{building_id:'tower',levels:[{...levels[2],ceiling_y,footprint:outline}]}]}))
  s.free(aim,0);s.free(aim,180);return s.active?.key
 }
 assert.equal(pick(30),'tower') // enters through the side
 assert.equal(pick(10),undefined) // passes above a short building
 assert.equal(pick(18,[[0,0],[10,0],[0,10]]),undefined) // only clips the bounding box
 assert.equal(pick(10,footprint,[{kind:'cover',group:'Cover/roof',tower:'tower',triangles:[[[0,20,0],[10,20,0],[5,20,10]]]}]),'tower')
 assert.equal(pick(30,footprint.map(([x,z])=>[x+35,z])),undefined)
})

test('Reserve focus resolves both King and the independent network under Helicopter',()=>{
 const data=read('reserve').data
 const {m}=decodeRelief(Uint8Array.from(gunzipSync(fs.readFileSync('maps/reserve.relief.bin'))).buffer)
 const s=new Slicer(sitesOf(data,m.building_sections,m.subsurface))
 const focus=p=>{for(const t of [0,181])s.free(p,t)}
 focus({x:-44.23,z:29.13,range:121.26/(2*Math.tan(21*Math.PI/180))})
 assert.equal(s.active.key,'king');assert.deepEqual([...s.cuts.values()],[1])
 const [x,z]=data.labels.find(a=>a.text==='Helicopter').position
 {
  s.reset();focus({x,z,range:158})
  const b=s.active
  assert.equal(b.key,'subsurface:b1')
  assert.equal(s.pick({x,z}),b)
  assert.equal(s.cuts.size,0)
  s.choose(-1)
  assert.equal(s.cuts.get(b.id),-1)
  const region=cutRegion(b,-1)
  assert.ok(region.polygons.includes(m.subsurface.layers.find(a=>a[0]==='b1-018')[2][0]))
  assert.ok(region.terrain<=-14.5295)
  s.surface();assert.equal(s.cuts.size,0)
 }
 const linked=m.subsurface.layers.find(a=>a[0]==='south-006')[2][0]
 assert.ok(!s.sites.find(b=>b.key==='subsurface:south').terrainCut.includes(linked))
 s.follow({x,z,y:-7.02});assert.equal(s.cuts.size,0)
 s.follow({x,z,y:-14.42});assert.equal(s.cuts.get(s.active.id),-1)
 s.reset()
 const aim=cameraAim({x:235.37284,z:-4.24635,pitch:45,yaw:7.194247,range:99.27851},-2.66925,42)
 focus(aim)
 assert.equal(s.active.key,'subsurface:aa')
 assert.equal(s.cuts.size,0)
 s.choose(-1)
 assert.deepEqual([...s.cuts],[[s.active.id,-1]])
 assert.ok(cutRegion(s.active,-1).polygons.includes(m.subsurface.layers.find(a=>a[0]==='aa-085')[2][0]))
 s.surface()
 assert.equal(s.cuts.size,0)
 assert.equal(s.active.key,'subsurface:aa')
})

test('subsurface footprints respect courtyards and real hosts',()=>{
 const courtyard=[[1,1],[1,9],[9,9],[9,1]]
 const data={features:[]},subsurface={layers:[['network-001',-8,[[footprint,courtyard]]]]}
 const s=new Slicer(sitesOf(data,meta,subsurface))
 assert.equal(s.near(point(5),0).length,1)
 assert.equal(s.near(point(.5),0).length,2)
 for(const t of [0,181])s.free(point(.5),t)
 assert.equal(s.active.key,'wing')
 assert.equal(s.pick(point(.5),'wing'),s.active)
 assert.ok(s.near(point(.5),0).some(({b})=>b.key==='subsurface:network'))
})

test('manual surface and proximity hysteresis survive map refresh',()=>{
 const b={...site,levels:site.levels.filter(l=>l.ordinal<0)}
 const s=new Slicer([b])
 const near={...point(5),range:12,eye:{x:5,z:5,y:4}}
 s.free(near,0);s.free(near,200)
 assert.equal(s.closeCut,true)
 const fresh=restoreSlice(s,[b])
 fresh.free({...near,range:100},400)
 assert.equal(fresh.cuts.size,0)
 s.surface()
 const manual=restoreSlice(s,[b])
 manual.free(near,500)
 assert.equal(manual.cuts.size,0)
})

test('underground-only focus stays on surface until explicit descent',()=>{
 const b={...site,levels:site.levels.filter(l=>l.ordinal<0)}
 const s=new Slicer([b])
 s.free(point(5),0);s.free(point(5),200)
 assert.equal(s.active,b);assert.equal(s.cuts.size,0)
 s.step(-1);assert.equal(s.cuts.get(b.id),-1)
 s.surface();assert.equal(s.cuts.size,0)
 s.choose(-1);s.step(1);assert.equal(s.cuts.size,0)
 s.follow({...point(5),y:1});assert.equal(s.cuts.size,0)
 s.follow({...point(5),y:-2});assert.equal(s.cuts.get(b.id),-1)
})

test('indoor collision pack uses two independent stacks, no terrain or duplicate slabs',()=>{
 const {data,triggers,pois}=read('end-of-the-line')
 const sites=sitesOf(data)
 assert.deepEqual(sites.map(s=>s.levels.length),[7,13])
 assert.equal(data.terrain.groundVertices,0)
 assert.equal(data.features.filter(f=>f.kind==='floor'&&!f.navOnly).length,0)
 for(const [kind,n] of Object.entries({cover:20,incline:317,pool:4,deck:20}))assert.equal(data.features.filter(f=>f.kind===kind).length,n)
 assert.equal(triggers.length,31);assert.equal(pois.filter(p=>p.type==='extract').length,2)
 assert.equal(pois.filter(p=>p.type==='lock').length,1)
 const s=new Slicer(sites)
 for(const site of sites){
  s.lock(site)
  for(const level of site.levels){s.choose(level.ordinal);assert.equal(s.cuts.get(site.id),level.ordinal)}
 }
})

test('Shoreline garden shelter roofs retain their supports and measured height bands',()=>{
 const features=read('shoreline').data.features
 const garden=features.filter(f=>f.kind==='cover'&&f.group==='Cover/roof'&&f.triangles.some(tri=>
  tri.some(([x,y,z])=>x>=-345&&x<=-309&&z>=-170&&z<=-133&&y>-4&&y<0)))
 assert.equal(garden.filter(f=>f.triangles.length===78).length,3)
 assert.ok(garden.length>=7)
 for(const roof of garden){
  assert.ok(features.some(f=>f.tower===roof.tower&&['walls','low_wall','mid_wall'].includes(f.kind)))
  for(const tri of roof.triangles)for(const [,y] of tri)
   assert.ok(y>=roof.baseY-.001&&y<=roof.topY+.001)
 }
})

import {propSection,propMesh,bunkerMesh,entranceMesh} from '../ui/reserve-detail.ts'
import {fadeBand,towerBases,softenSills} from '../ui/elevation-style.ts'
function compiledSections(key){
 const {m}=decodeRelief(Uint8Array.from(gunzipSync(fs.readFileSync('maps/'+key.replace('-21','')+'.relief.bin'))).buffer)
 const sites=sitesOf(read(key).data,m.building_sections,m.subsurface)
 return {m,sites,s:new Slicer(sites)}
}
test('Lighthouse zero-nav room and roof cargo retain local supports at 1F',()=>{
 const {m,propData}=decodeRelief(Uint8Array.from(gunzipSync(fs.readFileSync('maps/lighthouse.relief.bin'))).buffer)
 const {data}=read('lighthouse'),sites=sitesOf(data,m.building_sections)
 const room=sites.find(s=>s.key==='auto_d37189e9010f'),yard=sites.find(s=>s.key==='auto_0e669e703ef6')
 const f=data.features.find(a=>a.kind==='floor'&&a.tower===room.key)
 const [rim]=f.rings
 assert.ok(Math.abs(Math.abs(rim.slice(1).reduce((sum,[x,z],i)=>sum+x*rim[i][1]-z*rim[i][0],0))/2-56.479)<.001)
 assert.equal(f.baseY,2.0148)
 const roof=data.features.find(a=>a.kind==='cover'&&a.tower===room.key)
 assert.equal(roof.triangles.length,297)
 const s=new Slicer(sites)
 s.lock(room)
 assert.ok(f.level<=s.cuts.get(room.id)&&roof.level>s.cuts.get(room.id))
 s.lock(yard)
 const g=propMesh(m.props,propData,{},sites).geometry
 const tags=g.attributes.section,totals={overhead:0,perimeter:0}
 for(const a of m.props.instances.filter(a=>a.building_id===yard.key)){
  for(const p of a.parts){
   totals[p.section_role]++
   for(let j=p.index_first;j<p.index_first+3*p.triangle_count;j++){
    assert.equal(tags.getX(j),yard.id)
    assert.equal(tags.getY(j)>s.cuts.get(yard.id),p.section_role==='overhead')
   }
  }
 }
 assert.deepEqual(totals,{overhead:19,perimeter:13})
 const frame=obstacles(m,()=>undefined,sites)
 const [first]=frame.userData.parts.find(([,k])=>k==='open_frame')
 for(let j=first*3;j<(first+344)*3;j++){
  const i=frame.index.getX(j)
  assert.equal(frame.attributes.section.getX(i),yard.id)
  assert.equal(frame.attributes.section.getY(i),1)
 }
})
test('Reserve dome parts clip by measured storey and R004 stays within one hangar',()=>{
 const {m,sites,s}=compiledSections('reserve')
 const range=m.props.ranges[m.props.colors.findIndex(a=>a.includes('radome'))]
 const dome=sites.find(a=>a.key==='dome')
 assert.deepEqual(propSection(range,sites),[dome.id,4.5])
 assert.equal(propSection(range,[dome,{...dome,id:999}]),undefined)
 s.lock(dome)
 assert.ok(s.cuts.get(dome.id)<4.5)
 const obj=m.props.instances.find(a=>a.id===range[0])
 assert.deepEqual(obj.parts.map(p=>[p.part,...propSection(range,sites,p)]),
  [['shell',dome.id,5.5],['base',dome.id,4.5],['platform',dome.id,4.5]])
 const entrance=entranceMesh(m.subsurface,m.building_sections)
 assert.equal(entrance.geometry.userData.leaves.size,4)
 for(const frame of m.building_sections.entrance_boundaries)for(const id of frame.leaves){
  assert.equal(entrance.geometry.userData.leaves.get(frame.layer+'/'+id).state,'unknown')
 }
 const ends=m.subsurface.flights.find(([id])=>id==='R004')[1]
 assert.deepEqual(ends,['south-004','south-006'])
 const hangar=sites.find(a=>a.levels.some(l=>l.sheet===ends[1]))
 s.lock(hangar);s.choose(hangar.levels.find(l=>l.sheet===ends[1]).ordinal)
 const opened=undergroundCuts(hangar,s.cuts.get(hangar.id))
 assert.ok(ends.every(id=>opened.some(l=>l.sheet===id)))
 assert.equal(s.cuts.size,1)
 const network=sites.find(a=>a.key==='subsurface:south')
 s.lock(network);s.choose(-1)
 const lower=hangar.levels.find(l=>l.sheet===ends[0])
 assert.equal(s.cuts.get(hangar.id),lower.ordinal)
 s.surface();assert.equal(s.cuts.size,0)
 s.lock(hangar);s.choose(lower.ordinal);assert.equal(s.cuts.get(network.id),-1)
 s.choose(-1);assert.ok(!s.cuts.has(network.id))
})
test('Ground Zero shared upper slab connects split entry and leaves the lobby behind upstairs',()=>{
 const {sites,s}=compiledSections('ground-zero-21')
 const root=sites.find(a=>a.key==='terra')
 s.lock(root)
 const byKey=()=>[...s.cuts].map(([id,n])=>[sites.find(a=>a.id===id).key,n]).sort()
 assert.deepEqual(byKey(),[['island_3b383806c337',1],['island_a9aa68ab3490',1],['terra',1]])
 s.choose(2)
 assert.deepEqual(byKey(),[['island_3b383806c337',2],['terra',2]])
 assert.ok(!sites.some(b=>b.key==='element'))
 assert.equal(s.pick({x:70.90,z:-94.92},'element'),undefined)
 assert.ok(towerBases(sites).size>0)
 assert.ok(fadeBand(70,45,42)[1]<fadeBand(300,45,42)[1])
 assert.ok(fadeBand(70,45,42,true)[0]>10000)
})
test('explicit links relay cuts across different ordinals in free and follow mode, sealed footprints do not invent locks',()=>{
 const a={building_id:'wing',ordinal:1},b={building_id:'annex',ordinal:2}
 const rooms=sitesOf({features:[]},{...meta,links:[{a,b}],portals:[{...a,state:'unknown'}],
  sealed_regions:[{building_id:'wing',floor_y:0,polygon:[[[[6,3],[9,3],[9,7],[6,7]]]]}],
  buildings:[...meta.buildings,{building_id:'annex',levels:[{...levels[3],footprint:footprint.map(([x,z])=>[x+100,z])}]}]})
 const [wing,annex]=rooms,s=new Slicer(rooms)
 assert.equal(s.pick(point(7),'wing'),undefined)
 assert.equal(s.pick(point(4),'wing'),wing)
 s.lock(wing);assert.equal(s.cuts.get(annex.id),2)
 s.choose(2);assert.ok(!s.cuts.has(annex.id))
 s.follow({...point(3),y:1});assert.equal(s.cuts.get(annex.id),2)
 s.choose(2);assert.ok(!s.cuts.has(annex.id))
})
test('annotated prop parts split shared vertices without a second draw and respect explicit owners',()=>{
 const bytes=new DataView(new Uint16Array([0,0,0,1,0,0,1,1,0,0,1,0,0,1,2,0,2,3]).buffer)
 const owner={id:'piece',building_id:'wing',ordinal:2,bottom_y:3,top_y:7,
  parts:[{index_first:3,triangle_count:1,ordinal:1,is_cap:false}]}
 const spec={vertices:4,indices:6,ranges:[['piece',4,2,[0,0,0],[1,1,1]]],colors:[['shell','radome']],instances:[owner]}
 const mesh=propMesh(spec,bytes,{},sites)
 assert.deepEqual([...mesh.geometry.attributes.section.array],[1,2.5,1,2.5,1,2.5,1,1,1,1,1,1])
 assert.equal(mesh.geometry.userData.parts.length,1)
 owner.section_role='overhead'
 assert.equal(propMesh(spec,bytes,{},sites).geometry.attributes.section.getY(3),1)
 owner.parts[0]={index_first:3,triangle_count:1,ordinal:1,section_role:'support'}
 assert.equal(propMesh(spec,bytes,{},sites).geometry.attributes.section.getY(3),1)
 owner.section_role='perimeter'
 owner.is_cap=false
 owner.parts[0].section_role='overhead'
 assert.equal(propMesh(spec,bytes,{},sites).geometry.attributes.section.getY(3),1.5)
 owner.parts[0].index_first=6
 assert.throws(()=>propMesh(spec,bytes,{},sites),/span/)
})
test('subsurface door leaves have separate picking spans, measured sills do not retint full walls',()=>{
 const g=bunkerMesh({layers:[],doors:[],markers:[],slopes:[],flights:[],leaves:[['aa-1','unknown','p',[[[0,0,0],[1,0,0],[1,2,0]]]]]}).geometry
 assert.deepEqual(g.userData.parts,[[0,'portal_leaf','aa-1/p']])
 assert.deepEqual(g.userData.leaves.get('aa-1/p'),{source:'p',state:'unknown'})
 const tint=new Float32Array(18).fill(1)
 softenSills([{kind:'low_wall',profile:[[0,0,1,0,0,1]]}],[[0,6]],new Float32Array([0,0,0,-1,0,0,0,1,0,0,0,0,-1,0,0,0,3,0]),tint)
 assert.ok(tint[0]<.6&&tint[9]===1)
})

import {model} from '../ui/model.ts'
import {reliefFor} from '../ui/relief.ts'
test('city variants bind stable building keys even if section records are reordered',()=>{
 for(const key of ['ground-zero','ground-zero-21']){
  const {data}=read(key)
  data.relief=Uint8Array.from(gunzipSync(fs.readFileSync('maps/ground-zero.relief.bin'))).buffer
  const meta=reliefFor(data.relief).m.building_sections
  meta.buildings.reverse()
  const geo=model(data)
  const owner=geo.sectionAt(-10.33,64.35,2)
  const hosts=data.features.filter(f=>f.group.startsWith('Buildings/'))
  assert.equal(hosts[owner.id-1].tower,'island_3b383806c337')
  assert.equal(geo.sectionAt(70.9,-94.92,1),undefined)
  assert.equal(meta.background.find(b=>b.building_id==='element').selectable,false)
  const covers=data.features.filter(f=>f.kind==='cover')
  assert.equal(covers.filter(f=>f.feature==='facade').length,44)
  assert.ok(covers.some(f=>f.triangles.length===1812))
  assert.ok(covers.every(f=>!f.bid||hosts[f.bid-1].tower===f.tower))
 }
})

import {FloorSession} from '../ui/floor-session.ts'
import {outerSection,writeWindows,writeStoreys,writeOwnerLimits} from '../ui/v3/co-cut.mjs'
import {across} from '../ui/marker-level.ts'

const pair=[site,{...site,id:12,key:'annex',bounds:[20,0,30,10],rings:[footprint.map(([x,z])=>[x+20,z])]}]
test('indoor zoom opens unvisited interiors and skips exterior shells and open yards',()=>{
 const f=new FloorSession()
 const rooms=[...pair,{...site,id:46,levels:[]},{...site,id:47,levels:site.levels.map(l=>({...l,openApron:true}))},
  {...site,id:48,levels:site.levels.filter(l=>l.ordinal<0)}]
 assert.deepEqual([...f.selections('a',rooms)],[[1,1],[12,1],[48,-1]])
})
test('only the focused rail moves, explicit choices override neighbour links in either order',()=>{
 const f=new FloorSession(),s=new Slicer(pair)
 const aim=(x,t)=>s.inspect(point(x),t,f.selections('a',pair))
 aim(5,0);aim(5,200);assert.equal(s.active,site)
 f.choose('a',site,2)
 aim(25,300);aim(25,500);assert.equal(s.active,pair[1])
 f.choose('a',pair[1],-2)
 aim(5,650);aim(5,850);assert.equal(s.active,site)
 assert.deepEqual([...s.cuts],[[1,2],[12,-2]])
 assert.equal(across({bid:1,floor:2},s.cuts),false)
 assert.equal(across({bid:12,floor:2},s.cuts),true)
 assert.equal(across({bid:12,floor:-2},s.cuts),false)
 s.inspect(point(5),900,f.selections('a',pair),pair[1])
 assert.equal(s.active,pair[1]);assert.equal(s.locked,false)
})
test('facade keeps the focused building and its choices across views without mixing scenes',()=>{
 const f=new FloorSession(),s=new Slicer(pair)
 f.choose('a',site,-1);f.choose('a',pair[1],-2);f.choose('b',site,2)
 const inspect=()=>s.inspect(point(5),100,f.selections('a',pair),site)
 inspect()
 f.indoors=false
 inspect()
 assert.equal(s.active,site)
 assert.deepEqual([...s.cuts],[[1,-1],[12,-2]])
 f.indoors=true
 inspect()
 assert.equal(s.cuts.get(1),-1)
 f.choose('a',site,2);inspect()
 assert.deepEqual([...s.cuts],[[1,2],[12,-2]])
 f.choose('a',site,1);inspect()
 assert.deepEqual([...s.cuts],[[1,1],[12,-2]])
 assert.equal(f.selections('b',pair).get(1),2)
})

test('near exterior keeps four actionable storeys with no highlighted floor or extra action',async t=>{
 const {createServer}=await import('vite')
 const {createElement:h}=await import('react')
 const {renderToStaticMarkup:render}=await import('react-dom/server')
 const server=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,watch:null},
  esbuild:{jsx:'automatic'},optimizeDeps:{noDiscovery:true},appType:'custom'})
 t.after(()=>server.close())
 const {FloorPill}=await server.ssrLoadModule('/ui/FloorPill.tsx')
 const ctrl=new Slicer(pair)
 ctrl.inspect(point(5),0,new Map([[1,-1]]),site)
 const draw=indoors=>render(h(FloorPill,{ctrl,indoors,en:true,scene:'test',follow:false,replay:false}))
 const on=draw(true),off=draw(false)
 assert.equal(on.match(/aria-pressed="true"/g)?.length,2)
 assert.doesNotMatch(off,/aria-pressed="true"|disabled/)
 assert.match(off,/data-exterior=""/)
 for(const html of [on,off]){
  assert.equal(html.match(/<button/g)?.length,5)
  assert.equal(html.match(/aria-pressed=/g)?.length,5)
 }
 assert.deepEqual(Object.getOwnPropertyNames(FloorSession.prototype).sort(),['choose','constructor','selections'])
})
test('session choices follow stable keys and ignore stale floor ordinals after reload',()=>{
 const f=new FloorSession()
 f.choose('a',site,2);f.choose('a',site,99)
 assert.equal(f.selections('a',[{...site,id:15}]).get(15),2)
 assert.equal(f.selections('a',[{...site,levels:site.levels.slice(0,-1)}]).get(1),1)
})
test('GPU table keeps distinct cuts at first and last owner, clears stale slots and skips owner zero',()=>{
 const table=new Float32Array(13*8).fill(999)
 const rows=pair.map((b,i)=>({b,l:{y:i?-8:3},i:i?0:2,rim:i?-6:5,ord:i?-2:2}))
 writeStoreys(table,[...rows,{...rows[0],b:{id:0}}],new Map())
 assert.deepEqual([...table.slice(0,8)],[0,0,0,0,5,2,3,1])
 assert.deepEqual([...table.slice(48,52)],[-6,0,-8,1])
 writeStoreys(table,[],new Map())
 assert.ok(table.every(x=>x===0))
})

test('owner limits pair independent basement apertures with their own detail heights',()=>{
 const records=new Float32Array(13*20)
 const a={b:pair[0],l:{detail:6},ord:2},b={b:pair[1],l:{detail:-7},ord:-2}
 writeOwnerLimits(records,13,[a,b],[b])
 const row=records.subarray(13*8,13*12)
 assert.deepEqual([...row.slice(4,8)],[6,0,2,0])
 assert.deepEqual([...row.slice(-4)],[-7,1,-2,0])
 assert.equal(row[3],12)
 writeOwnerLimits(records,13,[a],[])
 assert.equal(row[3],0);assert.equal(row.at(-3),0)
 assert.throws(()=>writeOwnerLimits(records,13,[{...a,b:{id:13}}],[]),RangeError)
})

test('one B2 aperture retains the actual 1F exterior and independent neighbouring storey',()=>{
 const b={id:4,levels:[{ord:-2,y:-6,cut:-4,detail:-3},{ord:-1,y:-3,cut:-1,detail:0},{ord:1,y:0,cut:3,detail:2}]}
 const adjacent={b:{id:6},ord:2,l:{y:5,detail:7},i:2,rim:8}
 const width=8,records=new Float32Array(24*width),offsets=new Map(b.levels.map((l,i)=>[l,100+i]))
 const texel=(x,y)=>[...records.slice(4*(y*width+x),4*(y*width+x+1))]
 for(const i of [0,1,0]){
  const l=b.levels[i],requested={b,l,i,ord:l.ord,rim:l.cut}
  const levels=[requested,adjacent],outside=levels.map(outerSection)
  assert.equal(outside[1],adjacent)
  writeStoreys(records.subarray(0,8*width),outside,offsets)
  writeOwnerLimits(records,width,levels,[requested])
  writeWindows(records,width,[requested],offsets)
  assert.deepEqual(texel(4,0),[3,2,0,102])
  assert.deepEqual(texel(4,1),[1,0,0,0])
  assert.deepEqual(texel(6,0),[8,2,5,1])
  assert.deepEqual(texel(4,2),[l.detail,1,l.ord,0])
  assert.deepEqual(texel(0,5),[l.cut,1,l.y,100+i])
  assert.deepEqual(texel(1,5),[0,0,0,0])
  assert.equal(requested.i,i)
 }
})

test('dedicated underground sites and basements without 1F have no synthetic exterior',()=>{
 const l={ord:-1,cut:-5,y:-8}
 for(const b of [{below:true,levels:[l,{ord:1}]},{levels:[l,{ord:2}]}]){
  const row={ord:-1,b,l}
  assert.equal(outerSection(row),row)
  const table=new Float32Array(24)
  writeWindows(table,1,[row],new Map())
  assert.deepEqual([...table.slice(20)],[-5,0,-8,1])
 }
})
