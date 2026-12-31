import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {control,followReference,referenceUrl,taskReference} from '../ui/inapp.ts'

test('guide links use HTTPS, preserve web tabs and route desktop clicks to one command',async()=>{
 const calls=[],core={invoke:async(...a)=>{calls.push(a)}}
 const url=taskReference('597a0e5786f77426d66c0636')
 assert.equal(url,'https://www.eftarkov.com/task/597a0e5786f77426d66c0636')
 assert.equal(taskReference('../local'),undefined)
 assert.equal(followReference(url,undefined,assert.fail),false)
 assert.equal(followReference(url,core,assert.fail),true)
 for(const action of ['back','forward','reload','state','external'])await control(core,action)
 assert.deepEqual(calls,[['open_inapp_browser',{url}],...['back','forward','reload','state','external'].map(action=>['browser_control',{action}])])
})
test('task fallback encodes the title and follows the same reader policy as direct sources',()=>{
 const search=taskReference('../bad','化学品 & #1')
 assert.equal(search,'https://www.eftarkov.com/search?q=%E5%8C%96%E5%AD%A6%E5%93%81%20%26%20%231')
 for(const url of [search,taskReference('a'.repeat(24),'unused'),'https://escapefromtarkov.fandom.com/wiki/Chemical','https://tarkov.dev/']){
  const calls=[]
  assert.equal(followReference(url,undefined,assert.fail),false)
  assert.equal(followReference(url,{invoke:async(...a)=>calls.push(a)},assert.fail),true)
  assert.deepEqual(calls,[['open_inapp_browser',{url}]])
 }
})
test('untrusted links cannot pass through to the web or the desktop shell',()=>{
 for(const raw of ['javascript:alert(0)','file:///test','http://example.org','data:,hello','https://user@host','https://ipc.localhost','https://a\nb','//test']){
  assert.equal(referenceUrl(raw),undefined)
  let failed=false
  assert.equal(followReference(raw,{invoke:assert.fail},()=>failed=true),true)
  assert.equal(failed,true)
 }
})
test('native content is unprivileged and toolbar uses a matching height',()=>{
 const rust=readFileSync('src-tauri/src/browser.rs','utf8')
 assert.match(rust,/SetIsWebMessageEnabled\(false\)/)
 assert.match(rust,/SetAreHostObjectsAllowed\(false\)/)
 assert.doesNotMatch(rust,/with_ipc_handler|with_custom_protocol/)
 const h=Number(rust.match(/const HEIGHT: f64 = ([0-9.]+)/)[1])
 assert.ok(readFileSync('ui/reference.css','utf8').includes('height:'+h+'px'))
})
