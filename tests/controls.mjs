import assert from 'node:assert/strict'

// CDP smoke checks run on the empty progress page-switch fixture only.
export async function checkControls({click,run,waitFor,call}){
 const key=async(key,modifiers=0)=>{
  for(const type of ['rawKeyDown','keyUp'])await call('Input.dispatchKeyEvent',{type,key,modifiers,windowsVirtualKeyCode:({ArrowLeft:37,ArrowRight:39,Escape:27,k:75})[key]})
 }
 const exists=selector=>'document.querySelector('+JSON.stringify(selector)+')'
 for(const page of ['profile','hideout']){
  await click('#'+page+'-tab')
  const trigger=page==='profile'?'#reset-progress':'#reset-hideout'
  await waitFor('!!'+exists(trigger))
  const modal=exists('[role=alertdialog]')
  for(const escape of [true,false]){
   await run(exists(trigger)+'.focus()')
   await click(trigger)
   await waitFor(modal+'?.querySelector("button")===document.activeElement')
   if(escape)await key('Escape')
   else await click('[role=alertdialog] button:first-child')
   await waitFor('!'+modal)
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
 await key('k',2)
 await waitFor('!!'+exists('#loot-search'))
 const composing=await run(exists('#loot-search')+'.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true,cancelable:true,isComposing:true}))')
 assert.equal(composing,true,'IME Enter should belong to the editor')
 await key('Escape')
 await waitFor('!'+exists('#loot-search'))
}
