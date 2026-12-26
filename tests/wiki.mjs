import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {pageName,sectionIndex,extractGuide,photos,guide} from '../ui/wiki.ts'

test('catalog pages are scoped to the EFT wiki including encoded punctuation',()=>{
 const tasks=JSON.parse(readFileSync('maps/tasks.json','utf8'))
 assert.ok(tasks.every(t=>pageName(t.wikiLink)))
 for(const bad of ['https://example.com/wiki/A','https://escapefromtarkov.fandom.com/wiki/../api.php','javascript:void(0)'])assert.equal(pageName(bad),undefined)
})
test('only Guide, no dialogue, template UI, icons, small images or third party sources',()=>{
 assert.equal(sectionIndex({parse:{sections:[{line:'Dialogue',index:'2'},{line:'Guide',index:'6'}]}}),6)
 const images=['Room.jpg','QuestIcon.png','Avatar.png','Small.png','Evil.jpg']
 const {points,captions}=extractGuide({parse:{images,text:'<table><p>Dialogue should not be shown</p></table><p>Take the stairs to the east. Longer details.</p>'+images.map(name=>'<figure><img data-image-name="'+name+'"><figcaption>North door</figcaption></figure>').join('')}})
 assert.deepEqual(points,['Take the stairs to the east.'])
 assert.equal(captions.size,3)
 const pages=images.map(name=>({title:'File:'+name,imageinfo:[{url:(name==='Evil.jpg'?'https://example.com/':'https://static.wikia.nocookie.net/escapefromtarkov_gamepedia/images/')+name,width:name==='Small.png'?120:1280,height:720}]}))
 assert.deepEqual(photos({query:{pages}},captions).map(p=>p.caption),['North door'])
})
test('same page shares in-flight work and errors degrade to a link',async()=>{
 const fetch=globalThis.fetch
 globalThis.fetch=async()=>{throw new TypeError("CORS")}
 let calls=0
 globalThis.window={__TAURI__:{core:{invoke:async()=>{calls++;throw Error()}}}}
 try{const a=guide('Debut');assert.equal(a,guide('Debut'));assert.equal(await a,undefined);assert.equal(calls,1)}
 finally{delete globalThis.window;globalThis.fetch=fetch}
})
