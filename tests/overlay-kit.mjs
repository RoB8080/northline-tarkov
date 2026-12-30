import test from 'node:test'
import assert from 'node:assert/strict'
import {magnet,drop,fit,safeArea,drawer,restore,collide,cleanKey,exclusive} from '../ui/overlay-kit/layout.ts'
import {mapDefaults} from '../ui/map-layout.ts'

const nav=mapDefaults['map-nav']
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
test('drag off a rail and redock without losing fold state',()=>{
 const point={x:403,y:77}
 const free=drop({...nav,folded:true},point,410,1280)
 assert.deepEqual(free,{...point,side:'float',folded:true})
 assert.equal(drop(free,point,1279,1280).side,'right')
 assert.equal(nav.side,'left')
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
test('inward drawers avoid both same-side stacked windows in both locales',()=>{
 for(const side of ['left','right'])for(const safe of [small,large])for(const w of [394,445]){
  const at=width=>side==='right'?safe.x+safe.w-width:safe.x
  const a={x:at(w),y:safe.y,w,h:48},b={x:at(228),y:safe.y+58,w:228,h:310}
  for(const anchor of [a,b]){
   const panel=drawer(anchor,{w:310,h:458},safe,[a,b],side)
   inside(panel,safe)
   assert(!collide(a,panel)&&!collide(b,panel))
   assert(side==='right'?panel.x<anchor.x:panel.x>anchor.x)
  }
 }
})
test('two floating groups cannot trap a tall drawer in a narrow column',()=>{
 const a={x:271,y:21,w:394,h:48},b={x:870,y:50,w:228,h:320}
 const panel=drawer(a,{w:326,h:664},small,[a,b],'float')
 assert(panel.h<664&&panel.h>200)
 inside(panel,small)
 assert(!collide(a,panel)&&!collide(b,panel))
})
test('clamp and separate overlapping floating groups and cards',()=>{
 const a={x:950,y:140,w:200,h:285}
 const b=fit({...a,w:425,h:48},small,[a])
 const card=fit({...a,w:320,h:280},small,[a,b])
 assert(!collide(a,b)&&!collide(a,card)&&!collide(b,card))
 inside(b,small);inside(card,small)
})
test('restore valid positions only, ignore unknown windows and reset on empty or broken storage',()=>{
 const prefs={'map-nav':{x:123,y:456,side:'float',folded:true},'map-tools':{side:'up'},other:nav}
 const saved=restore(JSON.stringify(prefs),mapDefaults)
 assert.deepEqual(saved['map-nav'],prefs['map-nav'])
 assert.deepEqual(saved['map-tools'],mapDefaults['map-tools'])
 assert(!saved.other)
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
