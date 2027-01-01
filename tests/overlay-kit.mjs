import {keepPinned,mapHover,mapWheelTarget} from '../ui/map-pointer.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import {magnet,drop,fit,safeArea,dropdownSlots,dockSlots,restore,collide,cleanKey,exclusive} from '../ui/overlay-kit/layout.ts'
import {mapDefaults} from '../ui/map-layout.ts'

const tools=mapDefaults
const small=safeArea(1280,800-56)
const large=safeArea(2560,1440-56)
function inside(b,s){
 assert(b.x>=s.x&&b.y>=s.y&&b.x+b.w<=s.x+s.w&&b.y+b.h<=s.y+s.h)
}

test('both screen edges accept the entire group, including pointer capture outside the viewport',()=>{
 for(const width of [1280,2560]){
  assert.equal(magnet(-3,width),'left')
  assert.equal(magnet(54,width),'left')
  assert.equal(magnet(width-54,width),'right')
  assert.equal(magnet(width+4,width),'right')
  assert.equal(magnet(width/2,width),'float')
 }
})
test('drag off the toolbar rail and redock on either edge',()=>{
 const point={x:403,y:77}
 const free=drop(tools,point,410,1280)
 assert.deepEqual(free,{...point,side:'float'})
 assert.equal(drop(free,point,1279,1280).side,'right')
 assert.equal(drop(free,point,1,1280).side,'left')
 assert.equal(tools.side,'right')
})
test('one active drawer replaces its sibling or closes on repeat',()=>{
 let state
 for(const key of ['tasks','layers','pins','display']){
  state=exclusive(state,key)
  assert.equal(state,key)
 }
 assert.equal(exclusive(state,'display'),undefined)
})
test('resize 2560 to 1280 moves a detached panel to the closest safe spot without rewriting saved coordinates',()=>{
 const b={x:1940,y:1150,w:416,h:48}
 assert.deepEqual(fit(b,large,[]),b)
 const placed=fit(b,small,[])
 inside(placed,small)
 assert.equal(placed.x+placed.w,1264)
 assert.equal(placed.y+placed.h,678)
 assert.deepEqual(fit(b,large,[]),b)
})
test('drawers leave a fixed outside lane for floors and otherwise sit flush to the dock',()=>{
 for(const safe of [small,large])for(const side of ['left','right'])for(const width of [164,280,316,336]){
  const edge=side==='left'?safe.x:safe.x+safe.w
  const a={x:side==='left'?edge:edge-510,y:safe.y,w:510,h:48}
  const d=dockSlots(a,safe,side,64)
  const rect={x:d.x(width),y:d.y,w:width,h:d.menuHeight}
  inside(rect,safe)
  assert.equal(rect.y,a.y+a.h+10)
  assert.equal(side==='left'?rect.x:rect.x+width,edge+(side==='left'?74:-74))
  const flush=dockSlots(a,safe,side,0)
  assert.equal(flush.y,d.y)
  assert.equal(flush.x(width)+(side==='left'?0:width),edge)
  assert(Math.abs(rect.x+width/2-(safe.x+safe.w/2))>width/2)
  assert.equal(rect.y+rect.h,safe.y+safe.h)
 }
})
test('the map dropdown stays at its own trigger without closing or overlapping a drawer',()=>{
 for(const safe of [small,large])for(const side of ['left','right']){
  const anchor={x:side==='left'?16:safe.w-480,y:14,w:496,h:48}
  const button={x:anchor.x+30,y:20,w:85,h:36}
  const slots=dockSlots(anchor,safe,side,0)
  for(const w of [280,342,380]){
   const {list,drawer}=dropdownSlots(button,127,{x:slots.x(w),y:slots.y,w,h:320},safe)
   assert.equal(list.x,button.x)
   assert.equal(list.y,button.y+46)
   inside(list,safe);inside(drawer,safe)
   assert.ok(!collide(list,drawer))
  }
 }
})

test('floating menu alignment follows its half and reserves space for narrow controls',()=>{
 for(const x of [105,710]){
  const a={x,y:210,w:440,h:46}
  const d=dockSlots(a,small,'float',64)
  assert.equal(d.x(280),x===105?x:x+160)
  assert(d.menuHeight>170)
  assert.equal(dockSlots(a,small,'float',0).menuHeight,d.menuHeight)
 }
})
test('clamp and separate overlapping floating groups and cards',()=>{
 const a={x:950,y:140,w:200,h:285}
 const b=fit({...a,w:425,h:48},small,[a])
 const card=fit({...a,w:320,h:280},small,[a,b])
 assert(!collide(a,b)&&!collide(a,card)&&!collide(b,card))
 inside(b,small);inside(card,small)
})
test('restore valid positions only, ignore unknown windows and reset on empty or broken storage',()=>{
 const p={x:123,y:456,side:'float'}
 assert.deepEqual(restore(JSON.stringify(p),tools),p)
 assert.deepEqual(restore(JSON.stringify({'map-tools':{...p,folded:true},other:tools}),tools),p)
 assert.deepEqual(restore('{"side":"up","x":0,"y":1}',tools),tools)
 assert.deepEqual(restore(null,mapDefaults),mapDefaults)
 assert.deepEqual(restore('{',mapDefaults),mapDefaults)
})
test('clean view ignores text input, editing, modifiers and repeats',()=>{
 const key={key:'h'}
 assert(cleanKey(key,null))
 assert(cleanKey({key:'H'},{closest:()=>null}))
 for(const flag of ['altKey','ctrlKey','metaKey','shiftKey','isComposing','repeat','defaultPrevented'])
  assert(!cleanKey({...key,[flag]:true},null))
 assert(!cleanKey(key,{isContentEditable:true}))
 for(const field of ['input','textarea','select','textbox','combobox'])
  assert(!cleanKey(key,{closest:query=>query.includes(field)}))
})

test('zoom ignores stationary reprojections and rearms only after travel beyond the last cooldown',()=>{
 const gate=mapHover(),at=clientX=>({clientX,clientY:120})
 assert.ok(gate.move(at(50),0))
 for(const now of [10,115,235,440]){
  gate.suspend(at(50),now)
  assert.equal(gate.move(at(50),now+5),false)
 }
 assert.equal(gate.move(at(51),710),false)
 assert.equal(gate.move(at(51.75),1400),false)
 assert.ok(gate.move(at(52),1401))
 assert.equal(gate.move(at(52),1500),false)
})

test('drag release uses the final position even after a long pan',()=>{
 const gate=mapHover()
 gate.suspend({clientX:100,clientY:100},0)
 gate.suspend({clientX:100,clientY:320},1300)
 assert.equal(gate.move({clientX:100,clientY:320},2000),false)
 assert.ok(gate.move({clientX:100,clientY:321},2001))
})

test('map wheel continues over short interactive markers but native scroll owns long lists including at boundaries',()=>{
 const canvas={},style=el=>el
 assert.equal(mapWheelTarget(canvas,canvas,style),true)
 for(const name of ['lootCard','areaCard','taskPeek','inspect','qa-pins','goalMenu','spotMenu']){
  const panel={clientHeight:300,scrollHeight:300,overflowY:'auto'}
  const list={parentElement:panel,clientHeight:200,scrollHeight:200,overflowY:'auto'}
  const button={parentElement:list,closest:s=>s.split(',').includes('.'+name)?panel:null}
  const zoom=()=>mapWheelTarget(button,canvas,style)
  assert.ok(zoom())
  list.scrollHeight=450
  for(const scrollTop of [0,120,250]){list.scrollTop=scrollTop;assert.equal(zoom(),false)}
  list.scrollHeight=180
  assert.ok(zoom())
  panel.scrollHeight=320
  assert.equal(zoom(),false)
 }
 assert.equal(mapWheelTarget({closest:()=>null},canvas,style),false)
})

test('continuous zoom dismisses a preview while a deliberate click can pin immediately and survive the next wheel',()=>{
 const canvas={},gate=mapHover(),p={clientX:11,clientY:70}
 const short={clientHeight:90,scrollHeight:90,closest:()=>short}
 const preview={locked:false},clicked={locked:true}
 let card=gate.move(p,0)?preview:undefined
 assert.equal(card,preview)
 for(const [i,target] of [short,canvas,canvas,short].entries()){
  assert.ok(mapWheelTarget(target,canvas,()=>({overflowY:'auto'})))
  gate.suspend(p,100*i+1)
  card=keepPinned(card)
  assert.equal(gate.move(p,100*i+10),false)
  assert.equal(card,i<2?undefined:clicked)
  if(i===1)card=clicked
 }
 assert.ok(gate.move({...p,clientY:71},600))
})

test('mirrored map picker and open drawer clear the same fixed floor rail at both edges',()=>{
 for(const safe of [small,large])for(const side of ['left','right']){
  const anchor={x:side==='left'?safe.x:safe.x+safe.w-480,y:safe.y,w:480,h:46}
  const button={x:side==='left'?anchor.x+28:anchor.x+386,y:anchor.y+5,w:90,h:36}
  const d=dockSlots(anchor,safe,side,64)
  const strip={x:side==='left'?safe.x:safe.x+safe.w-64,y:d.y,w:64,h:204}
  const {list,drawer}=dropdownSlots(button,175,{x:d.x(335),y:d.y,w:335,h:d.menuHeight},d.menuSafe)
  inside(list,safe);inside(drawer,safe)
  assert(!collide(list,drawer)&&!collide(list,strip)&&!collide(drawer,strip))
 }
})
