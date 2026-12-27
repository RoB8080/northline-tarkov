import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {unpack} from '../ui/v3/pack.mjs'
import {cutHeights,buildingIndex,levelTarget,has} from '../ui/v3/focus.mjs'
import {playLayers,sceneKey,sectionSites,exteriorRing} from '../ui/v3/play.mjs'
import {anchoredRoads,visibleRoads} from '../ui/btr.ts'
import {primaryMap} from '../ui/map-modes.ts'
import {loadMapPrefs,saveLayers} from '../ui/map-preferences.ts'

const read=name=>readFileSync(new URL('../maps/'+name,import.meta.url))
test('14 modes share 11 native scenes and a legacy labyrinth',()=>{
 const modes=JSON.parse(read('manifest.json')).maps
 assert.equal(modes.length,14)
 const names=modes.map(m=>sceneKey(primaryMap(m.key)))
 assert.equal(names.filter(k=>k===null).length,1)
 assert.deepEqual([...new Set(names.filter(Boolean))].sort(),Object.keys(JSON.parse(read('v3-manifest.json')).maps).sort())
})
test('published headers, payload hashes, canonical sites, play and masks',async()=>{
 const manifest=read('v3-manifest.json')
 const revision=createHash('sha256').update(manifest).digest('hex')
 let pmc=0,scav=0,boxes=0,mines=0
 for(const [id,entries] of Object.entries(JSON.parse(manifest).maps)){
  const bytes=read(id+'-v3.bin')
  const header=JSON.parse(bytes.subarray(0,bytes.indexOf(10)))
  assert.equal(header.revision,revision)
  const files=await unpack(bytes,id)
  assert.equal(files.size,13)
  for(const [name,size,sha,length] of header.index){
   const e=entries[name]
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
  if(id==='reserve'){
   const b=index.byId.get(41),l=b.levels[0]
   const [x,y,z]=levelTarget(b,l,[-17.9,l.y,-6.4],63)
   assert.ok(has(l.shape,x,z))
   assert.deepEqual(levelTarget(b,l,[x,y,z],63),[x,l.y,z])
  }
  const sites=sectionSites(index.primary)
  assert.ok(sites.length&&sites.every(s=>s.levels.every(l=>l.ordinal!==0&&l.ceiling_y>l.floor_y)))
  const layer=playLayers(play)
  assert.ok(exteriorRing(layer.extent).length>=3)
  pmc+=layer.spawns.filter(s=>s.type==='spawn-pmc').length
  scav+=layer.spawns.filter(s=>s.type==='spawn-scav').length
  boxes+=layer.hazards.length
  mines+=layer.mines.length
 }
 assert.deepEqual([pmc,scav,boxes,mines],[1153,1035,160,136])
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
 for(const flag of ['spawn-pmc','spawn-scav','spawn-boss','hide-mine','hide-sniper','vegetation','no-peel']){
  saveLayers({pois:[flag],trail:true},storage)
  assert.deepEqual(loadMapPrefs(storage).pois,[flag])
 }
})

test('one exterior perimeter ignores inner floors and disconnected slices do not cross',()=>{
 const rim=[[0,0],[1,0],[1,1],[0,1]],other=rim.map(([x,z])=>[x+2,z])
 assert.deepEqual(exteriorRing({clip:[[rim,other]],borders:[other]}),rim)
 assert.deepEqual(exteriorRing({clip:[[rim],[other]],borders:[]}),[[0,0],[3,0],[3,1],[0,1]])
})
test('BTR stops are actual rendered endpoints on every active network',()=>{
 for(const id of ['woods','streets-of-tarkov','lighthouse']){
  const {btr}=JSON.parse(read(id+'.json'))
  const roads=visibleRoads(btr,btr.routes),lines=anchoredRoads(roads,btr.stops)
  const ends=new Set(lines.flatMap(({path})=>[path[0],path.at(-1)]).map(([x,z])=>x+'/'+z))
  for(const p of btr.stops)assert.ok(ends.has(p.x+'/'+p.z),id+'/'+p.id)
 }
})
