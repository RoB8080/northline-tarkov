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
 for(const key of ['tasks','layers','pins','radar']){
  state=exclusive(state,key)
  assert.equal(state,key)
 }
 assert.equal(exclusive(state,'radar'),undefined)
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
test('each drawer stays below its toolbar, flush to the dock and clear of centre',()=>{
 for(const safe of [small,large])for(const side of ['left','right'])for(const width of [164,280,316,336]){
  const edge=side==='left'?safe.x:safe.x+safe.w
  const a={x:side==='left'?edge:edge-510,y:safe.y,w:510,h:48}
  const d=dockSlots(a,safe,side,208)
  const rect={x:d.x(width),y:d.y,w:width,h:d.menuHeight}
  inside(rect,safe)
  assert.equal(rect.y,a.y+a.h+10)
  assert.equal(side==='left'?rect.x:rect.x+width,edge)
  assert(Math.abs(rect.x+width/2-(safe.x+safe.w/2))>width/2)
  assert.equal(rect.y+rect.h+10+208,safe.y+safe.h)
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
 for(const x of [80,710]){
  const a={x,y:210,w:440,h:46}
  const d=dockSlots(a,small,'float',320)
  assert.equal(d.x(280),x===80?x:x+160)
  assert(d.menuHeight>170&&d.menuHeight<d.available)
  assert.equal(dockSlots(a,small,'float',0).menuHeight,d.available)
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
