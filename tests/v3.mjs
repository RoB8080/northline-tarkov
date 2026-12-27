import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {unpack} from '../ui/v3/pack.mjs'
import {cutHeights,buildingIndex} from '../ui/v3/focus.mjs'
import {playLayers,sceneKey,sectionSites} from '../ui/v3/play.mjs'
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
  const sites=sectionSites(buildingIndex(meta.buildings).primary)
  assert.ok(sites.length&&sites.every(s=>s.levels.every(l=>l.ordinal!==0&&l.ceiling_y>l.floor_y)))
  const layer=playLayers(play)
  assert.ok(layer.extent.clip.length)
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
