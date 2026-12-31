import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {pageName,guide,validGuide} from '../ui/wiki.ts'
import {sectionIndices,extractGuide,imageUrl} from '../ui/wikiParser.ts'
import {cached,ttl,legacyCopy} from '../ui/wikiCache.ts'

const cdn='https://static.wikia.nocookie.net/escapefromtarkov_gamepedia/images/'
test('catalog pages are scoped to the EFT wiki including encoded punctuation',()=>{
 const tasks=JSON.parse(readFileSync('maps/tasks.json','utf8'))
 assert.ok(tasks.every(t=>pageName(t.wikiLink)))
 for(const bad of ['https://example.com/wiki/A','https://escapefromtarkov.fandom.com/wiki/../api.php','javascript:void(0)'])assert.equal(pageName(bad),undefined)
})
test('read all Guide and Walkthrough sections without repeating their subsections',()=>{
 assert.deepEqual(sectionIndices(['Dialogue','Guide','walkthrough','<b>Walkthrough</b>','Rewards','Guide'].map((line,i)=>({line,index:String(i+1),toclevel:i===2?2:1}))),[2,4,6])
})
test('complete paragraphs, short steps, nested lists, tables, captions and more than twenty images survive',()=>{
 const long='Start. Continue here. '+'full '.repeat(130)+'End.'
 const figures=Array.from({length:24},(_,i)=>'<li class="gallerybox"><a href="'+cdn+i+'.png"><img data-src="'+cdn+i+'.png/revision/latest/scale-to-width-down/640"></a><div class="gallerytext">Room '+i+'</div></li>').join('')
 const {blocks}=extractGuide('<h2>Guide</h2><h3>Route<span class="mw-editsection">edit</span></h3><p>'+long+'</p><ol><li>Go.<ul><li>Stop.</li></ul></li></ol><table><tr><td>A</td><td>B &amp; C</td></tr></table>'+figures+'<p>Extract.</p>')
 assert.deepEqual(blocks.slice(0,4).map(b=>b.text),['Route',long,'Go.','Stop.'])
 assert.deepEqual(blocks[4].rows[0].map(c=>c.text),['A','B & C'])
 assert.equal(blocks.filter(b=>b.type==='photo').length,24)
 assert.equal(blocks.at(-2).image.caption,'Room 23')
 assert.equal(blocks.at(-2).image.src,cdn+'23.png')
 assert.equal(blocks.at(-1).text,'Extract.')
})
test('only text and trusted raster images survive hostile Wiki responses',()=>{
 for(const url of [cdn+'../a.jpg',cdn+'evil.svg','javascript:alert(0)','https://example.com/x.png',cdn+'a.png%2f..%2fb.png'])assert.equal(imageUrl(url),undefined)
 const {blocks}=extractGuide('<style>bad</style><script>bad()</script><iframe srcdoc="evil"></iframe><svg onload="bad()"></svg><a href="javascript:bad()">Safe</a><img src="data:text/html,bad" onerror="bad()"><p>&lt;script&gt;</p>')
 assert.deepEqual(blocks,[{type:'text',text:'Safe'},{type:'text',text:'<script>'}])
 assert.doesNotMatch(readFileSync('ui/WikiGuide.tsx','utf8'),/dangerouslySetInnerHTML|innerHTML/)
})
test('persistent hit, explicit refresh, expiry, stale offline fallback and invalid entries',async()=>{
 const rows=new Map()
 const cache={get:async k=>rows.get(k),put:async(k,s)=>rows.set(k,s)}
 let count=0,offline=false
 const read=(force=false)=>cached(cache,'id+url',force,async()=>{if(offline)throw Error('offline');return ++count},n=>n>0,()=>1)
 assert.equal((await read()).data,1)
 assert.equal((await read()).source,'cache')
 assert.equal((await read(true)).data,2)
 rows.get('id+url').time-=ttl
 assert.equal((await read()).data,3)
 rows.get('id+url').time-=ttl
 offline=true
 assert.deepEqual(await read(),{source:'stale',data:3})
 rows.get('id+url').time-=ttl*4
 await assert.rejects(read(),/offline/)
 rows.set('id+url',{time:Date.now(),data:-1})
 await assert.rejects(read(),/offline/)
})
test('in-flight work shared only within task and page, browser CORS errors use desktop fallback',async t=>{
 const fetch=globalThis.fetch
 t.after(()=>{delete globalThis.window;globalThis.fetch=fetch})
 globalThis.fetch=async()=>{throw new TypeError('CORS')}
 let calls=0
 globalThis.window={__TAURI__:{core:{invoke:async(_,args)=>{
  calls++
  return JSON.stringify({parse:args.section?{text:'<p>Full. Text.</p>'}:{sections:[{line:'Guide',index:'3'}]}})
 }}}}
 const a=guide('id','Debut')
 assert.equal(a,guide('id','Debut'))
 assert.deepEqual((await a).data.blocks,[{type:'text',text:'Full. Text.'}])
 assert.equal(calls,2)
 await Promise.all([guide('id2','Debut'),guide('id','Other')])
 assert.equal(calls,6)
})
test('details open by default and unlock delay only belongs to locked tasks',()=>{
 const ui=readFileSync('ui/Tasks.tsx','utf8')
 assert.match(ui,/WikiGuide expanded taskId=\{t.id\}/)
 assert.match(ui,/state==='locked'\?unlockDelay/)
 assert.match(ui,/guidePane scroll[^]*taskChecklist scroll/)
})

test('semantic wiki tables keep safe spans and icon images, not decorative alt or executable attributes',()=>{
 const {blocks}=extractGuide('<table><tr><th colspan="3">Related Quest Items</th></tr><tr><th rowspan="2">Type</th><td><img alt="Salewa Icon 2" src="'+cdn+'x.png" onload="evil()"></td><td colspan="800">Yes</td></tr></table>')
 const [table]=blocks
 assert.equal(table.caption,'Related Quest Items')
 const [head,icon,last]=table.rows[0]
 assert.ok(head.header&&head.rowSpan===2)
 assert.equal(last.colSpan,1)
 assert.equal(icon.images[0].thumb,cdn+'x.png')
 assert.equal(icon.text,'')
 assert.doesNotMatch(JSON.stringify(blocks),/Icon 2|evil/)
 assert.ok(validGuide({blocks}))
 last.rowSpan=-1
 assert.ok(!validGuide({blocks}))
 const css=readFileSync('ui/wiki.css','utf8')
 assert.match(css,/\.wikiPhoto img\{display:block;width:auto;height:auto;max-width:100%;max-height:360px/)
 assert.doesNotMatch(css,/aspect-ratio|\.wikiPhoto:hover img/)
})
test('legacy flat rows are offline only',async()=>{
 const data={blocks:[{type:'row',text:'A / B'}]}
 assert.ok(!validGuide(data))
 const store={get:async()=>({data,time:Date.now()})}
 assert.equal((await legacyCopy(store,'old',doc=>validGuide(doc,true))).source,'stale')
})
