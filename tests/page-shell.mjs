import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createElement as h} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {createServer} from 'vite'

const ui=file=>readFileSync('ui/'+file,'utf8')

test('one width marker belongs to the active content track even with mounted background tabs',async t=>{
 const server=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,watch:null},
  esbuild:{jsx:'automatic'},optimizeDeps:{noDiscovery:true},appType:'custom'})
 t.after(()=>server.close())
 const {PageShell,PageBody,PageSidebar,PageMain,PageHeader,PageFooter}=await server.ssrLoadModule('/ui/PageShell.tsx')
 const render=props=>renderToStaticMarkup(h(PageShell,props,
  h(PageHeader,null,'head'),h(PageBody,null,h(PageSidebar,{size:'wide',scroll:'nested'},'list'),h(PageMain,null,'report')),h(PageFooter,null,'legend')))
 const markup=render({})
 assert.match(markup,/^<main data-page-shell="contained"/)
 assert.match(markup,/head.*pageBody.*pageSidebar.*data-size="wide" data-scroll="nested".*list.*pageMain.*data-scroll="pane".*report.*legend/)
 assert.match(render({width:'full'}),/data-page-shell="full"/)
 const hidden=render({hidden:true})
 assert.match(hidden,/<main hidden/)
 assert.doesNotMatch(hidden,/data-page-shell=/)
})

test('content pages share a single 1600px rail, only crafts expand and the atlas stays independent',()=>{
 const css=ui('page-shell.css')
 assert.match(css,/\.pageShell\{[^}]*width:100%;margin-inline:auto/)
 assert.match(css,/\[data-page-shell="contained"\]\{max-width:1600px;padding:var\(--page-inset\)/)
 assert.match(css,/\.pageBody,\.pageSidebar,\.pageMain\{display:flex;min-height:0;min-width:0/)
 assert.match(css,/\.pageSidebar,\.pageMain\{[^}]*overflow-y:auto/)
 assert.doesNotMatch(css,/#[a-f\d]{3,8}\b/i)
 for(const name of ['Raids','ProfilePage','Items','Tasks']){
  const source=ui(name+'.tsx')
  assert.match(source,/<PageShell\b/)
  assert.match(source,/<PageBody\b/)
  assert.match(source,/<PageMain\b/)
  if(name!=='Items')assert.doesNotMatch(source,/width="full"/)
 }
 assert.match(ui('Items.tsx'),/width=\{home&&page==='crafts'\?'full':'contained'\}/)
 assert.match(ui('Hideout.tsx'),/listElement=\{<PageHeader\/>\}[\s\S]*<PageBody className="craftBoard">[\s\S]*<PageFooter className="craftLegend">[\s\S]*<PageSidebar/)
 assert.doesNotMatch(ui('main.tsx'),/PageShell/)
 for(const name of ['raids','tasks','items','console','loot-command','hideout'])
  assert.doesNotMatch(ui(name+'.css'),/\.(?:raidColumns|raidReport|accountGrid|hoStations|itemSplit|raidBrief)\s*\{[^}]*max-width:\s*\d+px/)
})

test('contained pages share the root canvas and only the full craft board paints a deep track',()=>{
 assert.match(ui('style.css'),/:root\s*\{[^}]*background:var\(--background\)/)
 assert.doesNotMatch(ui('page-shell.css'),/\.pageShell(?:\[data-page-shell="contained"\])?\s*\{[^}]*background(?:-color)?:/)
 for(const name of ['raids','tasks','items','console','loot-command','hideout']){
  const css=ui(name+'.css').replace(/\.craftBoard\{[^}]*\}/g,'')
  assert.doesNotMatch(css,/var\(--surface-track\)/,name)
 }
})
