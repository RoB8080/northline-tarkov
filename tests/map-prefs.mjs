import {panelKey,northBearing,dragYaw} from '../ui/controls.ts'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {escapePanel,loadDock,saveDock,toggleDock,dismissHelp,helpInitiallyOpen,loadMapPrefs,saveLayers,saveCut,loadLootPrefs,saveLootPrefs,saveBtr,loadBtr} from '../ui/map-preferences.ts'
import {off,needs,questItems,filterLoot} from '../ui/loot.ts'
import {selected} from '../ui/atlas.ts'

function store(){
 const values=new Map()
 return {getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)}
}

test('guide starts open, manual dismissal survives remounts',()=>{
 const s=store()
 assert.equal(helpInitiallyOpen(s),true)
 dismissHelp(s)
 assert.equal(helpInitiallyOpen(s),false)
 assert.equal(helpInitiallyOpen(store()),true)
})

test('camera help closes before either dock without consuming the saved layer stack',()=>{
 const stack=toggleDock(['layers'],'btr',true)
 assert.equal(escapePanel(true,false,stack,true),'help')
 assert.equal(escapePanel(true,true,stack,true),'help')
 assert.equal(escapePanel(true,false,[],false),'help')
 assert.deepEqual(stack,['layers','btr'])
 assert.equal(escapePanel(false,true,stack,true),'radar')
 assert.equal(escapePanel(false,false,stack,true),'btr')
 assert.equal(escapePanel(false,false,['layers'],true),'layers')
 assert.equal(escapePanel(false,false,[],true),'tasks')
 assert.equal(escapePanel(false,false,[],false),undefined)
})

test('layer preferences retain empty selections, cut choice and radius without pins or transient targets',()=>{
 const s=store()
 assert.equal(loadBtr(s),true)
 saveBtr(false,s)
 assert.equal(loadBtr(s),false)
 saveBtr(true,s)
 assert.equal(loadBtr(s),true)
 saveCut(-1,s)
 saveLayers({pois:['scav','stairs','lock'],cutRadius:24,trail:false},s)
 assert.deepEqual(loadMapPrefs(s),{mode:'A',floor:-1,cutRadius:24,trail:false,pois:['scav','lock']})
 saveLayers({pois:[],cutRadius:100,trail:true},s)
 assert.deepEqual(loadMapPrefs(s),{mode:'A',floor:-1,cutRadius:25,trail:true,pois:[]})
 saveCut(0,s)
 assert.equal(loadMapPrefs(s).mode,'D')
 saveLootPrefs({enabled:['safe','loose','obsolete'],pins:['local'],query:'test',highlight:true},s)
 assert.deepEqual(loadLootPrefs(s),{...off,enabled:['safe','loose']})
})

test('unavailable or corrupt storage falls back safely',()=>{
 const s={getItem:()=>'{',setItem:()=>{throw Error('quota')}}
 saveCut(1,s)
 assert.deepEqual(loadLootPrefs(s),off)
 assert.equal(loadMapPrefs(s).cutRadius,20)
 assert.equal(loadMapPrefs(s).mode,'D')
 assert.doesNotThrow(()=>dismissHelp(s))
})

test('active map quest items and regions survive disabled ordinary layers, unrelated and completed items do not',()=>{
 const goals=['local','other','finished','generic'].map(id=>({
  id,type:id==='generic'?'findItem':'findQuestItem',maps:[id==='other'?'customs':'woods'],itemIds:[id]
 }))
 const tasks=[{id:'q',goals}],done=['finished'],get=()=> 'active'
 const quest=questItems('woods',tasks,get,done),required=needs(tasks,get,done)
 assert.deepEqual([...quest],['local'])
 assert.equal(questItems('woods',tasks,()=> 'done',done).size,0)
 const points=goals.map(({id})=>({group:'loose',items:[{itemId:id,name:id}]}))
 const hits=filterLoot(points,{...off,query:'anything'},required,quest)
 assert.equal(hits.length,1)
 assert.equal(hits[0].items[0].itemId,'local')
 assert.ok(hits[0].needed)
 const marks=goals.map(g=>({task:'q',objectives:[g.id],uid:g.id}))
 assert.deepEqual(selected(marks,{active:['q'],done:[],objectives:done},{tasks:{},skip:['other']}).map(m=>m.uid),['local','generic'])
})

test('legacy loot highlights are ignored and task pin visibility is independent',()=>{
 const s=store()
 s.setItem('northline.map.v1.loot',JSON.stringify({enabled:['safe'],highlight:true}))
 assert.deepEqual(loadLootPrefs(s),{...off,enabled:['safe']})
 assert.ok(!loadMapPrefs(s).pois.includes('hide-task-pins'))
 saveLayers({pois:['hide-task-pins'],trail:true},s)
 assert.deepEqual(loadMapPrefs(s).pois,['hide-task-pins'])
 const points=['loose','safe','jacket'].map(group=>({group,items:[{itemId:group}]}))
 const hits=filterLoot(points,{...off,highlight:true},new Map([['loose',true],['safe',false]]))
 assert.deepEqual(hits,[])
})

test('the north indicator follows the actual camera and returns to zero without a toggle',()=>{
 assert.equal(northBearing(Math.PI),0)
 assert.equal(northBearing(dragYaw(Math.PI,300)),Math.PI/2)
 assert.equal(northBearing(dragYaw(Math.PI,-300)),-Math.PI/2)
})

test('layout v1 remembers the explicit filter choice without persisting BTR exclusions',()=>{
 const s=store()
 assert.equal(loadDock(s),false)
 saveDock(true,s)
 assert.deepEqual(JSON.parse(s.getItem('northline.mapLayout.v1')),{filterDockOpen:true})
 assert.equal(loadDock(s),true)
 saveDock(false,s)
 assert.equal(loadDock(s),false)
 assert.equal(loadDock({getItem:()=>'{'}),false)
 assert.deepEqual(toggleDock(['layers'],'btr',false),['btr'])
 const stack=toggleDock(['layers'],'btr',true)
 assert.deepEqual(stack,['layers','btr'])
 assert.deepEqual(toggleDock(stack,stack.at(-1),true),['layers'])
 assert.deepEqual(toggleDock(stack,'layers',true),['btr'])
})

test('map panel shortcuts ignore focused fields, rich editors, composition and modified input',()=>{
 for(const [key,action] of Object.entries({']':'layers','[':'btr','?':'help',Escape:'close'})){
  assert.equal(panelKey({key},null),action)
  for(const target of [{tagName:'input'},{tagName:'SELECT'},{tagName:'TEXTAREA'},{isContentEditable:true},{closest:()=>true}]){
   assert.equal(panelKey({key},target),undefined)
  }
  for(const flag of ['ctrlKey','altKey','metaKey','defaultPrevented','isComposing'])assert.equal(panelKey({key,[flag]:true},null),undefined)
 }
})

import {transitsFor,transitTitle} from '../ui/transit.ts'
import {readFileSync} from 'node:fs'
test('Transit resolves only declared map bindings and keeps out-of-frame positions',()=>{
 const raw=readFileSync('maps/transit.json','utf8'),p=JSON.parse(raw)
 assert.doesNotMatch(raw,/excluded_components|Assets\/|[A-Z]:\\\\/)
 const counts=Object.fromEntries(Object.keys(p.by_map).map(k=>[k,transitsFor(p,k).length]))
 assert.deepEqual(counts,{woods:6,customs:4,lighthouse:4,shoreline:4,factory:3,'night-factory':3,reserve:3,'streets-of-tarkov':3,'ground-zero':2,'ground-zero-21':2,interchange:2,'the-lab':1,'the-labyrinth':0,'end-of-the-line':1})
 assert.equal(Object.values(counts).reduce((a,b)=>a+b),38)
 assert.equal(transitsFor(p,'interchange').find(a=>a.id.endsWith(':6')).z.toFixed(2),'435.08')
 const eol=transitsFor(p,'woods').find(a=>a.target_map_id==='end-of-the-line')
 assert.match(transitTitle(eol,false),/终点站/)
 assert.equal(transitTitle({...eol,target_map_id:null,name_en:'Gate'},true),'Gate')
 p.variant_points.push({...eol,id:'variant'});p.by_map.woods=['variant']
 assert.equal(transitsFor(p,'woods')[0].id,'variant')
})
test('Transit is separately persisted',()=>{
 const s=store()
 assert.ok(loadMapPrefs(s).pois.includes('transit'))
 for(const pois of [['transit'],['pmc']]){
  saveLayers({pois,trail:false},s);assert.deepEqual(loadMapPrefs(s).pois,pois)
 }
})
