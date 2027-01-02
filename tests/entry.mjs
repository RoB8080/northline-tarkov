import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {firstVisit,welcomeKey} from '../ui/entry.ts'
import {needsSectionCap} from '../ui/v3/model.mjs'
import {localeKey,preferredLocale,readLocale,languageOptions} from '../ui/locale.ts'
import {readSettings} from '../ui/portable-settings.ts'
import {locale,setLocale,subscribe} from '../ui/i18n.ts'
import {smoothRim} from '../ui/v3/display-rim.mjs'
import {slides,mountShowcase} from '../ui/showcase.ts'

test('home and both guides share four lightweight local screenshots without booting the renderer',()=>{
 assert.equal(slides.length,4)
 assert.equal(new Set(slides.map(s=>s.image)).size,4)
 let total=0
 for(const slide of slides){
  const data=readFileSync(new URL(slide.image))
  assert.equal(data.toString('ascii',8,12),'WEBP')
  total+=data.length
  for(const copy of [slide.title,slide.alt,slide.copy])assert(copy[0]&&copy[1])
 }
 assert(total<320*1024)
 for(const file of ['ui/home.ts','ui/Welcome.tsx'])assert.match(readFileSync(file,'utf8'),/mountShowcase\(/)
 assert.doesNotMatch(readFileSync('ui/showcase.ts','utf8'),/fetch\(|webgl|canvas|three|\/packs\/|\/maps\//i)
})

test('slideshow pauses on hover and focus, preserves manual choices across language changes and detaches',t=>{
 class Element extends EventTarget{
  children=[]
  dataset={}
  append(node){this.children.push(node)}
  setAttribute(key,value){this[key]=value}
  replaceChildren(){this.children=[]}
  focus(){this.focused=true}
 }
 const doc=Object.assign(new EventTarget(),{createElement:()=>new Element()})
 const motion=Object.assign(new EventTarget(),{matches:false})
 let tick
 const win={setTimeout(fn){tick=fn;return 1}}
 for(const [key,value] of Object.entries({document:doc,window:win,matchMedia:()=>motion,clearTimeout:()=>{tick=undefined}})){
  const orig=Object.getOwnPropertyDescriptor(globalThis,key)
  Object.defineProperty(globalThis,key,{configurable:true,value})
  t.after(()=>{if(orig)Object.defineProperty(globalThis,key,orig);else delete globalThis[key]})
 }
 const host=new Element(),view=mountShowcase(host,true)
 view.translate(false)
 const [tabs,panel,controls]=host.children
 const image=panel.children[0].children[0]
 assert.equal(image.src,slides[0].image)
 for(const [enter,leave] of [['mouseenter','mouseleave'],['focusin','focusout']]){
  host.dispatchEvent(new Event(enter))
  assert.equal(tick,undefined)
  host.dispatchEvent(new Event(leave))
  assert.equal(typeof tick,'function')
 }
 tick()
 assert.equal(image.src,slides[1].image)
 tabs.children[1].onkeydown({key:'End',preventDefault(){}})
 assert(tabs.children[3].focused)
 view.translate(true)
 assert.equal(image.alt,slides[3].alt[1])
 assert.equal(tick,undefined)
 controls.children[5].onclick()
 assert.equal(image.src,slides[0].image)
 controls.children[0].onclick()
 assert.equal(image.src,slides[3].image)
 controls.children[3].onclick()
 assert.equal(tabs.children[2]['aria-selected'],'true')
 view.destroy()
 doc.dispatchEvent(new Event('visibilitychange'))
 assert.equal(host.children.length,0)
 for(const auto of [false,true]){
  motion.matches=auto
  const guide=mountShowcase(host,auto)
  guide.translate(false)
  assert.equal(tick,undefined)
  guide.destroy()
 }
})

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
 const fakeDocument={documentElement:html,querySelector:s=>s.startsWith('meta')?description:s==='#showcase'?null:{},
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
