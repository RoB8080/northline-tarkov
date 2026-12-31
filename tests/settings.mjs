import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {groups,sections,keyConflict} from '../ui/settings/sections.ts'
import {recordKey} from '../ui/radar.ts'
import {preferences} from '../ui/perf/monitor.ts'

test('settings navigation visits seven distinct bilingual destinations in three groups',()=>{
 assert.equal(groups.length,3)
 const destinations=groups.flatMap(group=>group[2])
 assert.deepEqual(destinations,['window','keys','paths','minimap','maps','about','developer'])
 assert.deepEqual(Object.keys(sections),destinations)
 for(const id of destinations)assert.ok(sections[id].length===4&&sections[id].every(Boolean))
})
test('settings use a flush sidebar, an inner form and accessible Base UI controls',async t=>{
 const {createServer}=await import('vite')
 const {createElement:h}=await import('react')
 const {renderToStaticMarkup}=await import('react-dom/server')
 const server=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,watch:null},
  esbuild:{jsx:'automatic'},optimizeDeps:{noDiscovery:true},appType:'custom'})
 t.after(()=>server.close())
 const {SettingsShell,SettingToggle,SettingSelect}=await server.ssrLoadModule('/ui/settings/primitives.tsx')
 const render=(component,props)=>renderToStaticMarkup(h(component,props))
 const shell=render(SettingsShell,{en:true,active:'window',updates:{}})
 assert.match(shell,/<main id="paths" class="settingsShell"><nav/)
 assert.match(shell,/<div class="settingsPane"[^>]*><div class="settingsForm">/)
 assert.equal(shell.match(/data-section=/g).length,7)
 const toggle=render(SettingToggle,{label:'Tray',description:'Hide to tray',on:true,disabled:true})
 assert.match(toggle,/role="switch"/)
 assert.match(toggle,/aria-checked="true"/)
 assert.match(toggle,/aria-disabled="true"/)
 assert.match(toggle,/class="settingInfo"/)
 assert.doesNotMatch(render(SettingToggle,{label:'Tray',on:false}),/settingInfo/)
 const select=render(SettingSelect,{label:'Display',selected:'',options:[{value:'',label:'Auto'}]})
 assert.match(select,/role="combobox"/)
 assert.match(select,/aria-label="Display"/)
 assert.match(select,/>Auto</)
 assert.doesNotMatch(select,/<select\b/)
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
