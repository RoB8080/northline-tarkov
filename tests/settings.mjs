import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {groups,sections,tipPosition,keyConflict} from '../ui/settings/sections.ts'
import {recordKey} from '../ui/radar.ts'
import {preferences} from '../ui/perf/monitor.ts'

test('settings navigation visits seven distinct bilingual destinations in three groups',()=>{
 assert.equal(groups.length,3)
 const destinations=groups.flatMap(group=>group[2])
 assert.deepEqual(destinations,['window','keys','paths','minimap','maps','about','developer'])
 assert.deepEqual(Object.keys(sections),destinations)
 for(const id of destinations)assert.ok(sections[id].length===4&&sections[id].every(Boolean))
})
test('settings descriptions stay inside both viewports, including lower corners',()=>{
 for(const [width,height] of [[1280,800],[2560,1440]]){
  for(const x of [0,width/2,width-16])for(const y of [0,height/2,height-16]){
   const {left,top}=tipPosition({left:x,right:x+16,top:y,bottom:y+16},316,88,width,height)
   assert.ok(left>=10&&top>=10&&left+316<=width-10&&top+88<=height-10)
   assert.ok(top+88<=y||top>=y+16||left>=x+16)
  }
 }
})
test('tips occupy the free column without covering adjacent settings or switches',()=>{
 const icon={left:550,right:572,top:294,bottom:316}
 assert.deepEqual(tipPosition(icon,316,62,1280,800,1122),{left:582,top:274})
 assert.ok(tipPosition(icon,316,62,1280,800,790).top>=324)
})
test('minimap recording detects a conflicting chord without rejecting the same slot',()=>{
 const value=recordKey({ctrlKey:true,code:'F12',key:'F12'})
 assert.equal(value,'Ctrl+F12')
 const keys=['ctrl+f12','Alt+M','','Alt+L']
 assert.equal(keyConflict(keys,2,value),0)
 assert.equal(keyConflict(keys,0,value),-1)
 assert.equal(keyConflict(keys,2,'Alt+F8'),-1)
})
test('developer options round-trip with the master switch disabled',()=>{
 const options={enabled:false,hud:true,pill:true,limit:30}
 assert.deepEqual(preferences(JSON.stringify(options)),options)
})
test('the map manager stays mounted inline and protects external sources',()=>{
 const source=readFileSync('ui/MapPackages.tsx','utf8')
 assert.doesNotMatch(source,/showModal|createPortal|<dialog|manage-maps/)
 assert.match(source,/hidden=\{!visible\}/)
 assert.match(source,/!info\?\.pool&&!info\?\.external/)
 assert.match(source,/!info\?\.configured\|\|r\.local/)
 assert.match(source,/!removable\(r\)/)
})
