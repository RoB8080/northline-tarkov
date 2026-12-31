import assert from 'node:assert/strict'

// CDP smoke checks run on the empty progress page-switch fixture only.
export async function checkControls({click,run,waitFor,call,settled}){
 const key=async(key,modifiers=0)=>{
  for(const type of ['rawKeyDown','keyUp'])await call('Input.dispatchKeyEvent',{type,key,code:({k:'KeyK',' ':'Space'})[key]||key,modifiers,windowsVirtualKeyCode:({ArrowLeft:37,ArrowRight:39,Escape:27,k:75,' ':32})[key]})
 }
 const exists=selector=>'document.querySelector('+JSON.stringify(selector)+')'
 for(const page of ['profile','hideout']){
  await click('#'+page+'-tab')
  const trigger=page==='profile'?'#profile-more':'#hideout-more'
  await waitFor('!!'+exists(trigger))
  const modal=exists('[role=alertdialog]')
  for(const escape of [true,false]){
   await run(exists(trigger)+'.focus()')
   await click(trigger)
   const action=page==='hideout'?'#reset-hideout':'#reset-progress'
   await waitFor('!!'+exists(action))
   await click(action)
   await waitFor(modal+'?.querySelector("button")===document.activeElement')
   if(escape)await key('Escape')
   else await click('[role=alertdialog] button:first-child')
   await waitFor('!'+modal)
   if(page==='profile'&&await run('!!'+exists(action)))await key('Escape')
   await waitFor(exists(trigger)+'===document.activeElement')
  }
 }
 await run(exists('.stationBar [role=tab]')+'.focus()')
 await key('ArrowRight')
 await waitFor('!!'+exists('.stationBar [role=tab]:nth-child(2)[aria-selected=true]'))
 await key('ArrowLeft')
 await waitFor('!!'+exists('.stationBar [role=tab]:first-child[aria-selected=true]'))
 await click('#items-tab')
 await waitFor('!!'+exists('.cmdMap[data-variant=ghost]'))
 await run(exists('#items-search')+'.focus()')
 await call('Input.insertText',{text:'电池'})
 await waitFor('!!'+exists('.cmdSearch .nlClear'))
 await click('.cmdSearch .nlClear')
 await waitFor(exists('#items-search')+'===document.activeElement && !document.activeElement.value')
 await click('#map-tab')
 await waitFor(exists('#dock')+'?.getBoundingClientRect().width>0')
 await settled()
 await checkCommandControls({run,waitFor,call})
 await click('#tasks-tab')
 const toggle='.multi>button',chosen='.multiList [role=checkbox][aria-checked=true]'
 await waitFor('!!'+exists(toggle))
 const openFilter=async()=>{
  const {x,y}=await run('(()=>{const r='+exists(toggle)+'.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()')
  for(const type of ['mousePressed','mouseReleased'])await call('Input.dispatchMouseEvent',{type,x,y,button:'left',clickCount:1})
  await waitFor('!!'+exists('.multiList[data-open]:not([data-starting-style])'))
 }
 const dismiss=async()=>{
  await key('Escape')
  await waitFor(exists(toggle)+'.getAttribute("aria-expanded")==="false"')
  await waitFor(exists(toggle)+'===document.activeElement')
 }
 await openFilter()
 const option=exists('.multiList [role=checkbox]')
 await waitFor('!!'+option)
 await run(option+'.focus()')
 await waitFor(option+'===document.activeElement')
 await key(' ')
 await waitFor('!!'+exists(chosen))
 await dismiss()
 await openFilter()
 await waitFor('!!'+exists(chosen))
 await run(exists('.multiList button')+'.focus()')
 await click('.multiList button')
 await waitFor('!'+exists(chosen))
 await dismiss()
 await click('#map-tab')
 await waitFor(exists('#dock')+'?.getBoundingClientRect().width>0')
 await settled()
 await waitFor('!!'+exists('.viewport canvas')+'&&!'+exists('.mapLoading'))
 await run(exists('#feedback-open')+'.focus()')
 await click('#feedback-open')
 await waitFor('!!'+exists('.feedback input:focus'))
 await click('.fbCapture')
 await waitFor(exists('.fbThumb img')+'?.naturalWidth>0')
 await click('.fbThumb')
 await waitFor('!!'+exists('.fbZoom .fbClose:focus'))
 await key('k',2)
 assert.equal(await run('!!'+exists('#loot-search')),false,'modal preview blocks map search')
 await key('Escape')
 await waitFor('!'+exists('.fbZoom')+'&&!!'+exists('.feedback .fbThumb:focus'))
 await key('Escape')
 await waitFor('!'+exists('.feedback')+'&&!!'+exists('#feedback-open:focus'))
}

// Run with the map visible and a neutral catalog. Close the draft without committing any pins.
export async function checkCommandControls({run,waitFor,call}){
 const key=async(key,modifiers=0)=>{
  const code=({k:'KeyK',' ':'Space'})[key]||key
  const windowsVirtualKeyCode=({k:75,' ':32,ArrowUp:38,ArrowDown:40,Enter:13,Escape:27})[key]
  for(const type of ['rawKeyDown','keyUp'])await call('Input.dispatchKeyEvent',{type,key,code,modifiers,windowsVirtualKeyCode})
 }
 await run('document.querySelector("#region").focus()')
 await key('ArrowDown')
 await waitFor('document.activeElement.matches("#region-list [data-highlighted]")')
 const active='document.activeElement.dataset.map'
 const first=await run(active)
 await key('ArrowDown')
 await waitFor(active+'!=='+JSON.stringify(first)+'&&!!'+active)
 await key('ArrowUp')
 await waitFor(active+'==='+JSON.stringify(first))
 await key('Escape')
 await waitFor('document.activeElement.id==="region"&&!document.querySelector("#region-list")?.offsetWidth')
 await run('document.querySelector("#map-tasks").focus()')
 await key('k',2)
 await waitFor('document.activeElement.id==="loot-search"&&!!document.querySelector(".lootDialog .cmdRow")')
 const composing=await run('document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true,cancelable:true,isComposing:true}))')
 assert.equal(composing,true,'IME Enter should belong to the editor')
 await key(' ')
 await waitFor('document.querySelectorAll(".cmdFoot>div button").length===1')
 await key('ArrowDown')
 await key('Enter')
 await waitFor('document.querySelectorAll(".cmdFoot>div button").length===2')
 await run('document.querySelector(".lootDialog .nlSelect").focus()')
 await key('ArrowDown')
 await waitFor('!!document.querySelector(".lootDialog [role=listbox]")?.offsetWidth')
 await key('Escape')
 await waitFor('!document.querySelector(".lootDialog [role=listbox]")?.offsetWidth')
 assert.equal(await run('document.querySelectorAll(".cmdFoot>div button").length'),2)
 await key('Escape')
 await waitFor('!document.querySelector("#loot-search")&&document.activeElement.id==="map-tasks"')
}
