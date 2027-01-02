import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {groups,sections} from '../ui/settings/sections.ts'
import {preferences} from '../ui/perf/monitor.ts'

test('settings navigation visits five distinct bilingual destinations in three groups',()=>{
 assert.equal(groups.length,3)
 const destinations=groups.flatMap(group=>group[2])
 assert.deepEqual(destinations,['window','paths','maps','about','developer'])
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
 const {Button}=await server.ssrLoadModule('/ui/components/ui/button.tsx')
 // Older map and tab buttons own their styles until they explicitly opt in.
 assert.doesNotMatch(render(Button,{}),/data-variant=/)
 for(const variant of ['default','primary','secondary','ghost','destructive','danger']){
  assert.ok(render(Button,{variant}).includes('data-variant="'+variant+'"'))
 }
 const shell=render(SettingsShell,{en:true,active:'window',hasUpdates:false})
 assert.match(shell,/<main id="paths" class="settingsShell"><nav/)
 assert.match(shell,/<div class="settingsPane"[^>]*><div class="settingsForm">/)
 const {Field,Textarea}=await server.ssrLoadModule('/ui/components/ui/field.tsx')
 assert.match(render(Field,{type:'number',min:1,max:10}),/<input[^>]*min="1"[^>]*max="10"/)
 assert.match(render(Textarea,{maxLength:4096}),/maxLength="4096"/i)
 assert.equal(shell.match(/data-section=/g).length,5)
 const toggle=render(SettingToggle,{label:'Tray',description:'Hide to tray',on:true,disabled:true})
 assert.match(toggle,/role="switch"/)
 assert.match(toggle,/aria-checked="true"/)
 assert.match(toggle,/aria-disabled="true"/)
 assert.match(toggle,/class="[^"]*\bsettingInfo\b[^"]*"/)
 assert.doesNotMatch(render(SettingToggle,{label:'Tray',on:false}),/settingInfo/)
 const select=render(SettingSelect,{label:'Display',selected:'',options:[{value:'',label:'Auto'}]})
 assert.match(select,/role="combobox"/)
 assert.match(select,/aria-label="Display"/)
 assert.match(select,/>Auto</)
 assert.doesNotMatch(select,/<select\b/)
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
 assert.match(source,/row.key===args.key&&!row.local/)
})

test('Northline provides one dark palette for Tailwind, portals and legacy pages',()=>{
 const tokens=readFileSync('ui/tokens.css','utf8')
 const css=readFileSync('ui/style.css','utf8')
 assert.match(css,/@import "\.\/tokens\.css"/)
 assert.match(tokens,/@theme inline\s*\{\s*--color-\*: initial;/)
 const values=new Map([...tokens.matchAll(/^\s*--([\w-]+): ([^;]+);/gm)].map(([,name,value])=>[name,value]))
 const roles='background foreground card card-foreground popover popover-foreground primary primary-foreground secondary secondary-foreground muted muted-foreground accent accent-foreground destructive destructive-foreground border input ring success warning fir'.split(' ')
 for(const role of roles){
  assert.ok(values.has(role),role)
  assert.equal(values.get('color-'+role),'var(--'+role+')')
 }
 for(const [name,target] of Object.entries({paper:'foreground',line:'border',gold:'primary',sec:'muted-foreground','color-sand':'primary','color-risk':'destructive'})){
  assert.equal(values.get(name),'var(--'+target+')')
 }
 assert.doesNotMatch(css,/color:var\(--muted\)(?!-)/)
 for(const [name,size] of Object.entries({radius:'2px','radius-popover':'3px','radius-panel':'4px'}))assert.equal(values.get(name),size)
 const body=['ui/components/ui/controls.css','ui/settings/settings.css','ui/packages.css'].map(f=>readFileSync(f,'utf8')).join('\n')
 assert.doesNotMatch(body,/#(?:[a-f0-9]{3,4}|[a-f0-9]{6,8})\b|\b(?:rgb|hsl|oklch)a?\(|:\s*(?:white|black)\b/i)
 for(const role of roles)assert.ok(!body.includes('--'+role+':'),role)
 assert.match(body,/inset 2px 0 var\(--sidebar-primary\)/)
 assert.match(body,/inset 2px 0 var\(--primary\)/)
})

test('button surfaces keep text contrast in resting and hover states',()=>{
 const tokens=readFileSync('ui/tokens.css','utf8')
 const values=new Map([...tokens.matchAll(/^\s*--([\w-]+): ([^;]+);/gm)].map(([,name,value])=>[name,value]))
 function luminance(key){
  const value=values.get(key)
  if(value.startsWith('var('))return luminance(value.slice(6,-1))
  const [r,g,b]=value.slice(1).match(/../g).map(hex=>parseInt(hex,16)/255).map(v=>v<=0.04045?v/12.92:((v+.055)/1.055)**2.4)
  return .2126*r+.7152*g+.0722*b
 }
 for(const [text,surfaces] of Object.entries({
  'primary-foreground':['primary','primary-hover'],'secondary-foreground':['secondary','secondary-hover'],
  'destructive-hover-foreground':['destructive-hover'],'muted-foreground':['card','popover','accent'],
  'accent-foreground':['accent'],success:['card'],warning:['card'],destructive:['card'],fir:['card']
 })){
  for(const surface of surfaces){
   const [a,b]=[luminance(text),luminance(surface)].sort((x,y)=>x-y)
   assert.ok((b+.05)/(a+.05)>=4.5,text+' on '+surface)
  }
 }
})

test('shared selection, search and reset controls expose their state without nested buttons',async t=>{
 const {createServer}=await import('vite')
 const {createElement:h}=await import('react')
 const {renderToStaticMarkup}=await import('react-dom/server')
 const server=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,watch:null},
  esbuild:{jsx:'automatic'},optimizeDeps:{noDiscovery:true},appType:'custom'})
 t.after(()=>server.close())
 const load=file=>server.ssrLoadModule('/ui/components/ui/'+file+'.tsx')
 const {Tabs,SegmentedControl}=await load('tabs')
 const {AlertDialog}=await load('alert-dialog')
 const {SearchField}=await load('search-field')
 const {Button}=await load('button')
 const render=(component,props)=>renderToStaticMarkup(h(component,props))
 const choices={label:'Filters',options:[[0,'All'],[1,'Active']],value:0,onChange:()=>{}}
 const tabs=render(Tabs,{...choices,children:'Tab content',panelClassName:'body'})
 assert.equal(tabs.match(/role="tab"/g).length,2)
 assert.equal(tabs.match(/aria-selected="true"/g).length,1)
 assert.match(tabs,/role="tabpanel"/)
 assert.equal(tabs.match(/Tab content/g).length,1)
 assert.doesNotMatch(render(SegmentedControl,{...choices,value:null}),/aria-selected="true"|tabpanel/)
 const field=value=>render(SearchField,{placeholder:'Find',value})
 assert.doesNotMatch(field(''),/nlClear/)
 assert.match(field('电池'),/type="search"[^>]*value="电池"/)
 assert.match(field('电池'),/data-variant="ghost"/)
 const reset=render(AlertDialog,{trigger:h(Button,{variant:'secondary'},'Reset'),title:'Confirm'})
 assert.equal(reset.match(/<button/g).length,1)
 assert.match(reset,/aria-expanded="false"/)
 assert.doesNotMatch(reset,/role="alertdialog"/)
})

test('updates and credits are separate and only the shared updates entry can show a dot',async t=>{
 const {createServer}=await import('vite')
 const {createElement:h}=await import('react')
 const {renderToStaticMarkup}=await import('react-dom/server')
 const server=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,watch:null},
  esbuild:{jsx:'automatic'},optimizeDeps:{noDiscovery:true},appType:'custom'})
 t.after(()=>server.close())
 const {SettingsShell}=await server.ssrLoadModule('/ui/settings/primitives.tsx')
 const {AppUpdate,About}=await server.ssrLoadModule('/ui/Updates.tsx')
 const updates={info:{version:'1.0.0',configured:true,portable:true},phase:'installing',latest:'1.1.0',progress:{bytes:30,total:100}}
 for(const en of [true,false]){
  for(const hasUpdates of [true,false]){
   const nav=renderToStaticMarkup(h(SettingsShell,{en,active:'about',hasUpdates}))
   assert.equal(nav.match(/class="settingsDot"/g)?.length??0,Number(hasUpdates))
   if(hasUpdates)assert.match(nav,/data-section="maps"[^>]*>.*?settingsDot/)
   assert.doesNotMatch(nav,/data-section="about"[^>]*>[^]*settingsDot/)
   assert.ok(nav.includes(en?'Updates &amp; Data':'更新与数据'))
   assert.ok(nav.includes(en?'About':'关于'))
  }
 }
 const app=renderToStaticMarkup(h(AppUpdate,{updates}))
 assert.match(app,/id="check-update"/)
 assert.match(app,/<progress[^>]+value="30"/)
 assert.doesNotMatch(app,/tarkov\.dev|creativecommons/)
 const about=renderToStaticMarkup(h(About,{updates}))
 assert.match(about,/v1\.0\.0/)
 assert.match(about,/tarkov\.dev/)
 assert.match(about,/Escape from Tarkov Wiki/)
 assert.match(about,/数据致谢|Data credits/)
 assert.doesNotMatch(about,/CC BY-NC-SA 4\.0/)
 assert.doesNotMatch(about,/check-update|<progress|1\.1\.0/)
})
test('Base UI exposes controlled checkboxes, switches and a collapsed popover trigger',async t=>{
 const {createServer}=await import('vite')
 const {createElement:h}=await import('react')
 const {renderToStaticMarkup}=await import('react-dom/server')
 const server=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,watch:null},
  esbuild:{jsx:'automatic'},optimizeDeps:{noDiscovery:true},appType:'custom'})
 t.after(()=>server.close())
 const load=name=>server.ssrLoadModule('/ui/components/ui/'+name+'.tsx')
 const {Checkbox}=await load('checkbox'),{Switch}=await load('switch'),{Popover}=await load('popover')
 for(const [control,role] of [[Checkbox,'checkbox'],[Switch,'switch']]){
  for(const checked of [false,true]){
   const markup=renderToStaticMarkup(h(control,{label:'Test',checked,disabled:checked}))
   assert.ok(markup.includes('role="'+role+'"'))
   assert.ok(markup.includes('aria-checked="'+checked+'"'))
   assert.equal(markup.includes('aria-disabled="true"'),checked)
  }
 }
 const pop=renderToStaticMarkup(h(Popover,{label:'Maps',trigger:h('button',{},'Filter')},'Map options'))
 assert.match(pop,/aria-expanded="false"/)
 assert.doesNotMatch(pop,/Map options/)
})

test('map cards stably prioritize installable updates without changing the inventory',async()=>{
 const {orderedPacks}=await import('../ui/packs.ts')
 const rows=[{key:'installed'},{key:'a',update:true},{key:'external',update:true,local:true},{key:'b',update:true},{key:'missing'}]
 assert.deepEqual(orderedPacks(rows).map(r=>r.key),['a','b','installed','external','missing'])
 assert.equal(rows[0].key,'installed')
})

test('package cards expose just the relevant action and keep destructive operations behind confirmation',async t=>{
 const {createServer}=await import('vite')
 const {createElement:h}=await import('react')
 const {renderToStaticMarkup:render}=await import('react-dom/server')
 const server=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,watch:null},
  esbuild:{jsx:'automatic'},optimizeDeps:{noDiscovery:true},appType:'custom'})
 t.after(()=>server.close())
 const {PackageCard}=await server.ssrLoadModule('/ui/PackageCard.tsx')
 const row={key:'test',size:1e6,stored:1e6,ready:true,bytes:2e6,sha256:'a'.repeat(64)}
 const card=(patch={},props={})=>render(h(PackageCard,{en:true,configured:true,name:'Ground Zero',row:{...row,...patch},...props}))
 const ready=card()
 assert.match(ready,/aria-expanded="false"/)
 assert.doesNotMatch(ready,/Redownload|Delete|data-variant="primary"|[a-f0-9]{32}/)
 assert.equal(ready.replace(/<[^>]*>/g,'').match(/Ground Zero/g)?.length,1)
 assert.match(card({update:true}),/data-variant="primary"[^>]*>Update</)
 assert.match(card({size:0,stored:0,ready:false}),/data-variant="secondary"[^>]*>Download</)
 assert.doesNotMatch(card({builtin:true,stored:0},{configured:false}),/<button/)
 assert.doesNotMatch(card({local:true,update:true,partial:50},{confirm:{key:'test'}}),/<button|progressbar/)
 assert.match(card({partial:20}),/Resume/)
 const pending=card({builtin:true},{confirm:{key:'test',name:'Delete',size:1e6,cmd:'pack_delete'}})
 assert.match(pending,/Delete cached files 1\.0 MB/)
 assert.match(pending,/packConfirmButtons/)
 assert.match(pending,/Cancel/)
 assert.match(pending,/Confirm deletion/)
 assert.doesNotMatch(pending,/packMore/)
 const downloading=card({},{transfer:{state:'downloading',bytes:1e6,total:2e6,speed:2e6}})
 assert.match(downloading,/aria-valuenow="50"/)
 assert.match(downloading,/MB\/s/)
 assert.match(downloading,/aria-label="Pause"/)
 assert.doesNotMatch(downloading,/packMore/)
})

test('business styles use shared color tokens and interface copy avoids middle-dot separators',async()=>{
 const {readdirSync}=await import('node:fs')
 // QA and the separate region/search, feedback and help migrations have independent owners.
 const excluded=new Set(['tokens.css','qa.css','map-layout.css','loot-command.css','feedback.css','map-help.css'])
 for(const file of readdirSync('ui',{recursive:true})){
  if(!/\.(?:tsx?|mjs|css|json)$/.test(file))continue
  const src=readFileSync('ui/'+file,'utf8')
  assert.doesNotMatch(src,/\u00b7|\\u00b7|&middot;|&#183;/i,file)
  if(file.endsWith('.css')&&!excluded.has(file))
   assert.doesNotMatch(src,/#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})\b/i,file)
 }
})

test('public desktop has no minimap runtime, global keyboard hooks or EFT process enumeration',()=>{
 const source=readdirSync('src-tauri/src',{recursive:true}).filter(f=>f.endsWith('.rs'))
 const rust=source.map(f=>readFileSync('src-tauri/src/'+f,'utf8')).join('\n')
 assert.doesNotMatch(rust,/\b(?:UnregisterHotKey|RegisterHotKey|GetForegroundWindow|GetAsyncKeyState|SetWindowsHookEx[AW]?|EnumWindows|QueryFullProcessImageNameW|Process32FirstW|ReadProcessMemory|WriteProcessMemory|publish_map|listen_map|overlay_\w+)\b|__NORTHLINE_MINIMAP__|"minimap"/i)
 const ui=readdirSync('ui',{recursive:true}).filter(f=>/\.(?:css|tsx?|mjs)$/.test(f))
 for(const f of ui)assert.doesNotMatch(readFileSync('ui/'+f,'utf8'),/__NORTHLINE_MINIMAP__|overlay_(mode|config|connect|drag|record)|listen_map|publish_map|WindowHud|小地图窗口|map-radar/,f)
})
test('only opt-in map requests can poll filenames, independently of raid clocks',()=>{
 const app=readFileSync('ui/main.tsx','utf8'),desk=readFileSync('src-tauri/src/desktop.rs','utf8')
 assert.ok(app.includes('capabilities.desktop&&readLocationEnabled(preferencesStore)'))
 assert.ok(app.includes('capabilities.desktop&&!saveLocationEnabled(preferencesStore,next)'))
 assert.ok(app.includes('if(!live||!capabilities.gameSync||!mapVisible||replay||!session||!clock)return'))
 const trigger=app.slice(app.indexOf('capabilities.desktop&&<Tooltip side="bottom"'),app.indexOf('<Button id="map-display"'))
 assert.match(trigger,/positionLabel.*positionState.*positionHint/)
 assert.ok(trigger.includes('id="screenshot-position" role="switch" aria-checked={live} data-state={tracking}'))
 assert.match(trigger,/aria-label=\{positionLabel.*positionState\} onClick=\{toggle\}>\s*<Camera aria-hidden="true"\/>\s*<\/Button>/)
 const css=readFileSync('ui/map-layout.css','utf8')
 assert.match(css,/#screenshot-position\{[^}]*width:36px;/)
 assert.match(css,/#screenshot-position\[data-state=mismatch\]::after\{background:var\(--text-warning\)/)
 assert.ok(app.includes("option('local-position',positionLabel,live,toggle"))
 assert.doesNotMatch(readFileSync('ui/portable-settings.ts','utf8'),/screenshot-position|locationKey/)
 assert.match(app,/gameSync\.observe\(live,session\)/)
 assert.match(readFileSync('ui/platform/index.ts','utf8'),/'observe',\{enabled\}/)
 assert.match(readFileSync('ui/platform/browser-feed.ts','utf8'),/if\(field==='screens'&&!screenReaders\)return/)
 assert.match(desk,/fn observe\(enabled:bool[^]*?if !enabled \{return Err/)
 assert.equal(desk.match(/\.poll\(true\)/g)?.length,1)
 assert.equal(desk.match(/\.poll\(false\)/g)?.length,2)
 assert.doesNotMatch(readFileSync('ui/RaidHistory.tsx','utf8'),/observePoint|sample\.point/)
})
test('SignPath gates both app and installer and can only create new drafts',()=>{
 const ci=readFileSync('.github/workflows/release-signpath.yml','utf8')
 assert.match(ci,/npm run build:store/)
 assert.match(ci,/cargo build --locked --release .*--features iso-store/)
 assert.equal(ci.match(/uses: signpath\/github-action-submit-signing-request@v3/g)?.length,2)
 assert.equal(ci.match(/artifact-configuration-slug:/g)?.length,2)
 assert.match(ci,/--no-binary-patching/)
 assert.match(ci,/Get-AuthenticodeSignature/)
 assert.match(ci,/gh release create .*--draft --verify-tag/)
 assert.doesNotMatch(ci,/gh release (?:edit|upload)|--draft=false|--clobber|release-cdn\.yml|npm run sync:r2/)
})
