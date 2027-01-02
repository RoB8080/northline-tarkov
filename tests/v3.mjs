import {perimeter,rimGeometry,surveyOutline,waterline} from '../ui/v3/rim.mjs'
import {surveyDepth} from '../ui/depth.ts'
import {openingField} from '../ui/v3/terrain.mjs'
import {projectOpening} from '../ui/v3/aperture.mjs'
import {apertureAtlas,focusCache,sceneMasks} from '../ui/v3/mask-cache.mjs'
import {markWalkovers,rampSupports,supportField,supportTexture,verticalPart,verticalField} from '../ui/v3/local-support.mjs'
import {localLevel,matchLevel} from '../ui/sections.ts'
import {writeStoreys,coCut,indexDecks,selectShells,writeShells} from '../ui/v3/co-cut.mjs'
import * as T from 'three'
import {doorFrames,finishes} from '../ui/v3/door-frames.mjs'
import {Slicer,sealedAt,spawnLevel} from '../ui/sections.ts'
import {focusRay} from '../ui/focus-ray.ts'
import {accessIndex,closedRooms,closedAt,platforms} from '../ui/v3/access.mjs'
import {roadSurface,upperGroups,slabLimits,roomShell,prototype} from '../ui/v3/model.mjs'
import {prepareInteriors} from '../ui/v3/indoor.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {mapLoad,afterDraw} from '../ui/map-load.ts'
import {unpack} from '../ui/v3/pack.mjs'
import {cutHeights,buildingIndex,has,focus} from '../ui/v3/focus.mjs'
import {playLayers,sceneKey,sectionSites,convexHull,roomIslands} from '../ui/v3/play.mjs'
import {anchoredRoads,visibleRoads} from '../ui/btr.ts'
import {primaryMap} from '../ui/map-modes.ts'
import {loadMapPrefs,saveLayers} from '../ui/map-preferences.ts'

const read=name=>readFileSync(new URL('../maps/'+name,import.meta.url))
test('focus masks use scene-local level identity, promote hits and never evict a displayed texture during speculation',()=>{
 const a={},b={},c={},d={},disposed=[]
 const build=id=>()=>({dispose:()=>disposed.push(id)})
 const lru=focusCache(2)
 const first=lru.get(a,build('a'))
 lru.get(b,build('b'))
 assert.equal(lru.get(a,assert.fail),first)
 lru.get(c,build('c'))
 assert.deepEqual(disposed,['b'])
 lru.get(d,build('d'),a)
 assert.deepEqual(disposed,['b','c'])
 lru.dispose();lru.dispose()
 assert.deepEqual(disposed,['b','c','a','d'])
 const next=focusCache()
 assert.notEqual(next.get(a,build('next')),first)
 next.dispose()
})

test('far zoom suspends the atlas, preserves holes and lookup rows, and reuses surviving tiles across basement edits',()=>{
 const records=new Float32Array(4*4*7),made=[],disposed=[]
 const a={l:{},b:{footprint:[[[],[]]]}},b={l:{},b:{footprint:[[[]]]}}
 const atlas=apertureAtlas(records,4,({l})=>{
  made.push(l)
  return {region:[1,2,3,4],width:1,height:1,opening:{floor:l},
   sample:{mask:Uint8Array.of(1),w:1,h:1,step:1}}
 })
 const first=atlas.select([a,b])
 first.addEventListener('dispose',()=>disposed.push(1))
 const saved=records.slice()
 const copy={...a,opening:null}
 for(let i=0;i<10;i++){
  assert.equal(atlas.select([]),null)
  assert.equal(atlas.select([copy,b]),first)
  assert.equal(copy.opening,a.opening)
 }
 assert.deepEqual(records,saved)
 assert.equal(made.length,2)
 assert.deepEqual(disposed,[])
 const next=atlas.select([a,{...b,l:{}}])
 assert.notEqual(next,first)
 assert.equal(made.length,3)
 assert.deepEqual(disposed,[1])
 next.addEventListener('dispose',()=>disposed.push(2))
 atlas.dispose();atlas.dispose()
 assert.deepEqual(disposed,[1,2])
})

test('scene teardown cancels idle jobs and ignores late mask worker deliveries',t=>{
 const pending=new Map()
 t.after(()=>{delete globalThis.requestIdleCallback;delete globalThis.cancelIdleCallback;delete globalThis.document})
 globalThis.requestIdleCallback=cb=>{pending.set(1,cb);return 1}
 globalThis.cancelIdleCallback=id=>pending.delete(id)
 globalThis.document={createElement:()=>({getContext:()=>({setTransform(){},getImageData(){return {data:[]}}})})}
 let ended=0
 const worker={terminate(){ended++},postMessage(){}}
 const make=()=>sceneMasks([],1,()=>[],()=>worker)
 const row={l:{ord:1},b:{box:[0,0,2,2],footprint:[]}}
 const a=make()
 a.hint(row);a.dispose()
 assert.equal(pending.size,0)
 const b=make()
 b.hint(row);pending.get(1)()
 const delayed=worker.onmessage
 b.dispose()
 assert.equal(ended,1)
 delayed({data:null})
})
test('16 modes share 14 native scenes',()=>{
 const modes=JSON.parse(read('manifest.json')).maps
 assert.equal(modes.length,16)
 const names=modes.map(m=>sceneKey(primaryMap(m.key)))
 assert.equal(names.filter(k=>k===null).length,0)
 assert.deepEqual([...new Set(names.filter(Boolean))].sort(),Object.keys(JSON.parse(read('v3-manifest.json')).maps).sort())
})
test('native-only maps preserve the offline atlas and every surveyed floor',async()=>{
 const entries=JSON.parse(read('manifest.json')).maps
 const atlas=Object.values(JSON.parse(readFileSync('sources/atlas-pve.json')).data.maps)
 for(const [key,name,n] of [['icebreaker','破冰船',9],['terminal','码头',4]]){
  const e=entries.find(m=>m.key===key)
  assert.equal(e.name,name)
  assert.equal(e.nativeOnly,true)
  const w=atlas.find(m=>m.normalizedName===key)
  const {data,pois,raidDuration,spawn}=JSON.parse(read(key+'.json'))
  assert.equal(raidDuration,w.raidDuration)
  assert.deepEqual(pois.filter(p=>p.type==='lock').map(p=>p.keyId),w.locks.map(p=>p.key))
  assert.equal(pois.filter(p=>p.type==='extract').length,w.extracts.length)
  const loot=JSON.parse(read(key+'.loot.json')).points
  const latest=JSON.parse(readFileSync('sources/static-pve-maps.json')).data.maps[w.id]
  assert.equal(loot.filter(p=>p.type==='loose').length,latest.lootLoose.length)
  assert.equal(loot.filter(p=>p.templateId).reduce((n,p)=>n+p.count,0),latest.lootContainers.length)
  const zones=data.sections.buildings
  assert.equal(zones.length,key==='terminal'?4:1)
  assert.equal(zones.flatMap(b=>b.levels).length,n)
  for(const p of [spawn,...pois,...loot])assert.ok(p.bid===0?key==='terminal'&&p.floor===1:zones[p.bid-1]?.levels.some(l=>l.ordinal===p.floor))
 }
 assert.equal(entries.find(m=>m.key==='end-of-the-line').name,'终点站')
 assert.equal(sceneKey('the-labyrinth'),'labyrinth')
})
test('detached indoor walk surfaces extend the visual envelope only',()=>{
 const main=[[0,0],[4,0],[4,4],[0,4]],island=[[8,0],[10,0],[10,2],[8,2]]
 const extent={playable:main}
 const rooms=[{semantic_key:'wing',footprint:[[main],[island]]}]
 assert.deepEqual(roomIslands(extent,{query_only:true},rooms),[island])
 assert.deepEqual(roomIslands(extent,{query_only:false},rooms),[])
 assert.deepEqual(roomIslands(extent,{query_only:true},[{...rooms[0],cuttable:false}]),[])
 assert.deepEqual(extent,{playable:main})
})

test('names and eligibility are local to the current survey, not the previous numeric owner',()=>{
 const b={building_id:6,key:'wing',floor_y:[0],ordinals:[1],labels:['1F'],floor_cut_y:[2],
  footprint:[[[[0,0],[0,4],[4,4],[4,0]]]]}
 const registry={sites:[{id:6,name_zh:'入口',name_en:'Entrance',semantic_key:'entry',cuttable:false}]}
 const {primary,byId}=buildingIndex([b],registry)
 assert.equal(byId.get(6).name,'入口')
 assert.equal(byId.get(6).en,'Entrance')
 assert.equal(focus(primary,{x:2,y:10,z:2},{x:2,y:0,z:2}),undefined)
 assert.deepEqual(sectionSites(primary),[])
 assert.equal(buildingIndex([b],'reserve').byId.get(6).name,'室内区域')
})

test('published headers, payload hashes, canonical sites, play and masks',async()=>{
 const manifest=read('v3-manifest.json')
 const revision=createHash('sha256').update(manifest).digest('hex')
 assert.equal(revision,'ea5f3617d5b92f4d67cabbb13a4993399398e7ed511d01f1599e3abaca4883cc')
 const exemplars={
  reserve:[[6,'bp','黑兵'],[19,'wb','白主教'],[55,'wn','白马楼'],[32,'dome','穹顶雷达站']],
  customs:[[64,'dorm3','三层宿舍'],[76,'dorm2','二层宿舍'],[16,'red','大红仓']]
 }
 let buildings=0,levels=0,lockedOut=0
 let pmc=0,scav=0,boxes=0,mines=0,members=0,doors=0,classified=0,located=0
 for(const [id,entries] of Object.entries(JSON.parse(manifest).maps)){
  const bytes=read(id+'-v3.bin')
  const header=JSON.parse(bytes.subarray(0,bytes.indexOf(10)))
  assert.equal(header.revision,revision)
  const files=await unpack(bytes,id)
  assert.equal(files.size,13)
  members+=files.size
  for(const [name,size,sha,length,...codec] of header.index){
   const e=entries[name]
   assert.deepEqual(codec,e.codec?[e.codec]:[])
   assert.deepEqual([size,sha,length],[e.compressed,e.sha256,e.bytes])
  }
  const json=name=>JSON.parse(new TextDecoder().decode(files.get(name)))
  const meta=json('v3_meta.json'),play=json('v3_play.json')
  assert.equal(meta.map,id)
  assert.equal(play.map,id)
  assert.equal(meta.stats.bin_bytes,files.get('v3.bin').byteLength)
  const mask=json('v3_vegetation_mask.json')
  assert.equal(mask.length,new Set(mask).size)
  assert.ok(mask.every(i=>Number.isInteger(i)&&meta.instances[i]))
  const index=buildingIndex(meta.buildings)
  assert.equal(meta.stats.instances,meta.instances.length)
  assert.equal(meta.stats.after,meta.instances.reduce((n,i)=>n+meta.prototypes[i.prototype_id].index_count/3,0))
  const floorSites=sectionSites(index.primary)
  const cut=new Slicer(floorSites)
  const live=new Map(floorSites.map(s=>[s.id,s]))
  const keys=new Set()
  for(const b of index.primary){
   buildings++
   levels+=b.levels.length
   assert.ok(b.semantic_key&&b.name_zh&&b.name_en)
   assert.ok(!keys.has(b.key),b.key)
   keys.add(b.key)
   const site=live.get(b.id)
   if(b.cuttable===false){
    lockedOut++
    assert.equal(site,undefined)
    assert.equal(cut.pick({x:b.x,z:b.z},b.id),undefined)
    continue
   }
   assert.equal(site.en,b.name_en)
   assert.equal(site.semanticKey,b.semantic_key)
   assert.doesNotMatch(site.name,/^(室内区域|地下设施|建筑\s*\d+|\d+)$/)
   assert.deepEqual(site.levels.map(l=>l.ordinal),b.ordinals)
   assert.deepEqual(site.levels.map(l=>l.label),b.labels)
   assert.equal(new Set(b.ordinals).size,b.ordinals.length)
   for(const l of site.levels){
    assert.ok(l.footprint.length&&l.ordinal!==0&&l.ceiling_y>l.floor_y)
    assert.doesNotMatch(l.label,/-?\d+(?:\.\d+)?\s*m$/i)
    if(b.below)assert.equal(l.label,'B'+(-l.ordinal))
    for(const [owner,level] of l.links??[])assert.ok(live.get(owner)?.levels.some(row=>row.ordinal===level))
   }
  }
  for(const [n,key,title] of exemplars[id]??[]){
   assert.equal(live.get(n)?.semanticKey,key)
   assert.equal(live.get(n)?.name,title)
  }
  if(id==='customs'){
   for(const [key,limit,debris] of [['dorm3',5.58,10],['dorm2',5.57,20]]){
    const b=index.primary.find(b=>b.semantic_key===key)
    const top=b.local_cuts.filter(row=>row.ordinal===2).map(row=>row.floor_cut_y)
    assert.equal(Math.max(...top),limit)
    const rooms=meta.instances.filter(i=>i.building_id===b.id&&i.cut_floor===1&&i.cut_role==='interior_prop'&&i.maxY-i.minY>=2.4)
    const shells=rooms.filter(i=>roomShell({i,mt:new T.Matrix4().fromArray(i.matrix),
     g:prototype(meta.prototypes[i.prototype_id],files.get('v3.bin'))},b))
    assert.equal(shells.length,key==='dorm3'?24:21)
    const roof=meta.instances.filter(i=>i.building_id===b.id&&i.cut_role==='overhead')
     .map(i=>meta.prototypes[i.prototype_id].name)
    assert.equal(roof.filter(name=>/^Chimney_roof_/.test(name)).length,10)
    assert.equal(roof.filter(name=>/^(crushed_|concreate_|heap$|Sandbag_)/.test(name)).length,debris)
   }
  }
  if(id==='labs'){
   assert.equal(floorSites.length,1)
   assert.deepEqual(floorSites[0].levels.map(l=>[l.ordinal,l.label]),[[-1,'B1'],[1,'1F'],[2,'2F']])
  }
  if(id==='icebreaker'){
   assert.equal(index.primary.length,10)
   assert.equal(index.primary.flatMap(b=>b.levels).length,21)
   // The walk across the former cluster seam must stay on one physical deck.
   const sides=[-33.625,-33.375].map(z=>{
    const p={x:-16.125,y:15.96,z}
    const hit=spawnLevel(floorSites,p)
    assert.equal(hit.floor,-1)
    const deck=live.get(hit.bid).levels.find(l=>l.ordinal===hit.floor)
    assert.equal(deck.label,'B1')
    assert.equal(localLevel(deck,p).floor_y,p.y)
    return hit
   })
   assert.deepEqual(sides[0],sides[1])
  }
  indexDecks(meta,index.primary)
  const tex=supportTexture(index.primary)
  if(meta.buildings.some(b=>b.local_cuts?.length))assert.ok(tex?.image.height>0)
  tex?.dispose()
  if(id==='reserve'){
   const pos={x:-75,z:64,y:-11.73}
   const {bid,floor}=spawnLevel(floorSites,pos)
   const site=live.get(bid)
   assert.ok(site&&floor<0)
   const local=localLevel(site.levels.find(l=>l.ordinal===floor),pos)
   assert.ok(Math.abs(local.floor_y-pos.y)<.65)
   assert.equal(matchLevel(site,pos.y,undefined,pos),floor)
  }
  for(const d of meta.doors_v1){
   doors++
   assert.ok([...d.center,...d.size,d.axis_deg].every(Number.isFinite))
   assert.ok(d.size.every(x=>x>0))
   if(d.kind===null)continue
   classified++
   assert.ok(Object.hasOwn(finishes,d.kind))
   if(d.kind==='keyed')assert.match(d.key_id,/^[a-f0-9]{24}$/)
   if(d.ordinal!=null&&d.canonical_id!=null){
    assert.ok(index.byId.get(d.canonical_id)?.levels.some(l=>l.ord===d.ordinal),d.id)
    located++
   }
  }
  assert.ok(floorSites.length)
  for(const i of meta.instances)if(i.shell_parent!=null){
   const parent=meta.instances[i.shell_parent]
   assert.ok(Number.isFinite(parent?.upper_shell_y))
   assert.equal(i.upper_shell_y,parent.upper_shell_y)
  }
  const layer=playLayers(play)
  const ring=layer.extent.playable
  assert.ok(ring.length>=3&&ring.every(p=>p.length===2&&p.every(Number.isFinite)),id)
  assert.notDeepEqual(ring[0],ring.at(-1),id)
  assert.ok(ring.reduce((area,[x,z],i)=>{
   const [u,v]=ring.at(i-1)
   return area+u*z-x*v
  },0)>0,id)
  pmc+=layer.spawns.filter(s=>s.type==='spawn-pmc').length
  scav+=layer.spawns.filter(s=>s.type==='spawn-scav').length
  boxes+=layer.hazards.length
  mines+=layer.mines.length
 }
 assert.deepEqual([members,doors,classified,located],[182,3537,3434,2947])
 assert.deepEqual([buildings,levels,lockedOut],[1136,1360,40])
 assert.deepEqual([pmc,scav,boxes,mines],[1166,1035,160,137])
})
test('wrong, truncated and mismatched scenes fail closed',async()=>{
 for(const data of ['{}\n','not a pack','{"id":"wrong","index":[]}\n'])await assert.rejects(unpack(Buffer.from(data),'woods'))
})
test('survey low cut, regular mezzanine and tall hall caps are absolute',()=>{
 assert.equal(cutHeights(-15.2658,0,-11,null,true,-13.8495).low,-13.8495)
 assert.equal(cutHeights(0,12,12).low,.68)
 assert.equal(cutHeights(0,12,12).cut,3.6)
 assert.equal(cutHeights(0,2.8,3,2.5).cut,2.5)
})
test('independent spawn, hazard and vegetation preferences survive reload',()=>{
 const store=new Map()
 const storage={setItem:(k,v)=>store.set(k,v),getItem:k=>store.get(k)}
 for(const flag of ['spawn-pmc','spawn-scav','spawn-boss','hide-mine','hide-sniper','vegetation','no-peel','hide-doors']){
  saveLayers({pois:[flag],trail:true},storage)
  assert.deepEqual(loadMapPrefs(storage).pois,[flag])
 }
})

test('convex hull joins disjoint frame pieces without altering the playable ring',()=>{
 const rim=[[0,0],[1,0],[1,1],[0,1]],other=rim.map(([x,z])=>[x+2,z])
 assert.deepEqual(convexHull([...rim,...other]),[[0,0],[3,0],[3,1],[0,1]])
})
test('BTR stops are actual rendered endpoints on every active network',()=>{
 for(const id of ['woods','streets-of-tarkov','lighthouse']){
  const {btr}=JSON.parse(read(id+'.json'))
  const roads=visibleRoads(btr,btr.routes),lines=anchoredRoads(roads,btr.stops)
  const ends=new Set(lines.flatMap(({path})=>[path[0],path.at(-1)]).map(([x,z])=>x+'/'+z))
  for(const p of btr.stops)assert.ok(ends.has(p.x+'/'+p.z),id+'/'+p.id)
 }
})

const square=(a,b)=>[[a,a],[b,a],[b,b],[a,b]]
function survey(state='sealed',ordinal=1){
 const footprint=[[square(0,20)]]
 const room={state,ordinal,footprint:[[square(2,10),square(4,6)],[square(12,15)]],min_y:-.1,max_y:3.1}
 return buildingIndex([{key:'test',building_id:1,footprint,access_zones:[room],
  labels:['B1','1F'],ordinals:[-1,1],floor_y:[-3,0],floor_cut_y:[-.2,3],ceiling_y:[-.2,3]}]).primary
}
test('only affirmative sealed evidence applies to this level, polygon and vertical interval',()=>{
 const [b]=survey()
 const rooms=closedRooms(b,b.levels[1])
 assert.equal(rooms.length,2)
 assert.ok(closedAt(rooms,3,3,1)&&closedAt(rooms,14,14,2))
 assert.ok(!closedAt(rooms,5,5,1)&&!closedAt(rooms,3,3,4)&&!closedAt(rooms,3,3,-1))
 const [site]=sectionSites([b])
 assert.ok(sealedAt(site,{x:3,z:3},1))
 assert.ok(!sealedAt(site,{x:3,z:3},-1))
 for(const state of ['locked','accessible','unverified','unknown','alternative']){
  const [other]=survey(state)
  const {texture}=accessIndex([other])
  if(state==='unverified'){
   assert.equal(texture.image.data[11],3) // shading only
   texture.dispose()
  }else assert.equal(texture,null)
  assert.equal(closedRooms(other,other.levels[1]).length,0)
 }
})
test('automatic focus, follow and clicks reject a sealed room without blocking the adjacent room',()=>{
 const sites=sectionSites(survey()),slicer=new Slicer(sites)
 const eye={x:3,y:20,z:3},p={x:3,y:0,z:3},open={x:5,y:1,z:5}
 assert.equal(focusRay(sites)(eye,p),undefined)
 assert.equal(slicer.pick(p,1),undefined)
 assert.equal(slicer.pick(open,1),sites[0])
 for(const t of [1,300])slicer.free({...p,range:20,eye},t)
 assert.equal(slicer.active,undefined)
 slicer.follow(p)
 assert.equal(slicer.cuts.size,0)
 slicer.follow({...p,y:-2})
 assert.equal(slicer.cuts.get(1),-1)
 slicer.follow(open)
 assert.equal(slicer.cuts.get(1),1)
})
test('GPU access records keep holes, floors and raised support separate',()=>{
 const [b]=survey()
 b.support_zones=[{ordinal:-1,top_y:-2,footprint:[[square(1,3)]]}]
 const [bottom,upper]=b.levels
 const {offsets,texture}=accessIndex([b])
 const data=texture.image.data
 const index=l=>(offsets.get(l)-2)*4
 assert.equal(data[index(upper)],2)
 assert.equal(data[index(upper)+10],8)
 assert.equal(data[index(upper)+11],1)
 assert.equal(data[index(bottom)+11],2)
 assert.equal(platforms(b,upper).length,0)
 assert.equal(platforms(b,bottom)[0].max,-1.965)
 texture.dispose()
 const item={category:'floor',cut_role:'structure',cut_floor_y:0,building_id:1}
 assert.equal(roadSurface(item),5)
 for(const patch of [{category:'wall'},{cut_role:'overhead'},{cut_floor_y:null},{cut_role:'interior_prop'}]){
  assert.notEqual(roadSurface({...item,...patch}),5)
 }
})

test('spawn support is storey-specific and excludes holes and sealed interiors',()=>{
 const sites=sectionSites(survey())
 const at=(x,y,z)=>spawnLevel(sites,{x,y,z})
 assert.deepEqual(at(3,-2.9,3),{bid:1,floor:-1})
 assert.deepEqual(at(5,.2,5),{bid:1,floor:1})
 assert.deepEqual(at(3,.1,3),{bid:undefined,floor:1})
 assert.deepEqual(at(-1,-3,3),{bid:undefined,floor:1})
 sites[0].levels[0].footprint=[[square(0,20),square(4,6)]]
 assert.equal(at(5,-2.9,5).bid,undefined)
})
test('all nine Tagilla garage spawns resolve to surveyed B1 in each mode',async()=>{
 const files=await unpack(read('interchange-v3.bin'),'interchange')
 const sites=sectionSites(buildingIndex(JSON.parse(Buffer.from(files.get('v3_meta.json'))).buildings).primary)
 const modes=JSON.parse(read('boss-spawns.json'))
 for(const mode of Object.values(modes)){
  const rows=mode.interchange.filter(p=>p[3]==='bossTagilla')
  assert.equal(rows.length,9)
  for(const [x,y,z] of rows){
   assert.ok(y>21&&y<22)
   const p={x,y,z}
   const hits=sites.filter(s=>spawnLevel([s],p).bid!=null)
   assert.equal(hits.length,1)
   const [garage]=hits
   assert.deepEqual(spawnLevel(sites,p),{bid:garage.id,floor:-1})
   const level=garage.levels.find(l=>l.ordinal===-1)
   assert.equal(level.label,'B1')
   assert.ok(Math.abs(localLevel(level,p).floor_y-y)<.65)
  }
 }
})
test('the whole tower fades as a unit above its last playable ceiling',()=>{
 const [site]=survey()
 const part=(category,min,max,id=1)=>({category,building_id:id,minY:min,maxY:max,aabb_min:[1,min,1],aabb_max:[2,max,2]})
 const shell=part('wall',0,24),window=part('window',12,16),stairs=part('stairs',0,65)
 const cap=part('roof',64,65,0),inside=part('wall',0,2.9),ornament=part('prop',65,66)
 const a=upperGroups([shell,window,stairs,cap,inside,ornament],[site])
 assert.equal(a.size,5)
 for(const p of [shell,window,stairs,ornament])assert.equal(a.get(p),a.get(shell))
 assert.equal(a.get(cap)[1],66)
 assert.equal(a.get(shell)[3],3)
 assert.ok(!a.has(inside))
})
test('only paired broad floor and ceiling faces at the surveyed heights turn prop shells into cut geometry',()=>{
 const site={levels:[{ord:1,y:0,cut:2.8}]}
 const i={category:'prop',cut_role:'interior_prop',cut_floor:0,minY:0,maxY:2.8,aabb_min:[-2,0,-2],aabb_max:[2,2.8,2]}
 const g=new T.BoxGeometry(4,2.8,4),mt=new T.Matrix4().makeTranslation(0,1.4,0)
 const row={g,i,mt}
 assert.ok(roomShell(row,site))
 assert.equal(i.cut_role,'interior_prop')
 assert.ok(!roomShell(row,{...site,below:true}))
 assert.ok(!roomShell(row,{levels:[{ord:1,y:0,cut:3.6}]}))
 const locker=new T.BoxGeometry(.6,2.8,1)
 assert.ok(!roomShell({...row,g:locker},site))
 const slab=new T.PlaneGeometry(4,4).rotateX(-Math.PI/2).translate(0,1.4,0)
 assert.ok(!roomShell({...row,g:slab},site))
 for(const mesh of [g,locker,slab])mesh.dispose()
})
test('a local overhead panel within one centimetre of the cut clears without lowering other floors',()=>{
 const level={y:2.557,cut:6.157,detail:6.157,low:3.237}
 const other={y:6.85,cut:10.45,low:7.53}
 const g=new T.PlaneGeometry(4,4).rotateX(-Math.PI/2)
 const mt=new T.Matrix4().makeTranslation(0,6.147,0)
 slabLimits({footprint:[[square(0,100)]],levels:[level,other]},[{g,mt,i:{category:'structure',cut_role:'structure',aabb_min:[-2,2,-2],aabb_max:[2,7,2]}}])
 assert.ok(level.cut<6.147&&level.cut>6)
 assert.equal(level.detail,level.cut)
 assert.equal(level.low,3.237)
 assert.equal(other.cut,10.45)
 g.dispose()
})

// Rendering cost regressions. Compare raw typed arrays, not rounded screenshots.
import {meshInput,meshTask,spatialIndex,residentCut} from '../ui/v3/model.mjs'
import {meshJobs} from '../ui/v3/jobs.mjs'
import {layout,restore} from '../ui/v3/delta.mjs'
import {shaders,shadowTier} from '../ui/v3/shader.mjs'

test('cut paint follows owned interiors, never the shared 1F elevation',()=>{
 const table=new Float32Array(4*8)
 const level=(id,ord=1)=>({b:{id},l:{y:12},i:0,rim:14,ord})
 const a=level(1),b=level(2),apron=level(3)
 apron.l.openApron=true
 const paint=(id,category='floor')=>{
  const surface=roadSurface({building_id:id,category,cut_role:'structure',cut_floor_y:12})
  return table[table.length/2+4*id+(surface>3?0:surface)]
 }
 for(const levels of [[a,b,apron],[a],[a,b],[level(1,-1),level(2,-1)],[]]){
  writeStoreys(table,levels,new Map())
  assert.equal(paint(0),0)
  assert.equal(paint(0,'road'),0)
  assert.equal(paint(1),Number(levels.length>0))
  assert.equal(paint(2),Number(levels.length>1))
  assert.equal(paint(3),0)
  assert.equal(paint(1,'road'),Number(levels[0]?.ord<0))
  assert.equal(paint(1,'water'),0)
 }
 const fx=shaders()
 try{
  const shader=fx.solid.fragmentShader
  assert.ok(shader.includes('owner>.5&&slice.w>0.&&!closed'))
  assert.ok(shader.includes('interior=paintMask[surface]>.5'))
  // Cut height selects geometry, never the brightness of surrounding scenery.
  for(const material of [fx.solid,fx.ground,fx.facade,fx.plants]){
   const paint=material.fragmentShader.split('vec3 lit=albedo')[1].split('if(closed)')[0]
   assert.doesNotMatch(paint,/\b(?:house|cutY)\b/)
   assert.match(paint,/if\(interior\)\{[^]*abs\(rise\)<\.28/)
  }
  assert.ok(shader.includes('bool indoorDeck=interior&&'))
 }finally{fx.dispose()}
})

test('worker batches preserve transformed vertices, normal packing, road tags and source buffers',()=>{
 const g=new T.BufferGeometry(),mt=new T.Matrix4().makeRotationY(.4).scale(new T.Vector3(.7,2,1))
 g.setAttribute('position',new T.Float32BufferAttribute([2,3,4,5,6,7,1,2,3],3))
 g.setAttribute('normal',new T.Int16BufferAttribute([-32768,0,0,200,450,100,0,32767,0],3,true))
 g.setIndex([0,1,2])
 const row={g,mt,i:{building_id:0,category:'road',minY:1,maxY:5},rgb:[50000,0,151]}
 const {entries,transfer}=meshInput([row,row])
 assert.equal(transfer.length,3)
 const packet=meshTask(structuredClone({entries},{transfer}))
 assert.equal(g.index.count,3)
 assert.equal(g.index.array.length,3)
 assert.deepEqual([...packet.index],[0,1,2,3,4,5])
 assert.deepEqual([...packet.road],[1,1,1,1,1,1])
 const normal=new T.Matrix3().getNormalMatrix(mt)
 for(let j=0;j<3;j++){
  const p=new T.Vector3().fromBufferAttribute(g.attributes.position,j).applyMatrix4(mt)
  const n=new T.Vector3().fromBufferAttribute(g.attributes.normal,j).applyMatrix3(normal).normalize().multiplyScalar(32767)
  assert.deepEqual(packet.positions.slice(3*j,3*j+3),Float32Array.from(p.toArray()))
  assert.deepEqual(packet.normals.slice(3*j,3*j+3),Int16Array.from(n.toArray()))
 }
})

test('shadow and eye keep independent visible streams and reuse unchanged subsets',()=>{
 for(const inst of [false,true]){
  const g=new T.BufferGeometry().setIndex([0,1,2,3,4,5])
  g.setAttribute('position',new T.Float32BufferAttribute(new Float32Array(18),3))
  const mesh=inst?new T.InstancedMesh(g,new T.MeshBasicMaterial(),2):new T.Mesh(g)
  if(inst){
   mesh.setMatrixAt(1,new T.Matrix4().makeTranslation(100,0,0))
   g.setAttribute('tag',new T.InstancedBufferAttribute(new Float32Array([10,20]),1))
  }
  mesh.layers.enable(1)
  const s=spatialIndex()
  s.add(mesh,[0,100].map(x=>({aabb_min:[x-1,-1,-1],aabb_max:[x+1,1,1],indices:3})))
  const view=x=>{
   const cam=new T.OrthographicCamera(-5,5,5,-5,.1,200)
   cam.position.set(-x,0,10);cam.updateMatrixWorld()
   return cam
  }
  const a=view(0),b=view(100)
  s.update(a,a.position,0)
  assert.ok(s.update(b,b.position,0,true).changed)
  const light=s.casters.children[0]
  assert.equal(light.geometry.attributes.position,g.attributes.position)
  const stream=o=>inst?o.geometry.attributes.tag:o.geometry.index
  assert.notEqual(stream(light),stream(mesh))
  assert.equal(stream(mesh).getX(0),inst?10:0)
  assert.equal(stream(light).getX(0),inst?20:3)
  for(let k=0;k<4;k++){
   assert.equal(s.update(a,a.position,0).changed,false)
   assert.equal(s.update(b,b.position,0,true).changed,false)
  }
  assert.equal(s.update(view(200),a.position,0,true).changed,true)
  assert.equal(light.visible,false)
  assert.equal(s.update(b,b.position,0,true).changed,true)
 }
})

test('resident cap compaction preserves oriented triangles on tile eviction and re-entry',()=>{
 const g=new T.BufferGeometry()
 const xyz=new Float32Array(3*300)
 const src=Uint16Array.from({length:300},(_,j)=>j)
 const rows=Array.from({length:3},(_,i)=>{
  for(let j=100*i;j<100*(i+1);j++)xyz[3*j]=j
  const x=100*i
  return {start:x,count:99,box:new T.Box3(new T.Vector3(x-1,-1,-1),new T.Vector3(x+1,1,1))}
 })
 const update=residentCut(g,xyz,src,rows)
 const u={cutY:{value:0},lowY:{value:0},peel:{value:0},rear:{value:new T.Vector4()}}
 for(const x of [0,100,200,300,0,200]){
  const cam=new T.OrthographicCamera(-5,5,5,-5,.1,100)
  cam.position.set(x,0,5);cam.updateMatrixWorld()
  update(cam,u)
  assert.equal(g.drawRange.count,x===300?0:99)
  for(let j=0;j<g.drawRange.count;j++)assert.equal(g.attributes.position.getX(g.index.getX(j)),x+j)
 }
})

test('cancelled worker replies cannot resolve a replacement request',async()=>{
 const workers=[]
 const jobs=meshJobs(()=>{const w={postMessage(){},terminate(){this.stopped=true}};workers.push(w);return w})
 const stale=assert.rejects(jobs.run([]),/Cancelled/)
 jobs.cancel()
 const next=jobs.run([])
 workers[0].onmessage({data:'stale'})
 workers[1].onmessage({data:'current'})
 assert.equal(await next,'current')
 await stale
 jobs.close()
 assert.ok(workers.every(w=>w.stopped))
 await assert.rejects(jobs.run([]),/closed/)
})

test('shadow map cache invalidates on caster change, light translation and return from far zoom',()=>{
 const fx=shaders(),scene=new T.Scene(),aim=new T.Vector3()
 let calls=0
 const renderer={setRenderTarget(){},render(){calls++}}
 const draw=(dirty=false,range=65)=>fx.shadows(renderer,scene,aim,range,undefined,dirty)
 draw();draw()
 assert.equal(calls,1)
 draw(true)
 aim.x+=.5;draw()
 draw(false,66)
 assert.equal(calls,2)
 aim.x+=8;draw()
 assert.equal(calls,3)
 draw(false,500);draw()
 assert.equal(calls,4)
 fx.dispose(new Set())
})

test('DP1 restores signed wrapping, independent axes, indices and untouched padding',()=>{
 const buf=new ArrayBuffer(34)
 const table=layout([{position_offset:0,vertex_count:2,index_offset:28,index_count:3,index_type:'uint16'}],34)
 const bytes=new Uint8Array(buf)
 bytes.set([1,2],0)
 bytes.set([2,2],8)
 bytes.set([255,0,255,0,255,0,255,0],16)
 bytes.set([17,34,51,68,1,2,4,0,0,0],24)
 restore(buf,table)
 assert.deepEqual([...new Uint32Array(buf,0,6)],[0xffffffff,1,0x80000000,0,2,0x80000000])
 assert.deepEqual([...bytes.slice(24,28)],[17,34,51,68])
 assert.deepEqual([...new Uint16Array(buf,28)],[65535,0,2])
 const valid={position_offset:0,vertex_count:1,normal_offset:12,index_offset:20,index_type:'uint32',index_count:3}
 for(const patch of [{position_offset:-1},{index_type:'float'},{index_count:4},{index_offset:16},{normal_offset:13}]){
  assert.throws(()=>layout([{...valid,...patch}],32),/DP1/)
 }
})

test('scene codec must be explicit, supported and restricted to binary streams',async()=>{
 const bytes=read('labyrinth-v3.bin'),end=bytes.indexOf(10)
 const header=JSON.parse(bytes.subarray(0,end))
 const bad=codec=>Buffer.concat([Buffer.from(JSON.stringify({...header,index:header.index.map(r=>r[0]==='v3_meta.json'?[...r,codec]:r)})+'\n'),bytes.subarray(end+1)])
 for(const c of ['dp1','raw',null])await assert.rejects(unpack(bad(c),'labyrinth'),/index/)
})

test('shadow tiers retain the hysteresis band and fade without extra depth draws',()=>{
 assert.deepEqual([65,75,115,130,198,199,185,177,176,251,232,231,45].reduce((a,r)=>[...a,shadowTier(r,a.at(-1))],[]),
  [0,0,0,0,0,1,1,1,0,2,2,1,0])
 const fx=shaders(),scene=new T.Scene(),aim=new T.Vector3()
 let calls=0
 const renderer={setRenderTarget(){},render(){calls++}}
 const draw=(r,t)=>fx.shadows(renderer,scene,aim,r,undefined,false,t)
 assert.equal(draw(197,0),false)
 assert.equal(draw(199,1),true)
 assert.equal(draw(198,1.16),true)
 assert.ok(Math.abs(fx.u.depthMix.value-.5)<.01)
 assert.equal(draw(190,1.4),false)
 assert.equal(calls,2)
 fx.dispose()
})

test('size culling is exclusive to prop shadow streams, even inside a locked building',()=>{
 const s=spatialIndex(),g=new T.BufferGeometry()
 g.setIndex(Array.from({length:15},(_,i)=>i))
 const mesh=new T.Mesh(g)
 mesh.layers.enable(1)
 s.add(mesh,[1.5,3.5,3.51,.2,1].map((x,i)=>({aabb_min:[0,0,0],aabb_max:[x,.2,.2],indices:3,
   category:i===3?'vehicle':'prop',building_id:7,cut_role:i===4?'structure':'interior_prop'})))
 const cam=new T.OrthographicCamera(-10,10,10,-10,.1,500)
 cam.position.z=240;cam.updateMatrixWorld()
 for(const tier of [0,1,2,1,0]){
  const light=s.update(cam,cam.position,7,true,tier)
  assert.equal(light.culledSmall,tier)
  assert.equal(s.update(cam,cam.position,7).visible,5)
 }
})

test('immutable uploads keep dynamic indexes and reconstruct the exact same batch after context loss',async()=>{
 const {assemble}=await import('../ui/v3/model.mjs')
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.Float32BufferAttribute([0,0,1,1,0,0,0,0,0],3))
 g.setAttribute('normal',new T.Int16BufferAttribute([0,32767,0,0,32767,0,0,32767,0],3,true))
 g.setIndex([0,1,2])
 const i={category:'road',building_id:0,minY:0,maxY:0,aabb_min:[0,0,0],aabb_max:[1,0,1]}
 const rows=[{i,g,rgb:[65535,0,1],mt:new T.Matrix4(),slot:0}]
 const {entries}=meshInput(rows)
 rows.packet=meshTask({entries})
 const fx=shaders()
 const world=assemble({},null,fx,[],{repeated:[],walls:new Map(),facades:[],chunks:[rows]})
 const geo=world.nodes[0].geometry
 assert.ok(geo.boundingSphere)
 assert.equal(rows.packet,undefined)
 const orig=Object.fromEntries(Object.entries(geo.attributes).map(([k,a])=>[k,a.array.slice()]))
 for(const attr of Object.values(geo.attributes)){
  attr.onUploadCallback()
  assert.equal(attr.array,null)
 }
 assert.deepEqual([...geo.index.array],[0,1,2])
 assert.equal(fx.u.objectData.value.image.data[4],1)
 world.restore()
 for(const [key,a] of Object.entries(geo.attributes))assert.deepEqual(a.array,orig[key])
 assert.equal(g.attributes.position.array.length,9)
 geo.dispose();world.release();fx.dispose()
})

test('cancelled map decode exits before reading members and never detaches a borrowed archive',async()=>{
 const bytes=read('labyrinth-v3.bin')
 const size=bytes.byteLength,controller=new AbortController()
 controller.abort()
 await assert.rejects(unpack(bytes,'labyrinth',controller.signal),{name:'AbortError'})
 assert.equal(bytes.byteLength,size)
})

test('worker material slots preserve IDs across the unsigned short boundary',()=>{
 const s={position:new Float32Array(9),normal:new Int16Array(9),index:new Uint16Array([0,1,2])}
 for(const slot of [65535,65536]){
  const packet=meshTask({entries:[{source:s,slot,matrix:new T.Matrix4().elements,lane:5}]})
  assert.deepEqual([...packet.slot],[slot,slot,slot])
  assert.equal(packet.slot.BYTES_PER_ELEMENT,slot===65535?2:4)
 }
})

test('load progress follows verified members and never regresses on late reads',async()=>{
 const load=mapLoad('labyrinth'), steps=[]
 const off=load.subscribe(()=>steps.push(load.snapshot()))
 load.report('read',1,4)
 assert.equal(load.snapshot().percent,4)
 const events=[]
 await unpack(read('labyrinth-v3.bin'),'labyrinth',undefined,false,(...args)=>{
  events.push(args)
  load.report(...args)
 })
 assert.equal(events.length,13)
 assert.equal(events.at(-1)[1],events.at(-1)[2])
 assert.equal(load.snapshot().percent,51)
 load.report('assemble',1,2)
 load.report('read',4,4)
 assert.deepEqual(load.snapshot(),{stage:'assemble',percent:69,status:'busy'})
 assert.ok(steps.every((v,i)=>!i||v.percent>=steps[i-1].percent))
 off()
 load.fail()
 load.finish()
 assert.equal(load.snapshot().status,'error')
 assert.equal(steps.at(-1).status,'busy')
})

test('first frame waits for the GPU, cleans up on cancellation and reports fence errors',t=>{
 let frame=0,deleted=0,result=1
 const callbacks=new Map()
 const gl={SYNC_GPU_COMMANDS_COMPLETE:0,TIMEOUT_EXPIRED:1,WAIT_FAILED:2,
  fenceSync:()=>({}),isContextLost:()=>false,deleteSync(){deleted++},
  clientWaitSync(_f,flags,timeout){assert.equal(flags,0);assert.equal(timeout,0);return result}}
 const next=()=>{const fn=callbacks.get(frame);callbacks.delete(frame);fn()}
 const {requestAnimationFrame,cancelAnimationFrame}=globalThis
 t.after(()=>{
  if(requestAnimationFrame)globalThis.requestAnimationFrame=requestAnimationFrame
  else delete globalThis.requestAnimationFrame
  if(cancelAnimationFrame)globalThis.cancelAnimationFrame=cancelAnimationFrame
  else delete globalThis.cancelAnimationFrame
 })
 globalThis.requestAnimationFrame=fn=>{callbacks.set(++frame,fn);return frame}
 globalThis.cancelAnimationFrame=id=>callbacks.delete(id)
 const load=mapLoad('customs'),cancel=afterDraw(gl,load)
 next()
 assert.equal(load.snapshot().percent,99)
 result=3;next();cancel()
 assert.equal(load.snapshot().percent,100)
 assert.equal(deleted,1)
 const pending=mapLoad('reserve')
 afterDraw(gl,pending)()
 assert.equal(pending.snapshot().status,'busy')
 assert.equal(callbacks.size,0)
 const failed=mapLoad('terminal')
 result=2;afterDraw(gl,failed);next()
 assert.equal(failed.snapshot().status,'error')
 assert.equal(deleted,3)
})

test('one instanced cutaway batch preserves leaf state, X reflection, axis and floor ownership',()=>{
 const door={center:[10,2,3],size:[1,.08,2],axis_deg:90,canonical_id:2,ordinal:1,kind:'normal'}
 const overlay=new T.Scene()
 const frames=doorFrames([...Object.keys(finishes).map(kind=>({...door,kind})),{...door,kind:null},
  {...door,ordinal:null},{...door,canonical_id:3},{...door,ordinal:-2}],overlay)
 const levels=[{b:{id:2},l:{ord:1,cut:2.6}}]
 frames.sync(true,'floor',levels)
 assert.equal(overlay.children.length,1)
 assert.equal(frames.mesh.count,12)
 assert.equal(frames.active.length,4)
 const m=new T.Matrix4(),tint=new T.Color()
 frames.mesh.getMatrixAt(1,m)
 assert.equal(m.elements[12],-10);assert.ok(Math.abs(m.elements[14]-2.531)<1e-5)
 assert.ok(frames.active[0].top<2.6)
 frames.mesh.getColorAt(3,tint)
 assert.equal(tint.getHex(),0xffbf52)
 frames.sync(false,'floor',levels)
 assert.equal(frames.active.length,0)
 frames.sync(true,'floor',levels)
 assert.equal(frames.active.length,4)
 frames.sync(true,'basement',[{b:{id:2},ord:-1,l:{ord:-2,cut:4}}])
 assert.equal(frames.active.length,1)
 frames.sync(true,'exterior',[])
 assert.equal(frames.mesh.visible,false)
})

import {fadeAlpha,materialTable} from '../ui/v3/model.mjs'

test('tower shell shares continuous alpha across roofs, facade bands and cell boundaries',()=>{
 const aim=new T.Vector3(),eye=r=>new T.Vector3(0,r,0)
 const rows=[15,30,30].map((base,slot)=>({i:{building_id:1,minY:0},slot,rgb:[1,2,3],anchor:[0,90,0,base]}))
 const {table,fade,restore}=materialTable([rows.slice(0,1),rows.slice(1)])
 const data=table.image.data
 assert.ok(rows.every(r=>r.tower===rows[0].tower))
 for(const range of [550,530,529,525,387.5,246,245,200,387.5,530]){
  fade(eye(range),aim)
  const alpha=fadeAlpha(rows[0].anchor,eye(range),aim)
  assert.equal(alpha,Math.fround(T.MathUtils.smoothstep(range,245,530)))
  for(const r of rows){
   const band=4*data[r.slot*8+7]
   assert.equal(data[band],alpha)
   assert.equal(data[band+3],r.anchor[3])
  }
  table.onUpdate()
 }
 restore()
 assert.equal(table.updateRanges.length,0)
 table.dispose()
})

test('only intermediate shells schedule depth then a single depth-equal stencil-consuming blend',()=>{
 const fx=shaders(),d=fx.facadeDepth,c=fx.facade
 assert.ok(!d.colorWrite&&d.depthWrite&&!d.transparent&&d.stencilWrite&&d.depthTest)
 assert.equal(d.stencilZPass,T.ReplaceStencilOp)
 assert.ok(c.transparent&&c.depthTest&&!c.depthWrite&&c.forceSinglePass&&c.stencilWrite)
 assert.equal(c.depthFunc,T.EqualDepth)
 assert.equal(c.stencilFunc,T.EqualStencilFunc)
 assert.equal(c.stencilZPass,T.ZeroStencilOp)
 const s=spatialIndex(),g=new T.BufferGeometry(),mesh=new T.Mesh(g,[fx.facadeBase,d,c])
 g.setIndex([0,1,2,3,4,5]);g.addGroup(0,6,0)
 mesh.userData.facade=true
 const tower={alpha:1}
 s.add(mesh,[{alpha:1},tower].map(tower=>({tower,indices:3,aabb_min:[0,0,0],aabb_max:[2,2,2]})))
 const cam=new T.OrthographicCamera(-10,10,10,-10,.1,500)
 cam.position.z=10;cam.updateMatrixWorld()
 for(const a of [1,.99999,.5,.001,0,.5,1]){
  tower.alpha=a
  s.update(cam,cam.position,0)
  assert.deepEqual(g.groups.map(r=>[r.start,r.count,r.materialIndex]),
   a>0&&a<1?[[0,6,0],[3,3,1],[3,3,2]]:[[0,6,0]])
 }
 fx.dispose();g.dispose()
})

test('sight corridor excludes tall landmarks behind, off axis, too short or beyond the camera',()=>{
 const aim=new T.Vector3(),eye=new T.Vector3(0,120,160)
 const alpha=(x,y,z)=>fadeAlpha([x,y,z,10],eye,aim)
 assert.equal(alpha(0,100,75),0)
 assert.equal(alpha(0,450,-60),1)
 assert.equal(alpha(70,180,75),1)
 assert.equal(alpha(0,26,130),1)
 assert.equal(alpha(0,300,200),1)
 assert.equal(alpha(0,300,0),0)
 assert.equal(fadeAlpha([0,300,0,10],eye.clone().multiplyScalar(3),aim),1)
 let prior=alpha(0,120,80),mid=0
 for(let j=1;j<=1800;j++){
  const angle=j*Math.PI/1800
  eye.set(160*Math.sin(angle),120,160*Math.cos(angle))
  const a=alpha(0,120,80)
  if(a>0&&a<1)mid++
  assert.ok(Math.abs(a-prior)<.02)
  prior=a
 }
 assert.ok(mid>50)
 assert.equal(prior,1)
})

test('focus uses reflected shell footprints, respects locked owner and protected playable floor',()=>{
 const i={building_id:12,aabb_min:[20,0,-80],aabb_max:[60,160,-30],minY:0,maxY:160,upper_shell_y:3,category:'wall'}
 const anchor=upperGroups([i],[{id:12,levels:[{cut:8}],ceiling_y:[11]}]).get(i)
 assert.equal(anchor[3],11)
 const row={i,anchor,slot:0,rgb:[1,2,3]}
 const {table,fade}=materialTable([[row]])
 const aim=new T.Vector3(-22,0,-32),eye=new T.Vector3(-22,120,128)
 fade(eye,aim)
 assert.equal(row.tower.alpha,0)
 aim.set(22,0,-32);eye.x=22
 fade(eye,aim,4)
 assert.equal(row.tower.alpha,1)
 fade(eye,aim,12)
 assert.equal(row.tower.alpha,0)
 fade(eye,aim)
 assert.equal(row.tower.alpha,1)
 table.dispose()
})

test('detached curtain wall uses the overlapping crown, not a percentage of its height',()=>{
 const part=(x,minY,maxY,building_id)=>({category:'structure',building_id,minY,maxY,
  aabb_min:[x,minY,0],aabb_max:[x+24,maxY,22]})
 const high=part(0,9,165,1),glass=part(15,10,133,0),lod=part(16,10,130,0)
 const wing=part(60,0,42,1),roof=part(60,41,44,1),neighbour=part(120,0,36,2)
 const a=upperGroups([high,glass,lod,wing,roof,neighbour],[1,2].map(id=>({id,levels:[{cut:9}]})))
 assert.equal(a.size,3)
 assert.equal(a.get(high)[3],9)
 for(const b of [glass,lod])assert.deepEqual(a.get(b),a.get(high))
 for(const b of [wing,roof,neighbour])assert.ok(!a.has(b))
})

test('cut finishes preserve owner, role and height across structural and clutter tags',()=>{
 const entries=[['stairs','structure',1.125],['wall','structure',1.25],
  ['prop','interior_prop',.375],['door','structure',1],['floor','structure',1],
  ['prop','overhead',2],['container','interior_prop',0]]
 const rows=entries.map(([category,cut_role],slot)=>({slot,rgb:[1,2,3],
  i:{category,cut_role,building_id:7,minY:10,maxY:14,cut_floor:2}}))
 const {table}=materialTable([rows])
 for(const {slot} of rows){
  const off=8*slot
  const [owner,packed,y]=table.image.data.slice(off,off+3)
  assert.deepEqual([owner,Math.floor(packed*8)/8,y],[7,entries[slot][2],10])
  assert.equal((packed*64)%8,verticalPart(rows[slot].i))
 }
 assert.equal(finishes.normal[2],'#3A8FB7')
 assert.equal(new Set(Object.values(finishes).map(v=>v[2])).size,4)
 table.dispose()
})

test('co-cut matches nearest height on direct neighbours without chained spread',()=>{
 const site=(id,x,z,...heights)=>({id,bounds:[x,z,x+10,z+10],levels:heights.map((floor_y,i)=>({ordinal:i+1,floor_y}))})
 const sites=coCut([site(1,0,0,0,3),site(2,16,0,1.8,3.3),site(3,32,0,0,3),site(4,15,15,0),site(5,0,3,2.9)])
 const cut=new Slicer(sites)
 cut.lock(sites[0])
 assert.deepEqual([...cut.cuts],[[1,1],[2,1]])
 cut.choose(2)
 assert.deepEqual([...cut.cuts],[[1,2],[2,2],[5,1]])
 cut.lock()
 assert.equal(cut.cuts.size,0)
})
test('shell cuts match exact floor indices, merge profiles once and preserve the original wall',()=>{
 const sites=[1,2,3].map(id=>({id,levels:[{ord:1},{ord:2}],floor_y:[0,3]}))
 const wall={building_id:1,cut_role:'structure',category:'wall',upper_shell_y:6,cut_floor:0}
 const meta={instances:[{},wall]}
 assert.deepEqual(indexDecks(meta,sites).shells,[])
 for(const row of [[1,1,0],[1,4,0],[1,2,2],[0,2,0],[1,2,-1],[1,2]]){
  assert.throws(()=>indexDecks({...meta,shell_cuts_v1:[row]},sites))
 }
 const {shells,size}=indexDecks({...meta,shell_cuts_v1:[[1,2,0],[1,3,1]]},sites)
 const [owner,a,b]=sites.map((b,i)=>({b,i:i===2?1:0,rim:i+2,l:{low:i+.5}}))
 const gates=selectShells(shells,[a,b,owner],a)
 assert.equal(gates.size,1)
 assert.deepEqual(gates.get(wall.shellSlot),{ids:new Set([2,3,1]),top:2,low:1.5})
 const table=new Float32Array(size*4)
 writeShells(table,gates)
 assert.deepEqual([0,1,2,3].map(j=>table[(wall.shellSlot+j)*4]),[3,2,3,1])
 assert.equal(selectShells(shells,[b],b).size,1)
 for(const levels of [[],[owner],[{...a,i:1}]]){
  table.fill(0)
  writeShells(table,selectShells(shells,levels,levels[0]))
  assert.ok(table.every(n=>!n))
 }
 assert.deepEqual([wall.building_id,wall.cut_floor,wall.upper_shell_y],[1,0,6])
})
test('deck references retain original identity and reject aliases and invalid indices',()=>{
 const b={id:7,levels:[{}],floor_cut_y:[-2]}
 const meta={instances:[{building_id:0},{building_id:9}],cut_links_v1:[[1,7,0]]}
 indexDecks(meta,[b])
 assert.equal(meta.instances[0].deckSlot,undefined)
 assert.equal(meta.instances[1].building_id,9)
 for(const row of [[0,6,0],[1,7,-1],[2,7,0],[0,7,1],[0,7,0.1],[0,7]]){
  assert.throws(()=>indexDecks({...meta,cut_links_v1:[row]},[b]))
 }
})

test('small unowned props use projected hysteresis, reuse full cells and keep structures',()=>{
 const s=spatialIndex(),g=new T.BufferGeometry(),cam=new T.PerspectiveCamera(42,1,.1,3000)
 g.setIndex([0,1,2,3,4,5,6,7,8])
 const mesh=new T.Mesh(g)
 s.add(mesh,['prop','prop','floor'].map((category,i)=>({category,indices:3,cut_role:'interior_prop',building_id:i===1?9:0,aabb_min:[0,0,0],aabb_max:[1,1,1]})))
 function at(d,focus=0,h=900){
  cam.position.z=d;cam.updateMatrixWorld()
  return s.update(cam,cam.position,focus,false,0,h)
 }
 assert.equal(at(500).visible,1)
 assert.equal(at(490).scanned,0)
 assert.equal(at(490,9).visible,2)
 assert.equal(at(130).visible,1)
 assert.equal(at(110).visible,3)
 assert.equal(at(130).visible,3)
 assert.equal(at(155).visible,1)
 assert.equal(at(155,0,1800).visible,1)
 assert.equal(at(500).visible,1)
 cam.rotation.y=Math.PI
 assert.equal(at(500).visible,0)
 cam.rotation.y=0
 assert.equal(at(500).visible,1)
 assert.equal(mesh.geometry.index.array[0],6)
})

test('full screen keeps reference detail ranges, including hysteresis and owner exemptions',()=>{
 const run=h=>{
  const s=spatialIndex(),g=new T.BufferGeometry(),cam=new T.PerspectiveCamera(42,1,.1,3000)
  g.setIndex(Array.from({length:15},(_,i)=>i))
  const mesh=new T.Mesh(g)
  s.add(mesh,['prop','prop','wall','vehicle','floor'].map((category,i)=>({
   category,indices:3,cut_role:'interior_prop',building_id:i+1,aabb_min:[0,0,0],aabb_max:[1,1,1]
  })))
  const linked=new Map([[2,1]])
  return [60,100,110,135,160,200,140,115,105,80].map(d=>{
   cam.position.z=d;cam.updateMatrixWorld()
   return s.update(cam,cam.position,0,false,0,h,linked).visible
  })
 }
 const reference=run(844)
 assert.deepEqual(run(1384),reference)
 assert.deepEqual(run(2160),reference)
 assert.equal(reference[5],4)
 assert.equal(reference.at(-1),5)
 assert.equal(run(500)[3],4)
})

async function sheltered({open=false,hole=false,above=false,owner=1,fade=false,ord=1,category='prop'}={}){
 const site={id:owner,box:[0,-12,24,12],footprint:[[[[0,-12],[24,-12],[24,12],[0,12]]]],levels:[{ord,y:0}]}
 const prop={i:{category,cut_role:'interior_prop',building_id:owner,cut_floor:0,indices:3,
  aabb_min:[11,above?6:0,-1],aabb_max:[13,above?7:1,1]}}
 const g=new T.BufferGeometry(),positions=[],indices=[]
 function rect(x,z,X,Z){
  const n=positions.length/3
  positions.push(x,0,z,X,0,z,X,0,Z,x,0,Z)
  indices.push(n,n+1,n+2,n,n+2,n+3)
 }
 if(hole){
  rect(-12,-12,-2,12);rect(2,-12,12,12);rect(-2,-12,2,-2);rect(-2,2,2,12)
 }else rect(-12,-12,12,12)
 g.setAttribute('position',new T.Float32BufferAttribute(positions,3))
 g.setIndex(indices)
 const lid={g,mt:new T.Matrix4().makeTranslation(12,5,0),anchor:fade,
  i:{category:'roof',cut_role:'overhead',building_id:owner,aabb_min:[0,5,-12],aabb_max:[24,5,12]}}
 await prepareInteriors([site],{repeated:[[prop]],chunks:open?[]:[[lid]],facades:[]})
 return {...prop.i,cover:prop.cover}
}

test('only actual opaque coverage can hide a surveyed interior prop',async()=>{
 assert.ok((await sheltered()).cover)
 await assert.rejects(prepareInteriors([],{},AbortSignal.abort()),{name:'AbortError'})
 for(const opt of [{owner:0},{open:true},{hole:true},{above:true},{fade:true},{ord:-1},
  {category:'door'},{category:'window'},{category:'wall'},{category:'vehicle'}]){
  assert.equal((await sheltered(opt)).cover,undefined,JSON.stringify(opt))
 }
})

test('indoor culling releases immediately for cuts, focus, near views and oblique sight lines',async()=>{
 const s=spatialIndex(),g=new T.BufferGeometry(),cam=new T.PerspectiveCamera(42,1,.1,1500)
 g.setIndex([0,1,2])
 const mesh=new T.Mesh(g),links=new Map()
 mesh.layers.enable(1)
 s.add(mesh,[await sheltered()])
 function at(y,z,focus=0,exterior=true,light=false){
  cam.position.set(-12,y,z);cam.lookAt(-12,0,0);cam.updateMatrixWorld()
  return s.update(cam,cam.position,focus,light,0,1384,links,exterior)
 }
 assert.equal(at(140,40).culledIndoor,1)
 assert.equal(mesh.visible,false)
 assert.equal(at(140,40).scanned,0)
 assert.equal(at(140,40,0,true,true).visible,1)
 assert.equal(at(140,40).visible,0)
 assert.equal(at(140,40,1).visible,1)
 assert.equal(at(140,40).visible,0)
 links.set(1,2)
 assert.equal(at(140,40).visible,1)
 links.clear()
 assert.equal(at(140,40).visible,0)
 assert.equal(at(140,40,0,false).visible,1)
 assert.equal(at(100,0).visible,0)
 assert.equal(at(94,0).scanned,0)
 assert.equal(at(89,0).visible,1)
 assert.equal(at(8,10).visible,1)
 assert.equal(at(105,0).visible,0)
 assert.equal(at(105,310).visible,1)
})

test('90 to 230 m zoom reuses full cells despite near-plane focal roundoff',()=>{
 const cam=new T.PerspectiveCamera(42,2560/1384),s=spatialIndex(),g=new T.BufferGeometry()
 g.setIndex([0,1,2])
 s.add(new T.Mesh(g),[{category:'wall',cut_role:'structure',building_id:1,
  aabb_min:[0,0,0],aabb_max:[2,2,2],indices:3}])
 const samples=new Set()
 let rescans=0
 function at(range){
  Object.assign(cam,surveyDepth(range,0,0,[[-500,-500],[500,500]]))
  cam.position.z=range
  cam.updateProjectionMatrix()
  cam.updateMatrixWorld()
  samples.add(cam.projectionMatrix.elements[5]*422)
  const result=s.update(cam,cam.position,0,false,0,1384)
  assert.equal(result.visible,1)
  return result.scanned
 }
 assert.equal(at(90),1)
 for(let i=1;i<=144;i++)rescans+=at(230-Math.abs(i-72)*140/72)
 assert.ok(samples.size>1)
 assert.equal(rescans,0)
 cam.zoom=1.01
 assert.equal(at(90),1)
})

test('mixed cells reuse up to the nearest threshold, not beyond accumulated motion',()=>{
 const cam=new T.PerspectiveCamera(42,1,.1,3000),s=spatialIndex(),g=new T.BufferGeometry()
 g.setIndex([0,1,2,3,4,5])
 const mesh=new T.Mesh(g),linked=new Map()
 s.add(mesh,[0,40].map((z,i)=>({category:'prop',cut_role:'interior_prop',building_id:i+1,
  aabb_min:[0,0,z],aabb_max:[1,1,z+1],indices:3})))
 function at(z,h=1384){
  cam.position.z=z;cam.updateMatrixWorld()
  return s.update(cam,cam.position,0,false,0,h,linked)
 }
 assert.equal(at(165).visible,1)
 const version=g.index.version
 for(let z=166;z<=174;z++)assert.equal(at(z).scanned,0)
 assert.equal(g.index.version,version)
 assert.equal(at(176).visible,0)
 linked.set(1,1)
 assert.equal(at(176).visible,1)
 assert.equal(g.index.array[0],0)
 linked.clear();linked.set(2,1)
 assert.equal(at(176).visible,1)
 assert.equal(g.index.array[0],3)
 linked.clear()
 assert.equal(at(176).visible,0)
 assert.equal(at(148).visible,1)
 assert.equal(at(153).visible,1)
 assert.equal(at(153,500).visible,0)
 cam.rotation.y=Math.PI
 assert.equal(at(80).active,0)
 cam.rotation.y=0
 assert.equal(at(80).visible,2)
})

test('camera cache survives a light pass and invalidates on cut and frustum changes',()=>{
 const fx=shaders(),u=fx.u,s=spatialIndex(u),cam=new T.PerspectiveCamera(42,1,.1,500)
 const g=new T.BufferGeometry(),mesh=new T.Mesh(g)
 g.setIndex([0,1,2]);mesh.layers.enable(1)
 s.add(mesh,[{indices:3,building_id:3,role:1,aabb_min:[-5,2,0],aabb_max:[5,3,1]}])
 u.house.value=3;u.cutY.value=3.6;u.lowY.value=.68;u.peel.value=0
 u.rear.value.set(0,0,1,0)
 cam.position.z=10;cam.updateMatrixWorld()
 const draw=()=>s.update(cam,cam.position,3)
 assert.equal(draw().visible,1)
 s.update(cam,cam.position,3,true)
 assert.equal(draw().scanned,0)
 u.peel.value=1
 assert.equal(draw().visible,0)
 assert.equal(draw().culledLevel,1)
 u.rear.value.set(0,0,0,1)
 assert.equal(draw().visible,1)
 cam.position.x=20;cam.updateMatrixWorld()
 assert.equal(draw().visible,0)
 cam.position.x=0;cam.updateMatrixWorld()
 assert.equal(draw().visible,1)
 fx.dispose()
})

test('opaque sort follows the visible depth bounds without changing reserved passes',()=>{
 const solid=new T.MeshBasicMaterial(),s=spatialIndex(undefined,solid),cam=new T.PerspectiveCamera(42,1,.1,900)
 function add(z,order=0){
  const g=new T.BufferGeometry(),mesh=new T.Mesh(g,solid)
  g.setIndex([0,1,2]);mesh.renderOrder=order
  s.add(mesh,[{indices:3,aabb_min:[0,0,z],aabb_max:[1,1,z+1]}])
  return mesh
 }
 const a=add(0),b=add(150),pass=add(20,1001)
 cam.position.z=300;cam.updateMatrixWorld();s.update(cam,cam.position,0)
 assert.ok(b.renderOrder<a.renderOrder)
 cam.position.z=-300;cam.rotation.y=Math.PI;cam.updateMatrixWorld()
 assert.equal(s.update(cam,cam.position,0).scanned,0)
 assert.ok(a.renderOrder<b.renderOrder)
 assert.equal(pass.renderOrder,1001)
})

test('table follows concave survey edges and disjoint components, only rejects fully outside mirrored boxes',()=>{
 const grid=perimeter([[[10,0],[60,0],[60,12],[21,12],[21,50],[10,50]],
  [[72,30],[72,38],[81,38],[81,30]]],()=>3)
 const outside=(x,z,margin=2,r=.1)=>grid.outside(new T.Box3(
  new T.Vector3(-x-r,-100,z-r),new T.Vector3(-x+r,50,z+r)),margin)
 assert.equal(outside(15,24),false)
 assert.equal(outside(-15,24),true)
 assert.equal(outside(45,30),true)
 assert.equal(outside(76,32),false)
 assert.equal(outside(62,3),false)
 assert.equal(outside(64,5,5),false)
 assert.equal(outside(58,24,2,14),false)
 const lines=surveyOutline(grid,()=>3,2)
 assert.ok(lines.length&&lines.length%6===0)
 assert.ok(lines.every(Number.isFinite))
 for(let i=0;i<lines.length;i+=6)assert.ok(Math.hypot(lines[i]-lines[i+3],lines[i+2]-lines[i+5])<grid.step*1.5)
})

test('sloping ground reaches one horizontal rim with a four-segment roundover and common base below the basement',()=>{
 const grid=perimeter([[[2,0],[35,0],[35,22],[2,22],[2,0]]],(x,z)=>x*.5-z*.25)
 for(const rimElevation of [-3,0,5]){
  const {g,base,top,outer}=rimGeometry(grid,{margin:2,rimWidth:7,skirtDepth:16,bevel:.7,rimElevation},-24)
  assert.equal(top,grid.level+rimElevation)
  assert.equal(base,-40)
  assert.equal(outer,9)
  const {position:p,rim:r,arc}=g.attributes
  const arcLengths=new Set()
  for(let i=0;i<arc.count;i++)if(arc.getY(i)>0){
   assert.ok(arc.getX(i)>=0&&arc.getX(i)<=arc.getY(i))
   arcLengths.add(arc.getY(i))
  }
  assert.ok([...arcLengths].some(len=>len>150))
  for(let i=0;i<g.index.count;i+=3){
   const a=g.index.array.slice(i,i+3)
   if(r.getY(a[0])<=-4)continue
   if(r.getY(a[0])<0){
    assert.ok(a.every(j=>r.getX(j)===2),'vertical cap only, no synthetic soil in the margin')
    assert.ok(a.some(j=>r.getY(j)===-2))
   }
  }
  const heights=new Set(),strata=new Set()
  const bands=Array.from({length:5},(_,i)=>outer-.7*(1-Math.sin(i*Math.PI/8)))
  for(const d of bands)assert.ok(g.index.array.some(i=>Math.abs(r.getX(i)-d)<.00001))
  let bottom=0
  for(const i of g.index.array){
   const y=p.getY(i),v=r.getY(i)
   assert.ok(Number.isFinite(y))
   if(v===1||v===-4)heights.add(y)
   if(v===-1)strata.add(y)
   if(v===0||v===-5||v===-2){bottom++;assert.equal(y,base)}

  }
  assert.deepEqual([...heights],[Math.fround(top)])
  assert.ok(bottom&&strata.size>50)
  g.dispose()
 }
})

test('moving a cut margin invalidates stationary visibility in both shadow and colour streams',()=>{
 const scene=spatialIndex(),cam=new T.PerspectiveCamera(42,1,.1,900)
 const mesh=new T.Mesh(new T.BufferGeometry(),new T.MeshBasicMaterial())
 mesh.geometry.setIndex([0,1,2])
 scene.add(mesh,[{indices:3,aabb_min:[0,0,0],aabb_max:[1,1,1]}])
 cam.position.z=10;cam.updateMatrixWorld()
 for(const reject of [undefined,()=>true,()=>false,()=>true,undefined]){
  scene.setBoundary(reject)
  for(const shadow of [false,true,false]){
   const result=scene.update(cam,cam.position,0,shadow)
   assert.equal(result.visible,reject?.()?0:1)
  }
 }
})

test('sand table respects sloped water, land above water and dry islands',()=>{
 const water=waterline([{plane_y_xz:[.25,.5,1],footprint:[[
  [[0,-8],[12,-8],[12,9],[0,9]],
  [[2,-3],[3,-3],[3,3],[2,3]]
 ]]}])
 assert.equal(water(6,-1,-4),2)
 assert.equal(water(6,-1,8),8)
 assert.equal(water(2.5,-1,-4),-4)
 assert.equal(water(18,-1,null),null)
})

test('black walnut loads bundled colour and linear PBR channels and invalidates only once',async()=>{
 const {walnutMaps,channels}=await import('../ui/v3/walnut.mjs')
 const callbacks=[],urls=[]
 let ready=0,disposed=0
 const loader={load(url,done){
  urls.push(url)
  callbacks.push(done)
  const texture=new T.Texture()
  texture.addEventListener('dispose',()=>disposed++)
  return texture
 }}
 const wood=walnutMaps(()=>ready++,loader)
 for(const [key,file] of Object.entries(channels)){
  assert.ok(urls.includes('./textures/walnut/'+file))
  const texture=wood.uniforms[key].value
  assert.equal(texture.colorSpace,key==='map'?T.SRGBColorSpace:T.NoColorSpace)
  assert.equal(texture.wrapS,T.RepeatWrapping)
  assert.equal(texture.wrapT,T.RepeatWrapping)
 }
 callbacks.pop()();callbacks.pop()()
 assert.equal(ready,0)
 callbacks.pop()()
 assert.equal(ready,1)
 assert.equal(wood.uniforms.woodReady.value,true)
 wood.dispose()
 const cancelled=walnutMaps(()=>ready++,loader)
 cancelled.dispose()
 callbacks.forEach(done=>done())
 assert.equal(ready,1)
 assert.equal(disposed,6)
})

test('simple frame closes narrow bays without changing gameplay or exact and rectangular options',async()=>{
 const {frameRings}=await import('../ui/v3/outline.mjs')
 const raw=[[[0,0],[80,0],[80,30],[45,30],[45,8],[38,8],[38,30],[0,30]]]
 const copy=structuredClone(raw)
 const simple=frameRings(raw,'simple',true)
 assert.equal(simple.length,1)
 assert.ok(simple[0].length<raw[0].length)
 const at=(rings,x,z)=>perimeter(rings,()=>0).outside({min:{x:-x,z},max:{x:-x,z}},.1)
 assert.equal(at(simple,41.5,23),false)
 assert.ok(simple[0].every(([x,z])=>z>=28||z<2))
 assert.deepEqual(frameRings(raw,'rect',true),[[[0,0],[80,0],[80,30],[0,30]]])
 assert.equal(frameRings(raw,'exact',true),raw)
 assert.deepEqual(raw,copy)
 assert.equal(frameRings([...raw,[[140,0],[150,0],[150,8],[140,8]]],'simple',true).length,1)
})

test('rim relief smooths local spikes, retains broad slopes and respects a constant datum',async()=>{
 const {elevationGuide}=await import('../ui/v3/elevation.mjs')
 const bounds=[[[0,0],[160,0],[160,100],[0,100]]]
 const flat=elevationGuide(perimeter(bounds,()=>-6.25))(10)
 for(const x of [-15,0,50,160,175])assert.ok(Math.abs(flat(x,0)+6.25)<.0001)
 const guide=elevationGuide(perimeter(bounds,x=>x*.1+(Math.abs(x-80)<3?8:0)))
 const peak=guide(1)(80,0)
 const smooth=guide(10)
 assert.ok(peak>smooth(80,0)+2)
 assert.ok(smooth(140,0)-smooth(20,0)>9)
})

test('continuous walnut covers simplified bays up to the survey with no exposed liner step',async()=>{
 const {finishFrame,distanceAt}=await import('../ui/v3/rim.mjs')
 const raw=perimeter([[[4,4],[45,4],[45,30],[4,30]]],()=>2)
 const frame=finishFrame(perimeter([[[0,0],[50,0],[50,36],[0,36]]],()=>0),raw)
 const {g,base}=rimGeometry(frame,{margin:2,rimWidth:5,skirtDepth:10,bevel:.25,rimElevation:3},-21,()=>null,raw)
 assert.equal(base,-31)
 const {rim,position}=g.attributes
 const tags=new Set()
 for(const i of g.index.array){
  const tag=rim.getY(i)
  tags.add(tag)
  if(tag===0||tag===-5)assert.equal(position.getY(i),base)
  if(tag===-1)assert.equal(rim.getX(i),2)
  if(tag===-4)assert.ok(Math.abs(distanceAt(raw,position.getX(i),position.getZ(i))-1.94)<.13)
 }
 for(const t of [-5,-4,-2,-1,0,1])assert.ok(tags.has(t))
 assert.ok(!tags.has(-6)&&!tags.has(-3))
 // Probe right through the former join at x=-2. Only the common top is hit.
 const mesh=new T.Mesh(g,new T.MeshBasicMaterial({side:T.DoubleSide}))
 const ray=new T.Raycaster(new T.Vector3(),new T.Vector3(0,-1,0))
 for(let x=-3.5;x<2.05;x+=.125){
  ray.ray.origin.set(x,20,15)
  const hits=ray.intersectObject(mesh)
  assert.ok(hits.length&&Math.abs(hits[0].point.y-4.55)<1e-4,'at '+x)
 }
 mesh.material.dispose()
 g.dispose()
})

test('oblique survey edges stay straight through zero on CPU and half-float texture',async()=>{
 const {distanceAt,finishFrame}=await import('../ui/v3/rim.mjs')
 const {distanceTexture}=await import('../ui/v3/diorama.mjs')
 const grid=perimeter([[[0,0],[80,60],[20,140],[-60,80]]],()=>0)
 const texture=distanceTexture(grid)
 assert.equal(texture.type,T.HalfFloatType)
 const gpu={...grid,field:Float32Array.from(texture.image.data,v=>255*T.DataUtils.fromHalfFloat(v))}
 const outer=finishFrame(grid)
 assert.ok(outer.field.every(Number.isFinite))
 for(let t=10;t<90;t+=.13){
  for(const d of [-.08,0,.04,.5,2]){
   const x=t*.8+d*.6,z=t*.6-d*.8
   assert.ok(Math.abs(distanceAt(grid,x,z)-d)<1e-5)
   assert.ok(Math.abs(distanceAt(gpu,x,z)-d)<.003)
  }
 }
 texture.dispose()
})

test('inner and outer walnut lips have tangent quarter rounds, including sites without terrain',async()=>{
 const {finishFrame}=await import('../ui/v3/rim.mjs')
 const raw=perimeter([[[0,0],[80,0],[80,40],[0,40]]],()=>0)
 const source=finishFrame(raw,null,true),frame=finishFrame(source)
 for(const surface of [()=>-2,null]){
  const {g}=rimGeometry(frame,{margin:2,rimWidth:5.5,skirtDepth:9,bevel:.28,rimElevation:0},-21,surface,source)
  const {innerArc,rim,position,facing}=g.attributes
  const edge=surface===null?-.08:1.94
  const strip=Array.from(new Set(g.index.array)).filter(i=>rim.getY(i)===1&&position.getX(i)>10&&position.getX(i)<60)
  for(let k=0;k<=4;k++){
   const t=Math.sin(Math.PI*k/8),offset=.28*(1-t)
   const inner=strip.find(i=>Math.abs(position.getZ(i)+edge+offset)<.001)
   assert.ok(inner!==undefined&&Math.abs(innerArc.getX(inner)-t)<.0001)
   if(k)assert.ok(facing.getY(inner)>.999)
   const outer=strip.find(i=>Math.abs(position.getZ(i)+7.5-offset)<.001)
   assert.ok(outer!==undefined&&innerArc.getX(outer)===0)
   if(k)assert.ok(facing.getY(outer)<-.999)
  }
  g.dispose()
 }
})

test('contact rounding smooths concave corners outwards without cutting the playable footprint',async()=>{
 const {finishFrame,distanceAt}=await import('../ui/v3/rim.mjs')
 const grid=perimeter([[[0,0],[80,0],[80,30],[40,30],[40,80],[0,80]]],()=>0)
 const rounded=finishFrame(grid,null,true)
 assert.ok(rounded.field.every((d,i)=>d<=grid.field[i]))
 assert.ok(distanceAt(rounded,42,32)<distanceAt(grid,42,32)-.1)
})

test('default arc-length smoothing rejects a track dip across the loop seam but follows a long grade',async()=>{
 const {elevationGuide}=await import('../ui/v3/elevation.mjs')
 const {defaultGrainSpan,defaultSmoothing}=await import('../ui/v3/diorama.mjs')
 assert.equal(defaultGrainSpan,.64)
 assert.equal(defaultSmoothing,32)
 const ring=[[200,0],[400,0],[400,240],[0,240],[0,0]]
 const guide=elevationGuide(perimeter([ring],x=>x*.05-(Math.abs(x-200)<5?3:0)))
 const at=guide(defaultSmoothing)
 assert.ok(at(200,0)>9.5&&at(200,0)<10)
 assert.ok(at(340,0)-at(60,0)>12)
 for(let x=175;x<225;x++)assert.ok(Math.abs(at(x+1,0)+at(x-1,0)-2*at(x,0))<.01)
 const flatter=guide(96)
 assert.ok(flatter(200,0)>9.7)
})

test('raised rectangular frame drops matching XZ pairs to one base independently of ground',async()=>{
 const {finishFrame}=await import('../ui/v3/rim.mjs')
 const source=finishFrame(perimeter([[[0,0],[60,0],[60,30],[42,30],[42,20],[0,20]]],()=>0),null,true)
 const rect=finishFrame(perimeter([[[-1,-3],[64,-3],[64,33],[-1,33]]],()=>0))
 const frame=ground=>rimGeometry(rect,{margin:2,rimWidth:5.5,skirtDepth:10,bevel:.28,rimElevation:26},-20,ground,source)
 const {g,base}=frame(()=>1)
 const varied=frame(x=>12*Math.sin(x*4)).g
 const {position,rim,arc,facing,axes}=g.attributes
 const idx=g.index.array
 let quads=0
 for(let i=0;i<idx.length;i+=3){
  if(rim.getY(idx[i])!==-4||rim.getY(idx[i+1])!==-4)continue
  const [a,b,A,c,B,d]=idx.subarray(i,i+6)
  assert.equal(c,b)
  assert.equal(d,A)
  for(const [p,q] of [[a,A],[b,B]]){
   assert.equal(rim.getY(q),-5)
   assert.equal(position.getY(q),base)
   for(const f of ['getX','getZ'])assert.equal(position[f](p),position[f](q))
   for(const field of [arc,facing,axes]){
    assert.equal(field.getX(p),field.getX(q))
    assert.equal(field.getY(p),field.getY(q))
   }
   assert.equal(position.getY(p),varied.attributes.position.getY(p))
  }
  assert.ok(Math.abs(Math.abs(arc.getX(a)-arc.getX(b))-Math.hypot(position.getX(a)-position.getX(b),position.getZ(a)-position.getZ(b)))<.0001)
  quads++
 }
 assert.ok(quads>100)
 g.dispose();varied.dispose()
})

test('fog uses one signed survey distance independent of terrain and frame settings',async()=>{
 const {fogEnvelope,fogDefaults}=await import('../ui/v3/diorama.mjs')
 const {distanceAt}=await import('../ui/v3/rim.mjs')
 const extent={playable:[[0,0],[80,0],[80,80],[0,80]],clip:[[[[-100,-100],[100,-100],[100,100],[-100,100]]]]}
 const {box,texture}=fogEnvelope(extent)
 assert.equal(texture.format,T.RedFormat)
 assert.equal(texture.type,T.HalfFloatType)
 assert.equal(texture.minFilter,T.LinearFilter)
 assert.equal(texture.magFilter,T.LinearFilter)
 const {width:w,height:h,data}=texture.image
 assert.equal(data.length,w*h)
 const grid={box,w,h,step:box.z/w,field:Float32Array.from(data,v=>T.DataUtils.fromHalfFloat(v)*255)}
 for(const z of [-32,-12,-1,0,.25,4,12])assert.ok(Math.abs(distanceAt(grid,40,z)+z)<.04)
 const {fogStart,fogWidth}=fogDefaults
 assert.equal(fogStart,0)
 assert.equal(fogWidth,1.8)
 texture.dispose()
})

test('fog closes small survey notches and smooths the closing corner without rounding off long straights',async()=>{
 const {fogOutline}=await import('../ui/v3/outline.mjs')
 const ring=[[0,0],[39.5,0],[40,1],[40.5,0],[80,0],[80,80],[0,80]]
 const loop=fogOutline({playable:ring})
 const notch=loop.filter(([x,z])=>x>30&&x<50&&z<5)
 assert.ok(notch.length&&Math.max(...notch.map(q=>q[1]))<.4)
 assert.ok(loop.every(([x,z])=>Math.hypot(x,z)>.5))
 assert.ok(loop.some(([x,z])=>x>4&&x<30&&Math.abs(z)<.02))
})

test('wet margin admits water and reefs only in the colour stream and restores mixed rows after a pick',()=>{
 const fx=shaders(),index=spatialIndex(fx.u,fx.solid)
 const rows=['water','road','water','water','rock'].map((category,j)=>({
  category,role:1,building_id:0,indices:3,aabb_min:[j*5,0,0],aabb_max:[j*5+1,1,1]
 }))
 const g=new T.BufferGeometry().setIndex(Array.from({length:15},(_,i)=>i))
 const mesh=new T.Mesh(g,fx.solid)
 mesh.layers.enable(1)
 index.add(mesh,rows)
 const cam=new T.OrthographicCamera(-50,50,50,-50,.1,200)
 cam.position.set(0,5,50);cam.updateMatrixWorld()
 const rejected=box=>box.max.x<0,dry=box=>box.max.x===-5||box.max.x===-15
 const ids=()=>[...g.index.array.slice(0,g.drawRange.count)].filter(n=>n%3===0).map(n=>n/3)
 try{
  fx.u.boardMist.value.set(0,1.8)
  index.setBoundary(rejected,dry)
  const update=shadow=>index.update(cam,cam.position,0,shadow)
  assert.equal(update(false).visible,3)
  assert.deepEqual(ids(),[0,2,4])
  assert.equal(update(true).visible,1)
  assert.deepEqual(index.withPick(ids),[0])
  assert.deepEqual(ids(),[0,2,4])
  assert.throws(()=>index.withPick(()=>{throw Error('cancelled')}),/cancelled/)
  assert.deepEqual(ids(),[0,2,4])
  fx.u.boardMist.value.set(0,0)
  index.setBoundary(rejected)
  assert.equal(update(false).visible,1)
  assert.deepEqual(ids(),[0])
 }finally{g.dispose();fx.dispose()}
})

test('water extension needs a wet bank, not a sea hidden behind a dry cliff',async()=>{
 const {shoreContact,waterline}=await import('../ui/v3/rim.mjs')
 const {fogField}=await import('../ui/v3/fog-field.mjs')
 const field=fogField({playable:[[0,0],[100,0],[100,100],[0,100]]})
 const box=new T.Vector4().fromArray(field.box)
 const wet=waterline([{y:0,footprint:[[[[94,0],[150,0],[150,100],[108,100],[108,50],[94,50]]]]}])
 const mask=shoreContact({...field,box},wet,28)
 const at=(x,z)=>mask[Math.floor((z-box.y)/field.step)*field.w+Math.floor((x-box.x)/field.step)]
 for(const x of [103,110,124]){
  assert.equal(at(x,25),255)
  assert.equal(at(x,75),0)
 }
 const cliff=shoreContact({...field,box},wet,28,()=>8)
 assert.ok(!cliff.some(Boolean))
})

test('coastal relief needs nearby exposed water as well as a wet survey edge',async()=>{
 const {shoreContact}=await import('../ui/v3/rim.mjs')
 const {fogField}=await import('../ui/v3/fog-field.mjs')
 const {fogEnvelope}=await import('../ui/v3/diorama.mjs')
 const extent={playable:[[0,0],[100,0],[100,100],[0,100]]}
 const field=fogField(extent),original=field.data.slice()
 const {box,texture,outside}=fogEnvelope(extent,field)
 try{
  // Sea plane continues underneath a dry headland.
  const coast=shoreContact({...field,box},()=>0,28,(x,z)=>x>106?6:0)
  const at=x=>coast[Math.floor((50-box.y)/field.step)*field.w+Math.floor((x-box.x)/field.step)]
  const tile=x=>new T.Box3(new T.Vector3(-x-1,0,49),new T.Vector3(-x,1,51))
  assert.equal(at(108),255)
  assert.ok(at(111)>0&&at(111)<255)
  assert.equal(at(116),0)
  assert.equal(outside(tile(108),1.8),true)
  assert.equal(outside(tile(108),28,coast),false)
  assert.equal(outside(tile(116),28,coast),true)
  assert.deepEqual(field.data,original)
 }finally{texture.dispose()}
})

test('a surveyed quay can stop short of the water without leaving a dark seam',async()=>{
 const {shoreContact}=await import('../ui/v3/rim.mjs')
 const {fogField}=await import('../ui/v3/fog-field.mjs')
 const field=fogField({playable:[[0,0],[100,0],[100,100],[0,100]]})
 const box=new T.Vector4().fromArray(field.box)
 const water=x=>x>=106?0:undefined
 const mask=shoreContact({...field,box},water,28,x=>106-x)
 const at=x=>mask[Math.floor((50-box.y)/field.step)*field.w+Math.floor((x-box.x)/field.step)]
 for(const x of [101,104,106,112,125])assert.equal(at(x),255)
 const detached=shoreContact({...field,box},x=>x>=124?0:undefined,28,x=>124-x)
 assert.ok(!detached.some(Boolean))
})

test('the visual flood fills enclosed lake beds and supported pockets but never an open U or a void',async()=>{
 const {visualMask}=await import('../ui/v3/rim.mjs')
 const {waterFog}=await import('../ui/v3/shader.mjs')
 const {fogEnvelope}=await import('../ui/v3/diorama.mjs')
 const w=101,h=93,at=(x,z)=>z*w+x,half=d=>T.DataUtils.toHalfFloat(d/25.5)
 const data=new Uint16Array(w*h).fill(half(36)),wet=new Uint8Array(w*h)
 const field={w,h,data,step:1,box:new T.Vector4(-.5,-.5,w,h)}
 for(let x=10;x<=90;x++)for(let z=6;z<=86;z++){
  const r=Math.min(x-10,90-x,z-6,86-z),p=at(x,z)
  if(!r&&z!==6)data[p]=half(-1)
  else if(r<=28){data[p]=half(r+1);wet[p]=255}
 }
 const snapshot=data.slice(),prior=wet.slice()
 const supported=(x,z)=>!(z===46&&x===50)
 const filled=visualMask(field,wet,waterFog,supported)
 assert.equal(filled[at(50,46)],0)
 for(const z of [7,20,32,36,47,59,68])assert.equal(filled[at(50,z)],255)
 assert.deepEqual(data,snapshot)
 assert.deepEqual(wet,prior)
 const {outside,texture}=fogEnvelope({}, {...field,box:field.box.toArray()})
 const tile=new T.Box3(new T.Vector3(-50,0,42),new T.Vector3(-49,1,43))
 try{
  assert.equal(outside(tile,1.8),true)
  assert.equal(outside(tile,28,filled),false)
 }finally{texture.dispose()}
 // One unsupported seam to the frame keeps even a deep bay exterior.
 const open=visualMask(field,wet,waterFog,(x,z)=>x!==50||z>35)
 assert.equal(open[at(51,46)],0)
 assert.equal(open[at(50,12)],0)
})

test('an exposed coast keeps its full-colour shoulder and smooth outer fade on all four edges',async()=>{
 const {visualMask}=await import('../ui/v3/rim.mjs')
 const {waterFog}=await import('../ui/v3/shader.mjs')
 const w=89,h=w,data=new Uint16Array(w*h),wet=new Uint8Array(w*h).fill(255)
 const at=(x,z)=>z*w+x
 for(let x=0;x<w;x++)for(let z=0;z<h;z++)
  data[at(x,z)]=T.DataUtils.toHalfFloat((Math.max(Math.abs(x-44),Math.abs(z-44))-10)/25.5)
 const field={data,w,h,step:1,box:new T.Vector4(0,0,w,h)}
 const weights=visualMask(field,wet,waterFog,()=>true)
 for(const dir of [1,-1,w,-w]){
  const value=d=>weights[at(44,44)+dir*(10+d)]
  assert.equal(value(10),255)
  assert.ok(Math.abs(value(19)-128)<2)
  assert.equal(value(28),0)
  assert.equal(value(33),0)
 }
})

test('only a native terrain face, water polygon or transformed triangle can support a fill',async()=>{
 const {visualSupport}=await import('../ui/v3/rim.mjs')
 const g=new T.BufferGeometry().setIndex([0,1,2])
 g.setAttribute('position',new T.Float32BufferAttribute([0,0,0,4,0,0,0,0,4],3))
 const i={aabb_min:[10,2,10],aabb_max:[14,2,14]}
 const plan={chunks:[[{g,i,mt:new T.Matrix4().makeTranslation(10,2,10)}]],facades:[],repeated:[]}
 const land={bounds:{},height:()=>-6,surface:x=>x===1?0:null}
 const ok=visualSupport(land,x=>x===2?0:undefined,plan)
 try{
  assert.ok(ok(1,3)&&ok(2,3)&&ok(11,11))
  assert.ok(!ok(13,13)&&!ok(4,4))
  land.queryOnly=true
  assert.equal(ok(1,3),false)
 }finally{g.dispose()}
})

test('water uses the existing survey field beyond the ordinary 1.8 m band',async()=>{
 const {waterFog}=await import('../ui/v3/shader.mjs')
 const {fogEnvelope}=await import('../ui/v3/diorama.mjs')
 const {outside,texture}=fogEnvelope({playable:[[0,0],[80,0],[80,80],[0,80]]})
 const tile=x=>new T.Box3(new T.Vector3(-x-1,0,20),new T.Vector3(-x,1,22))
 try{
  assert.equal(roadSurface({category:'water'}),2)
  assert.notEqual(roadSurface({category:'bridge'}),2)
  assert.ok(waterFog.start>=8&&waterFog.start<=12)
  assert.ok(waterFog.end>=24&&waterFog.end<=30)
  assert.equal(outside(tile(90),1.8),true)
  assert.equal(outside(tile(105),waterFog.end),false)
  assert.equal(outside(tile(112),waterFog.end),true)
 }finally{texture.dispose()}
})

test('fog keeps an exterior facade with its shell, without rescuing a chain of scenery',()=>{
 const fx=shaders(),s=spatialIndex(fx.u)
 const tower={alpha:1}
 const row=(x,X,building_id=0,extra={})=>({aabb_min:[x,0,-1],aabb_max:[X,24,1],indices:3,role:1,category:'wall',building_id,...extra})
 const rows=[row(-3,1),row(1.2,6),row(6,10),row(-9,-4,7),row(12,13,7),
  row(14,18,8),row(-6,1,12,{tower}),row(18,20,0,{tower}),row(1,7,0,{role:0}),row(22,23,12)]
 const g=new T.BufferGeometry().setIndex(Array.from({length:3*rows.length},(_,i)=>i))
 const mesh=new T.Mesh(g,fx.solid)
 s.add(mesh,rows)
 const cam=new T.OrthographicCamera(-50,50,50,-50,.1,200)
 cam.position.set(0,5,50);cam.updateMatrixWorld()
 function visible(start,end){
  fx.u.boardMist.value.set(start,end)
  s.setBoundary(box=>box.max.x<0)
  s.update(cam,cam.position,0)
  return Array.from(g.index.array.slice(0,g.drawRange.count)).filter(i=>i%3===0).map(i=>i/3)
 }
 assert.deepEqual(visible(0,0),[0,3,6])
 assert.deepEqual(visible(-3,1),[0,1,3,4,6,7,9])
 assert.deepEqual(visible(-12,-6),[0,1,3,4,6,7,9])
 assert.deepEqual(visible(0,0),[0,3,6])
 g.dispose();fx.dispose()
})

test('fog rejects a detached block even when it shares a coarse tile with the survey',async()=>{
 const {fogEnvelope}=await import('../ui/v3/diorama.mjs')
 const {texture,outside}=fogEnvelope({playable:[[0,0],[80,0],[80,80],[0,80]],clip:[[[[-100,-100],[100,-100],[100,100],[-100,100]]]]})
 const block=(a,b)=>new T.Box3(new T.Vector3(-b,0,20),new T.Vector3(-a,42,60))
 assert.equal(outside(block(76,96),1),false)
 assert.equal(outside(block(83,96),1),true)
 assert.equal(outside(block(83,96),5),false)
 texture.dispose()
})

test('filtered fog never enters a surveyed corner or a narrow outward spur',async()=>{
 const {fogEnvelope}=await import('../ui/v3/diorama.mjs')
 const {distanceAt}=await import('../ui/v3/rim.mjs')
 const ring=[[0,0],[23.01,0],[23.12,-4],[23.23,0],[47.3,0],[58.2,32.7],[12,39.3]]
 const {texture,box}=fogEnvelope({playable:ring})
 const {width:w,height:h,data}=texture.image
 const grid={box,w,h,step:box.z/w,field:Float32Array.from(data,v=>T.DataUtils.fromHalfFloat(v)*255)}
 let a=ring.at(-1)
 for(const b of ring){
  const steps=Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/.01)
  for(let i=0;i<=steps;i++){
   const x=a[0]+(b[0]-a[0])*i/steps,z=a[1]+(b[1]-a[1])*i/steps
   assert.ok(distanceAt(grid,x,z)<=0)
  }
  a=b
 }
 assert.ok(distanceAt(grid,10,.2)<0)
 assert.ok(distanceAt(grid,10,-.2)>0)
 assert.ok(distanceAt(grid,10,-2)>1.8)
 texture.dispose()
})

test('production boundary preferences start in fog, validate tones and isolate winter',async()=>{
 const {parseBoundary}=await import('../ui/boundary.ts')
 const defaults={style:'fog',summer:'night',winter:'mist'}
 for(const value of [null,'{','{}','{"style":"wood","summer":"__proto__","winter":null}'])
  assert.deepEqual(parseBoundary(value),defaults)
 const custom={style:'walnut',summer:'charcoal',winter:'grey'}
 assert.deepEqual(parseBoundary(JSON.stringify(custom)),custom)
})

test('fog skips frame construction, respects both seasons and releases subscriptions and frame meshes',async()=>{
 const {sandTable}=await import('../ui/v3/diorama.mjs')
 const {boundary,setBoundary,tones}=await import('../ui/boundary.ts')
 const fx=shaders(),{u}=fx,scene=new T.Scene(),saved=boundary()
 const extent={playable:[[0,0],[80,0],[80,80],[0,80]],clip:[[[[-100,-100],[100,-100],[100,100],[-100,100]]]]}
 let sampled=0,invalidations=0,disposed=0
 const land={bounds:{minY:-1},height(){sampled++;return 0},surface(){return 0}}
 const table=sandTable({scene,u,land,water:(x,z,y)=>y,buildings:[],datum:0,extent,outline(){},change(){invalidations++}})
 try{
  assert.equal(scene.children.length,0)
  assert.equal(sampled,0)
  assert.deepEqual(u.boardMist.value.toArray(),[0,1.8])
  assert.equal(u.boardCut.value,2.3)
  assert.equal('#'+u.boardSky.value.getHexString(),tones.night)
  const tex=u.boardField.value
  tex.addEventListener('dispose',()=>disposed++)
  setBoundary({summer:'grey'})
  assert.equal(u.boardField.value,tex)
  assert.equal('#'+u.boardSky.value.getHexString(),tones.grey)
  u.winter.value=1;table.season()
  assert.equal('#'+u.boardSky.value.getHexString(),tones.mist)
  setBoundary({style:'slate'})
  assert.equal(disposed,1)
  assert.equal(scene.children.length,2)
  assert.ok(sampled>0)
  assert.equal(u.boardMist.value.y,0)
  for(const mesh of scene.children)mesh.geometry.addEventListener('dispose',()=>disposed++)
  setBoundary({style:'fog'})
  assert.equal(scene.children.length,0)
  assert.equal(disposed,3)
  assert.deepEqual(u.boardMist.value.toArray(),[0,1.8])
 }finally{
  table.dispose()
  const before=invalidations
  setBoundary(saved)
  assert.equal(invalidations,before)
  fx.dispose()
 }
})

test('opening clearance stays metric on diagonal banks without feathering or atlas growth',()=>{
 for(const step of [.03125,.0625,.125]){
  const w=192,h=128,mask=new Uint8Array(w*h),slope=.37
  for(let z=0;z<h;z++)for(let x=0;x<w;x++)mask[z*w+x]=Number(x+.5<64+slope*(z+.5))
  const before=mask.slice()
  const {field,islands}=openingField(mask,null,w,h,step)
  assert.equal(field.length,w*h/4)
  assert.equal(islands,null)
  assert.deepEqual(mask,before)
  // Interpolate the shader's zero crossing on each scanline. A hard
  // threshold on the input pixel grid would show repeated stair steps.
  const offsets=[]
  for(let y=4;y<h/2-4;y++){
   const row=field.subarray(y*w/2,(y+1)*w/2)
   const i=row.findIndex((d,j)=>j>12&&d>127.5)
   const t=(127.5-row[i-1])/(row[i]-row[i-1])
   const normal=(2*(i-.5+t)-64-slope*(2*y+1))*step/Math.hypot(1,slope)
   offsets.push(normal)
  }
  assert.ok(offsets.every(d=>Math.abs(d-.30)<.01+step*.25),[step,Math.min(...offsets),Math.max(...offsets)].join())
 }
})

test('inner islands survive and alpha-to-coverage is confined to the MSAA colour draw',()=>{
 const w=64,inner=new Uint8Array(w*w)
 for(let i=22;i<42;i++)inner.fill(255,w*i+22,w*i+42)
 const mask=inner.map(v=>v?0:1)
 const {islands}=openingField(mask,inner,w,w,.03125)
 assert.equal(islands[16*32+16],255)
 assert.equal(islands[16*32+9],0)
 for(const enabled of [true,false]){
  const fx=shaders(enabled)
  for(const m of [fx.solid,fx.ground,fx.facadeBase,fx.plants])assert.equal(m.alphaToCoverage,enabled)
  for(const m of [fx.depth,fx.depthGround,fx.depthPlants,fx.facadeDepth,fx.facade])assert.equal(m.alphaToCoverage,false)
  assert.match(fx.solid.fragmentShader,/fwidth\(edge\)/)
  assert.doesNotMatch(fx.solid.fragmentShader,/lit=mix\(lit,soilTint/)
  fx.dispose()
 }
})

test('aperture priority is shared across solid, terrain, shadow, picking and stencil',async()=>{
 const {sectionPass}=await import('../ui/v3/shader.mjs')
 const fx=shaders()
 for(const material of [fx.solid,fx.ground,fx.depth,fx.depthGround,fx.plants,fx.facade]){
  const fs=material.fragmentShader
  const cut=fs.indexOf('int opening=windowAt(')
  assert.ok(cut>0&&cut<fs.indexOf('if(deckSlot>0.)')&&cut<fs.indexOf('bool selected='))
  assert.ok(fs.indexOf('if(p.y<=hole.x)continue;')<cut)
  assert.ok(fs.includes('if(d<=0.)opening=j;'))
 }
 for(const slot of [0,4]){
  const pass=sectionPass(fx.u,0,slot)
  for(const node of pass.nodes){
   for(const material of [node.material,node.userData.pick].filter(Boolean)){
    assert.match(material.fragmentShader,/windowAt\(wp,cameraPosition,false,edge\)>=0\)discard/)
    material.dispose()
   }
   node.geometry.dispose()
  }
 }
 fx.dispose()
})

test('single basement aperture keeps outside ground doors and removes even a crossing neighbour door inside',()=>{
 const door={center:[0,1,0],size:[1,.08,2],axis_deg:90,canonical_id:2,ordinal:1,kind:'normal'}
 const frames=doorFrames([door,{...door,center:[3,1,0]},{...door,canonical_id:3},{...door,ordinal:-2,center:[0,-5,0]}],new T.Scene())
 const shape={box:[-1,-1,1,1],footprint:[[[[-1,-1],[1,-1],[1,1],[-1,1]]]]}
 const lower={b:{id:2},l:{ord:-2,shape,cut:-3}}
 const ground=id=>({b:{id},l:{ord:1,cut:3}})
 frames.sync(true,'lower',[ground(2),ground(3),lower],[lower])
 assert.deepEqual(frames.active.map(({door:d})=>d.center),[[3,1,0],[0,-5,0]])
 assert.equal(frames.mesh.count,6)
 frames.sync(true,'upper',[ground(2),ground(3)],[])
 assert.equal(frames.mesh.count,9)
})

test('one ordinal samples overlapping measured flights by XYZ and keeps the original void',()=>{
 const ring=(a,b)=>[[a,a],[b,a],[b,b],[a,b],[a,a]]
 const patch=y=>({ordinal:-1,floor_y:y,ceiling_y:y+3,floor_cut_y:y+1.8,low_cut_y:y+.68,
  footprint:[[ring(0,10),ring(1,2)]],triangles_xyz:[[[0,y,0],[10,y+5,0],[0,y,10]]]})
 const f=supportField([patch(4),patch(-2)])
 assert.equal(f.at(1.5,1.5,3),undefined)
 assert.equal(f.at(9,9,7),undefined)
 const point=f.at(4,2,.2)
 assert.equal(point.floor_y,0)
 assert.equal(point.ceiling_y,3)
 assert.ok(Math.abs(point.floor_cut_y-1.8)<1e-8)
 assert.ok(Math.abs(point.low_cut_y-.68)<1e-8)
 assert.equal(f.at(4,2,6.2).floor_y,6)
 assert.equal(f.at(4,2,4.5).floor_y,0)
 const level={ordinal:-1,floor_y:-2,ceiling_y:1,supportAt:f.at,footprint:[[ring(0,10)]]}
 const site={id:1,bounds:[0,0,10,10],levels:[level]}
 for(const y of [.1,6.1]){
  const p={x:4,z:2,y}
  assert.deepEqual(spawnLevel([site],p),{bid:1,floor:-1})
  assert.equal(matchLevel(site,y,undefined,p),-1)
 }
})

test('one underground ordinal opens every component without filling courtyards or gaps',()=>{
 const ring=(a,b)=>[[a,a],[b,a],[b,b],[a,b]]
 const footprint=[[ring(0,12),ring(4,7)],[ring(20,24)]]
 const b=buildingIndex([{building_id:1,ordinals:[-1,1],kind:'underground_facility',
  labels:['B1','1F'],floor_y:[-3,0],floor_cut_y:[-1,2],footprint,level_footprints:[footprint,null]}]).primary[0]
 assert.equal(b.below,false)
 const {shape}=b.levels[0]
 assert.equal(shape.footprint.length,2)
 for(const [x,open] of [[1,true],[5,false],[22,true],[16,false],[1,true]])assert.equal(has(shape,x,x),open)
 const grid={w:26,h:26,x:0,z:0,step:1}
 const mask=Uint8Array.from({length:676},(_,i)=>+has(shape,i%26+.5,Math.floor(i/26)+.5))
 const opening=projectOpening(mask,null,grid,b.levels[0],[])
 assert.equal(opening.contains(1,1),true)
 assert.equal(opening.contains(22,22),true)
 assert.equal(opening.contains(5,5),false)
 assert.equal(opening.contains(16,16),false)
})

function indexedSurface(vertices,category='floor',storey=0){
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.Float32BufferAttribute(vertices.flat(),3))
 g.setIndex(vertices.map((_,i)=>i))
 const heights=vertices.map(v=>v[1])
 return {g,mt:new T.Matrix4(),i:{category,cut_floor:storey,minY:Math.min(...heights),maxY:Math.max(...heights)}}
}

test('opposing stair decks need both supported feet, actual contact and a common level',()=>{
 function pad(x,y,w=.28){
  return [[x,y,0],[x,y,1],[x+w,y,1],[x,y,0],[x+w,y,1],[x+w,y,0]]
 }
 function check({gap=0,base=true,layer=0,rail=false}={}){
  const a=indexedSurface([...pad(0,.18),...pad(.28,.40),...pad(.56,.62),...pad(.84,.84,.6)],'stairs')
  const b=indexedSurface([...pad(2.60+gap,.18),...pad(2.32+gap,.4),...pad(2.04+gap,.62),...pad(1.44+gap,.84,.6)],'stairs',layer)
  const floor=indexedSurface([...pad(-1,0,1.5),...(base?pad(2.5,0,2):[])])
  floor.i.aabb_min=[-1,0,0];floor.i.aabb_max=[4.5,0,1]
  for(const r of [a,b,floor])Object.assign(r.i,{building_id:1,cut_role:'structure'})
  if(rail)b.i.category='fence'
  const level={y:0,low:.68,cut:2}
  markWalkovers([level,level],[a,b,floor])
  return [a,b].map(r=>!!r.i.walkover)
 }
 assert.deepEqual(check(),[true,true])
 for(const invalid of [{gap:.3},{base:false},{layer:1},{rail:true}])assert.deepEqual(check(invalid),[false,false])
})

test('an actual turning flight extends the window without eating an island, road, next floor or distant wing',()=>{
 const grid={x:0,z:0,w:80,h:80,step:.125}
 const mask=new Uint8Array(6400),inner=mask.slice()
 mask[8*80+8]=1
 inner[8*80+20]=255
 const tri=(x,z,y=0)=>[[x,y,z],[x+2,y,z],[x,y,z+2]]
 const opening=projectOpening(mask,inner,grid,{y:0,cut:2,index:0},[
  indexedSurface([[1,0,1],[4,1,1],[1,0,4]],'stairs'),
  indexedSurface(tri(3,1,1)),indexedSurface(tri(7,1)),
  indexedSurface(tri(3,2,1),'floor',1),indexedSurface(tri(4,1,3)),
  indexedSurface(tri(4,1),'road'),indexedSurface([[2,-20,1],[2,10,1],[2,20,9]],'wall'),
  indexedSurface([[1,0,3],[2,0,3],[1,12,9]],'wall')
 ])
 for(const [x,z] of [[1.1,1.1],[3.2,1.25],[4.5,1.1]])assert.ok(opening.contains(x,z))
 for(const [x,z] of [[2.55,1.05],[3.4,2.9],[5.3,1.2],[7.2,1.1],[2,7],[1.2,5],[90,1]])assert.ok(!opening.contains(x,z),[x,z].join())
})

test('a sloped corridor and first landing inherit relative heights only from real connected survey support',()=>{
 const patch={floor_y:-4,low_cut_y:-3.32,ceiling_y:-1,floor_cut_y:-2.2,footprint:[[[[-1,-1],[2,-1],[2,1],[-1,1]]]]}
 const support=supportField([patch])
 const run=[[0,-4,0],[0,-2,6],[2,-2,6]]
 const landing=[[0,-2,6],[0,-2,8],[2,-2,6]]
 const other=[[0,-2,8],[0,-2,10],[2,-2,10]]
 const mesh=indexedSurface([...run,...landing,...other,...run.map(([x,y,z])=>[x,y+4,z])],'wall')
 const extra=rampSupports({support},0,[mesh])
 assert.equal(extra.length,2)
 const f=supportField([patch,...extra])
 assert.equal(f.at(.5,3,-3).floor_y,-3)
 assert.ok(Math.abs(f.at(.5,3,-3).floor_cut_y+1.2)<1e-6)
 assert.equal(f.at(.2,7,-2).floor_y,-2)
 assert.equal(f.at(.2,9,-2),undefined)
 assert.equal(rampSupports({support},1,[mesh]).length,0)
})

test('vertical permissions follow the adjacent ordinal and never promote a landing to a storey',()=>{
 const footprint=[[[[0,0],[5,0],[5,5],[0,5]],[[2,2],[3,2],[3,3],[2,3]]]]
 const span={footprint,base_y:-3,landing_y:0,upper_limit_y:.13,from_ordinal:-1,to_ordinal:1}
 const b={ordinals:[-1,1,2],stair_spans:[span,{...span,to_ordinal:2,upper_limit_y:10}],
  vertical_voids:[{footprint,ordinal:1,floor_y:0,clear_top_y:7.5}]}
 const stairs=verticalField(b,0),hall=verticalField(b,1)
 assert.equal(verticalField(b,2),undefined)
 assert.equal(stairs.at(1,1,0,1).floor_y,-3)
 assert.ok(stairs.at(1,1,.12,1))
 assert.equal(stairs.at(1,1,.14,1),undefined)
 assert.equal(stairs.at(1,1,0,2),undefined)
 assert.equal(hall.at(1,1,3,1),undefined)
 assert.ok(hall.at(1,1,7.5,2))
 assert.equal(hall.at(1,1,7.51,2),undefined)
 assert.equal(hall.at(1,1,-1,2),undefined)
 assert.equal(hall.at(2.5,2.4,3,2),undefined)
 assert.equal(stairs.at(2.5,2.4,-2,1),undefined)
 const level={vertical:stairs},second={vertical:hall}
 const tex=supportTexture([{levels:[level,second]}])
 assert.ok(second.verticalRef>level.verticalRef&&level.verticalRef>0)
 assert.equal(level.supportRef,undefined)
 tex.dispose()
})
test('only compact step plates qualify among overheads and no prop or road grants passage',()=>{
 const item={building_id:3,minY:0,maxY:.3,cut_role:'overhead',aabb_min:[0,0,0],aabb_max:[3,.3,2],category:'floor'}
 assert.equal(verticalPart(item),2)
 for(const category of ['vehicle','door','road','prop','roof','bridge','window'])
  assert.equal(verticalPart({...item,category}),0)
 assert.equal(verticalPart({...item,aabb_max:[8,.3,9]}),0)
 assert.equal(verticalPart({...item,building_id:0}),0)
 assert.equal(verticalPart({...item,cut_role:'interior_prop'}),0)
})
test('the underground projection admits the adjacent tread and still rejects the next deck',()=>{
 const vertical=verticalField({ordinals:[-2,-1],stair_spans:[{from_ordinal:-2,to_ordinal:-1,base_y:0,
  landing_y:3,upper_limit_y:3.1,footprint:[[[[0,0],[7,0],[7,4],[0,4]]]]}]},0)
 const grid={x:0,z:0,w:80,h:50,step:.1},mask=new Uint8Array(4000)
 mask[10*80+10]=1
 const step=(x,y)=>{
  const r=indexedSurface([[x,y,1],[x+2,y,1],[x,y,3]],'floor',1)
  Object.assign(r.i,{building_id:1,cut_role:'overhead',aabb_min:[x,y,1],aabb_max:[x+2,y,3]})
  return r
 }
 const a=projectOpening(mask,null,grid,{index:0,y:0,cut:1.8,vertical,landings:[step(1,2.9),step(2.9,3.2)]},[])
 assert.ok(a.contains(2,1.2))
 assert.ok(!a.contains(3.3,1.2))
})

test('an upper run beginning one slab below a landing cannot extend the lower opening',()=>{
 const vertical=verticalField({ordinals:[1,2],stair_spans:[{from_ordinal:1,to_ordinal:2,
  base_y:0,landing_y:3,upper_limit_y:3.2,footprint:[[[[0,0],[6,0],[6,4],[0,4]]]]}]},0)
 const grid={x:0,z:0,w:60,h:40,step:.1}
 function visible(min){
  const mask=new Uint8Array(2400)
  mask[10*60+10]=1
  const r=indexedSurface([[1,2.85,1],[3,2.85,1],[1,2.85,3]],'stairs',1)
  Object.assign(r.i,{building_id:1,minY:min,maxY:4.6})
  return projectOpening(mask,null,grid,{index:0,y:0,cut:1.8,vertical},[r]).contains(1.7,1.4)
 }
 assert.ok(visible(1.2))
 assert.ok(!visible(2.8))
})

test('fractional survey datums cannot round a vertical permission down to a different bit',()=>{
 const footprint=[[[[0,0],[1,0],[1,1],[0,1]]]]
 const b={ordinals:[2,3],stair_spans:[{base_y:3.6,from_ordinal:2,to_ordinal:3,upper_limit_y:7.2,landing_y:7,footprint}],
  vertical_voids:[{ordinal:2,floor_y:3.6,clear_top_y:8,footprint}]}
 const l={vertical:verticalField(b,0)},tex=supportTexture([{levels:[l]}])
 assert.deepEqual(l.vertical.bounds.map(b=>b.kind),[1,2])
 assert.equal(tex.image.data[4*(l.verticalRef+1)+2],3)
 assert.equal(l.vertical.at(.3,.4,7.4,1),undefined)
 assert.ok(l.vertical.at(.3,.4,7.4,2))
 tex.dispose()
})

test('prelink covers offscreen depth permutations before light batches exist and releases the scratch target',async()=>{
 const {prelinkDepth}=await import('../ui/v3/prelink.mjs')
 const scene=new T.Scene(),fx=shaders(),g=new T.BufferGeometry()
 for(const [mat,inst] of [[fx.depth,true],[fx.depth,false],[fx.depth,false],[fx.depthGround,false]]){
  const mesh=inst?new T.InstancedMesh(g,fx.solid,2):new T.Mesh(g,fx.solid)
  mesh.layers.enable(1);mesh.customDepthMaterial=mat
  scene.add(mesh)
 }
 const prior={},calls=[]
 let current=prior,disposed=0,fail=false
 const renderer={
  getRenderTarget:()=>current,setRenderTarget:t=>{current=t},
  compile(subset,cam,root){
   assert.equal(root,scene);assert.notEqual(current,prior)
   assert.equal(current.width,1)
   current.addEventListener('dispose',()=>disposed++)
   if(fail)throw Error('compile')
   for(const o of subset.children)calls.push([o.material,!!o.isInstancedMesh])
  }
 }
 prelinkDepth(renderer,new T.PerspectiveCamera(),scene,fx.depthPlants)
 assert.deepEqual(calls,[[fx.depth,true],[fx.depth,false],[fx.depthGround,false],[fx.depthPlants,true]])
 assert.equal(current,prior);assert.equal(disposed,1)
 fail=true
 assert.throws(()=>prelinkDepth(renderer,null,scene,null),/compile/)
 assert.equal(current,prior);assert.equal(disposed,2)
 assert.ok(scene.children.every(o=>o.parent===scene&&o.material===fx.solid&&o.geometry===g))
 fx.dispose();g.dispose()
})

test('dense cells reuse interior buckets and compact dirty pages without changing index or instance order',()=>{
 for(const instanced of [false,true]){
  const g=new T.BufferGeometry(),material=new T.MeshBasicMaterial()
  const items=Array.from({length:384},(_,i)=>{
   const x=i%32+1,z=(i>>5)*3+1
   return {aabb_min:[x,0,z],aabb_max:[x+.5,1,z+.5],indices:3}
  })
  const n=items.length
  g.setIndex(Array.from({length:n*3},(_,i)=>i))
  const mesh=instanced?new T.InstancedMesh(g,material,n):new T.Mesh(g,material)
  if(instanced)g.setAttribute('tag',new T.InstancedBufferAttribute(Float32Array.from(items,(_,i)=>i),1))
  mesh.layers.enable(1)
  const s=spatialIndex(undefined,material),cam=new T.OrthographicCamera(-14,14,40,-40,.01,150)
  s.add(mesh,items)
  const attr=instanced?g.attributes.tag:g.index
  function draw(x){
   cam.position.set(-x,45,80);cam.updateMatrixWorld()
   const result=s.update(cam,cam.position,0)
   const frustum=new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse))
   const expected=[]
   items.forEach(({aabb_min:a,aabb_max:b},i)=>{
    if(frustum.intersectsBox(new T.Box3(new T.Vector3(-b[0],a[1],a[2]),new T.Vector3(-a[0],b[1],b[2]))))
     expected.push(...(instanced?[i]:[3*i,3*i+1,3*i+2]))
   })
   assert.equal(result.visible,expected.length/(instanced?1:3))
   assert.equal(mesh.visible,!!expected.length)
   if(mesh.visible){
    const count=instanced?mesh.count:g.drawRange.count
    assert.deepEqual(Array.from(attr.array.subarray(0,count)),expected)
   }
   return result
  }
  draw(17)
  assert.ok(draw(17.2).scanned<n)
  for(const x of [7,9,11,80,6,17,27,31,15,0,17]){
   draw(x);const version=attr.version
   s.update(cam,cam.position,0,true)
   const idle=draw(x)
   assert.equal(idle.scanned,0)
   assert.equal(idle.changed,false)
   assert.equal(attr.version,version)
  }
 }
})

test('prelink waits for all programs before reflecting depth and tolerates cancelled loads',async()=>{
 const {pollLinks}=await import('../ui/v3/prelink.mjs')
 const reflected=[]
 let ready=false
 const p=id=>({program:{},isReady:()=>ready,getUniforms:()=>reflected.push(id)})
 const list=[p(0),p(1),p(2)]
 const poll=pollLinks(list,1,Infinity)
 assert.equal(poll(),false)
 assert.deepEqual(reflected,[])
 list[1].program=undefined
 ready=true
 assert.equal(poll(),true)
 assert.deepEqual(reflected,[2])
 assert.equal(pollLinks(list,1,0),undefined)
 assert.deepEqual(reflected,[2])
})

test('opaque pages retain order, 16-bit limit, indivisible oversized rows and cell boundaries',async()=>{
 const {indexPages}=await import('../ui/v3/model.mjs')
 const group=counts=>counts.map(count=>({g:{attributes:{position:{count}}}}))
 const chunks=[group([100,65435,1,90000,2]),group([3])]
 const pages=indexPages(chunks)
 assert.deepEqual(pages.map(p=>p.length),[2,1,1,1,1])
 pages.flat().forEach((r,i)=>assert.equal(r,chunks.flat()[i]))
})

test('map replay rejects idle draws, cold links, unreleased geometry and unbounded buffers',async()=>{
 const {checkMapFrames}=await import('./map3d-gate.mjs')
 const row={id:'scene',width:2560,idle:0,zoom:[{link:0,shadow:50}],frames:Array(20).fill({link:0}),
  stats:{buffer:50000000,texture:3000,rbo:0,gl:0},old:{geometries:0,textures:0}}
 const run=patch=>checkMapFrames({report:[row,{...row,...patch}],errors:[]})
 assert.deepEqual(run({}),{maps:1,disposed:2,shadows:2})
 for(const bad of [{idle:1},{zoom:[{link:800}]},{old:{geometries:1,textures:0}},{stats:{...row.stats,buffer:90000000}}])
  assert.throws(()=>run(bad))
})
