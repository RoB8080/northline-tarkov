import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {firstVisit,welcomeKey} from '../ui/entry.ts'
import {needsSectionCap} from '../ui/v3/model.mjs'
import {localeKey,preferredLocale,readLocale,languageOptions} from '../ui/locale.ts'
import {readSettings} from '../ui/portable-settings.ts'
import {locale,setLocale,subscribe} from '../ui/i18n.ts'
import {smoothRim} from '../ui/v3/display-rim.mjs'

test('first run skips returning profiles and respects skip even before a profile write',()=>{
 const book='northline.profilesByMode.v1'
 const state=new Map(),store={getItem:key=>state.get(key)??null}
 assert(firstVisit(store,book))
 for(const key of [welcomeKey,book,'northline.map.v1.dismissed','northline.game','northline.journal.v1']){
  state.set(key,'{}')
  assert(!firstVisit(store,book))
  state.clear()
 }
 assert(!firstVisit({getItem(){throw Error('unavailable')}},book))
})
test('static home has direct entry links, lazy downloads and no workspace imports',()=>{
 const source=file=>readFileSync(file,'utf8')
 assert.match(source('home.html'),/href="\/app"/)
 assert.match(source('ui/home.ts'),/await import\('\.\/home-download'\)/)
 assert.doesNotMatch(source('ui/home.ts')+source('home.html'),/three|main\.tsx|\/maps\/|\/packs\/|<canvas/)
 const vite=source('vite.config.mts')
 assert.match(vite,/dist-web\/404\.html/)
 assert.match(vite,/dist-web\/app\.html/)
 assert.match(source('ui/Welcome.tsx'),/<GameFolders[\s\S]*<ProgressData/)
 assert.match(source('ui/Paths.tsx'),/id="open-welcome"/)
})
test('only solid structural cuts receive section caps, never stair flights or walkovers',()=>{
 assert.equal(needsSectionCap({category:'stairs',cut_role:'structure'}),false)
 assert.equal(needsSectionCap({category:'structure',walkover:true}),false)
 assert.equal(needsSectionCap({category:'wall'}),true)
})
test('perimeter smoothing is bounded, retains height and connectivity, and leaves survey data untouched',()=>{
 const source=[0,1,0, .25,1,0, .25,1,.25, .25,1,0, 8,3,2, 9,3,2]
 const before=source.slice()
 const line=smoothRim(source)
 assert.deepEqual(source,before)
 assert.deepEqual(line.slice(3,6),line.slice(9,12))
 assert(line[3]<.25&&line[5]>0)
 for(let i=0;i<source.length;i+=3){
  assert.equal(line[i+1],source[i+1])
  assert(Math.hypot(line[i]-source[i],line[i+2]-source[i+2])<.25)
 }
 assert.deepEqual([...line.slice(-6)],source.slice(-6))
})

test('language follows the browser only until a supported explicit choice exists',()=>{
 for(const language of ['zh','zh-CN','zh-Hant-TW','ZH-hk'])assert.equal(readLocale(null,language),'zh-CN')
 for(const language of ['en','fr-CA','ja','de',''])assert.equal(readLocale(undefined,language),'en')
 assert.equal(readLocale('invalid','de'),'en')
 assert.equal(readLocale('zh-CN','en-US'),'zh-CN')
 assert.equal(readLocale('en','zh-TW'),'en')
})

test('home buttons translate both ways and pass only an explicit choice to the workspace',async t=>{
 const saved=new Map()
 const store={getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,v)}
 const buttons=languageOptions.map(([value])=>({value,setAttribute(name,v){this[name]=v}}))
 const headline={dataset:{en:'Plan your raid in 3D'},childNodes:['3D 战术地图'],replaceChildren(text){this.text=text}}
 const html={},description={content:'中文描述'}
 const fakeDocument={documentElement:html,querySelector:s=>s.startsWith('meta')?description:{},
  querySelectorAll:s=>s==='#language button'?buttons:[headline]}
 for(const [name,value] of Object.entries({document:fakeDocument,window:{addEventListener(){}},localStorage:store})){
  const orig=Object.getOwnPropertyDescriptor(globalThis,name)
  Object.defineProperty(globalThis,name,{configurable:true,value})
  t.after(()=>{if(orig)Object.defineProperty(globalThis,name,orig);else delete globalThis[name]})
 }
 await import('../ui/home.ts')
 assert.equal(saved.size,0)
 for(const [button,copy] of [[buttons[1],headline.dataset.en],[buttons[0],headline.childNodes[0]]]){
  button.onclick()
  assert.equal(headline.text,copy)
  assert.equal(html.lang,button.value)
  assert.deepEqual(buttons.map(b=>b['aria-pressed']),buttons.map(b=>String(b===button)))
  assert.equal(saved.get(localeKey),button.value)
  assert.equal(preferredLocale(store),button.value)
  assert.equal(readSettings(store).language,button.value)
  assert(firstVisit(store,'profile'))
 }
})
test('the first guide control changes live language before folders and import on both platforms',()=>{
 const source=readFileSync('ui/Welcome.tsx','utf8')
 assert.match(source,/welcomeLanguage[\s\S]*aria-pressed=\{language===value\}[\s\S]*setLocale\(value\)[\s\S]*<GameFolders[\s\S]*<ProgressData/)
 const seen=[],off=subscribe(()=>seen.push(locale()))
 try{for(const [value] of languageOptions)setLocale(value)}
 finally{off();setLocale('zh-CN')}
 assert.deepEqual(seen,['zh-CN','en'])
})

test('language selectors always use the two endonyms, including the static entry page',()=>{
 const read=file=>readFileSync(file,'utf8')
 assert.deepEqual(languageOptions,[['zh-CN','中文'],['en','English']])
 const group=read('home.html').match(/<div id="language"[^]*?<\/div>/)[0]
 assert.match(group,/translate="no"/)
 assert.deepEqual([...group.matchAll(/<button[^>]*lang="([^"]+)"[^>]*>([^<]+)<\/button>/g)].map(m=>m.slice(1)),languageOptions)
 for(const file of ['ui/Welcome.tsx','ui/Paths.tsx']){
  const src=read(file)
  assert.match(src,/languageOptions\.map/)
  assert.match(src,/translate="no"/)
  assert.doesNotMatch(src,/简体中文|Chinese|英文/)
 }
})
test('project shortcuts use a named, keyboard-accessible vector link with isolated navigation',()=>{
 for(const file of ['home.html','ui/Welcome.tsx']){
  const link=readFileSync(file,'utf8').match(/<a class(?:Name)?="repoLink"[^]*?<\/a>/)[0]
  assert.match(link,/target="_blank" rel="noopener noreferrer"/)
  assert.match(link,/aria-label="GitHub" title="GitHub"/)
  assert.match(link,/<(?:svg|Github) [^>]*aria-hidden="true"/)
  assert.doesNotMatch(link,/>\s*GitHub/)
  if(file==='home.html')assert.ok(link.includes('https://github.com/RoB8080/northline-tarkov'))
  else assert.ok(link.includes('external.follow(repository,'))
 }
})
