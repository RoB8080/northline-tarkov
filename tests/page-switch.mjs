import assert from 'node:assert/strict'

// Run only in an isolated browser profile. Never confirm the reset dialog.
export async function checkPageSwitches({click,run,waitFor,settled}){
 const pages={
  map:'.atlas:not([hidden]) #dock',profile:'#reset-progress',settings:'#paths',
  raids:'.raidsPage:not([hidden])',tasks:'.journal',stash:'.stash:not([hidden])',
  items:'.itemsPage:not([hidden]) .itemSplit:not([hidden])',hideout:'.itemsPage:not([hidden]) .homeSplit'
 }
 const visible=selector=>'!!document.querySelector('+JSON.stringify(selector)+')?.getClientRects().length'
 const geometry=`(()=>{
  const box=s=>{const {x,y,width,height}=document.querySelector(s).getBoundingClientRect();return [x,y,width,height]}
  return {height:document.querySelector('#root').scrollHeight,atlas:box('.atlas'),dock:box('#dock')}
 })()`
 await waitFor(visible('#map-tab'))
 await click('#map-tab')
 // The pins button mounts via an asynchronous portal and affects the dock position.
 await waitFor(visible(pages.map))
 await waitFor(visible('.pinSlot .qa-toggle'))
 await settled()
 const initial=await run(geometry)
 let checks=0
 async function check(page){
  await waitFor(visible(pages[page]))
  const state=await run(`({
   profiles:document.querySelectorAll('#reset-progress').length,
   dialogs:document.querySelectorAll('[role=alertdialog]').length,
   settings:document.querySelectorAll('#paths').length,
   shown:document.querySelectorAll('#root > main:not([hidden]), #root > section.stash:not([hidden])').length,
   copies:['.atlas','.raidsPage','.itemsPage','.journal','.stash','#dock'].map(s=>document.querySelectorAll(s).length)
  })`)
  assert.equal(state.profiles,Number(page==='profile'),page+' profile nodes')
  assert.equal(state.dialogs,0)
  assert.equal(state.settings,Number(page==='settings'))
  assert.equal(state.shown,1,page+' active views')
  assert.ok(state.copies.every(n=>n<=1),page+' duplicate panel')
  if(page==='map'){
   await waitFor(visible('.pinSlot .qa-toggle'))
   await settled()
   await waitFor('JSON.stringify('+geometry+')==='+JSON.stringify(JSON.stringify(initial)))
   assert.deepEqual(await run(geometry),initial)
   assert.ok(await run('(()=>{const b=document.querySelector("#dock").getBoundingClientRect();return b.top>=0&&b.bottom<=innerHeight&&b.left>=0&&b.right<=innerWidth})()'))
  }
  checks++
 }
 async function visit(page){
  await click('#'+page+'-tab')
  await check(page)
 }
 for(const game of ['regular','pvp-season','pve']){
  await visit('profile')
  await click('#reset-progress')
  await waitFor(visible('[role=alertdialog]'))
  await waitFor('document.querySelector("[role=alertdialog] button")===document.activeElement')
  await click('[role=alertdialog] button:first-of-type')
  await waitFor('!document.querySelector("[role=alertdialog]")')
  await click('#save-mode')
  const option='[data-slot=select-popup][data-open] [data-value="'+game+'"]'
  await waitFor(visible(option))
  await click(option)
  await waitFor('localStorage.getItem("northline.game")==='+JSON.stringify(game))
  await check('profile')
  for(const page of ['map','profile','settings','profile','raids','tasks','stash','items','hideout','map'])await visit(page)
 }
 return {checks,initial}
}
