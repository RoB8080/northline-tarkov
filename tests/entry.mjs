import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {firstVisit,welcomeKey} from '../ui/entry.ts'
import {needsSectionCap} from '../ui/v3/model.mjs'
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
