import {W,H,type Viewport,type Cell} from './questGraph.ts'

export type Rect={left:number;right:number;top:number;bottom:number}
export function windowFor(v:Viewport,w:number,h:number,margin=240):Rect{
 return {left:(-v.x-margin)/v.scale,right:(w-v.x+margin)/v.scale,
  top:(-v.y-margin)/v.scale,bottom:(h-v.y+margin)/v.scale}
}
export function contains(a:Rect,b:Rect){
 return a.left<=b.left&&a.right>=b.right&&a.top<=b.top&&a.bottom>=b.bottom
}
export function visibleCard(r:Rect,c:Cell){
 return c.x+W+12>=r.left&&c.x-12<=r.right&&c.y+H+12>=r.top&&c.y-12<=r.bottom
}
// Include Bezier handles, routed elbows and arrows even with both ends offscreen.
export function visibleLink(r:Rect,a:Cell,b:Cell){
 const x=a.x+W,y=b.x
 return Math.min(x,y-40)<=r.right&&Math.max(x+40,y)>=r.left&&
  Math.min(a.y,b.y)-16<=r.bottom&&Math.max(a.y,b.y)+H>=r.top
}
