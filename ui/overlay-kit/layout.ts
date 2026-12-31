export type Side='left'|'right'|'float'
export type Point={x:number;y:number}
export type Box=Point&{w:number;h:number}
export type Placement=Point&{side:Side}
export const gap=10
export function safeArea(width:number,height:number):Box{
 return {x:16,y:14,w:Math.max(0,width-32),h:Math.max(0,height-80)}
}
export function magnet(x:number,width:number):Side{
 if(x<=54)return 'left'
 if(x>=width-54)return 'right'
 return 'float'
}
export function drop(p:Placement,origin:Point,pointerX:number,width:number):Placement{
 return {...p,...origin,side:magnet(pointerX,width)}
}
const bound=(v:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,v))
export function clampBox(b:Box,s:Box):Box{
 return {w:Math.min(b.w,s.w),h:Math.min(b.h,s.h),
  x:bound(b.x,s.x,s.x+s.w-b.w),y:bound(b.y,s.y,s.y+s.h-b.h)}
}
export function collide(a:Box,b:Box){
 return a.x+a.w+gap>b.x&&b.x+b.w+gap>a.x&&a.y+a.h+gap>b.y&&b.y+b.h+gap>a.y
}
// A closest free position is either the requested point or flush with an obstacle.
export function fit(wanted:Box,safe:Box,used:Box[]){
 const origin=clampBox(wanted,safe)
 if(!used.some(b=>collide(b,origin)))return origin
 const xs=[origin.x],ys=[origin.y]
 for(const b of used){
  xs.push(b.x-wanted.w-gap,b.x+b.w+gap)
  ys.push(b.y-wanted.h-gap,b.y+b.h+gap)
 }
 let best=origin,score=Infinity
 for(const x of xs)for(const y of ys){
  const p=clampBox({...wanted,x,y},safe)
  if(used.some(b=>collide(p,b)))continue
  const d=(p.x-wanted.x)**2+(p.y-wanted.y)**2
  if(d<score){best=p;score=d}
 }
 return best
}
export const rightAligned=(anchor:Box,safe:Box,side:Side)=>
 side==='right'||side==='float'&&anchor.x+anchor.w/2>safe.x+safe.w/2

// The narrow floor strip owns the outside edge. Menus share the remaining
// width so opening even a full-height drawer never moves the floor buttons.
export function dockSlots(anchor:Box,safe:Box,side:Side,stripWidth:number){
 const right=rightAligned(anchor,safe,side)
 const reserved=stripWidth?stripWidth+gap:0
 const menuSafe={...safe,x:safe.x+(right?0:reserved),w:safe.w-reserved}
 const x=(w:number)=>bound(right?anchor.x+anchor.w-w:anchor.x,menuSafe.x,menuSafe.x+menuSafe.w-w)
 const y=anchor.y+anchor.h+gap
 return {right,x,y,menuSafe,menuHeight:Math.max(0,safe.y+safe.h-y)}
}
// Keep the picker anchored to its button even with another drawer open.
export function dropdownSlots(button:Box,width:number,drawer:Box|undefined,safe:Box){
 const x=bound(button.x,safe.x,safe.x+safe.w-width)
 const y=button.y+button.h+gap
 const list={x,y,w:width,h:safe.y+safe.h-y}
 if(!drawer||!collide(list,drawer))return {list,drawer}
 const right=x+width+gap,left=x-drawer.w-gap
 if(right+drawer.w<=safe.x+safe.w)return {list,drawer:{...drawer,x:right}}
 if(left>=safe.x)return {list,drawer:{...drawer,x:left}}
 // Very narrow windows can only fit the two scroll areas vertically.
 list.h=Math.floor((list.h-gap)/2)
 return {list,drawer:{...drawer,y:y+list.h+gap,h:Math.min(list.h,drawer.h)}}
}

export function restore(raw:string|null,defaults:Placement):Placement{
 try{
  const saved=JSON.parse(raw??'null')
  const p=saved?.['map-tools']??saved
  if(p&&['left','right','float'].includes(p.side)&&Number.isFinite(p.x)&&Number.isFinite(p.y))
   return {side:p.side,x:p.x,y:p.y}
 }catch{/* Use defaults */}
 return defaults
}
export function exclusive<T extends string>(active:T|undefined,next:T):T|undefined{
 return active===next?undefined:next
}
export function cleanKey(e:Pick<KeyboardEvent,'key'|'repeat'|'ctrlKey'|'metaKey'|'shiftKey'|'altKey'|'isComposing'|'defaultPrevented'>,
 target:Pick<HTMLElement,'isContentEditable'|'closest'>|null){
 return e.key.toLowerCase()==='h'&&!e.repeat&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.shiftKey&&!e.isComposing&&!e.defaultPrevented&&
  !target?.isContentEditable&&!target?.closest('input,textarea,select,[role="textbox"],[role="combobox"],[role="listbox"],[contenteditable="true"]')
}
