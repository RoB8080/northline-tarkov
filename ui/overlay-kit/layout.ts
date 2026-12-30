export type Side='left'|'right'|'float'
export type Point={x:number;y:number}
export type Box=Point&{w:number;h:number}
export type Placement=Point&{side:Side;folded:boolean}
export type Layout=Record<string,Placement>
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
export function drawer(anchor:Box,size:Pick<Box,'w'|'h'>,safe:Box,used:Box[],side:Side){
 const left=side==='right'||side==='float'&&anchor.x+anchor.w/2>safe.x+safe.w/2
 const x=left?anchor.x-size.w-gap:anchor.x+anchor.w+gap
 const place=(h:number)=>fit({x,y:anchor.y,w:size.w,h},safe,used)
 const full=place(size.h)
 if(!used.some(b=>collide(b,full)))return full
 // Two free windows can split the entire canvas into narrow columns. Find
 // the tallest remaining vertical slot and scroll the drawer inside it.
 const tops=[safe.y,...used.map(b=>b.y+b.h+gap)]
 const ends=[safe.y+safe.h,...used.map(b=>b.y-gap)]
 const heights=tops.flatMap(t=>ends.map(end=>end-t)).filter(h=>h>0&&h<size.h)
 for(const h of heights.sort((a,b)=>b-a)){
  const p=place(h)
  if(!used.some(b=>collide(b,p)))return p
 }
 return full
}
export function restore(raw:string|null,defaults:Layout):Layout{
 try{
  const stored=JSON.parse(raw??'null')
  const result={...defaults}
  for(const id of Object.keys(defaults)){
   const p=stored?.[id]
   if(p&&['left','right','float'].includes(p.side)&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&typeof p.folded==='boolean')
    result[id]={side:p.side,x:p.x,y:p.y,folded:p.folded}
  }
  return result
 }catch{return defaults}
}
export function exclusive<T extends string>(active:T|undefined,next:T):T|undefined{
 return active===next?undefined:next
}
export function cleanKey(e:Pick<KeyboardEvent,'key'|'repeat'|'ctrlKey'|'metaKey'|'shiftKey'|'altKey'|'isComposing'|'defaultPrevented'>,
 target:Pick<HTMLElement,'isContentEditable'|'closest'>|null){
 return e.key.toLowerCase()==='h'&&!e.repeat&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.shiftKey&&!e.isComposing&&!e.defaultPrevented&&
  !target?.isContentEditable&&!target?.closest('input,textarea,select,[role="textbox"],[role="combobox"],[contenteditable="true"]')
}
