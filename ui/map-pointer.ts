type Position=Pick<MouseEvent,'clientX'|'clientY'>

// Wheel events can outlive their original DOM target. Rearm hover only on
// actual pointer travel after the last gesture, never by timer or reprojection.
export function mapHover(){
 let until=0,x=NaN,y=NaN
 // Wheel coordinates can be integral while PointerEvent retains subpixels.
 function remember(p:Position){x=Math.floor(p.clientX);y=Math.floor(p.clientY)}
 return {
  suspend(p:Position,now:number){
   remember(p)
   until=now+280
  },
  move(p:Position,now:number){
   const lastX=x,lastY=y
   remember(p)
   return now>=until&&(x!==lastX||y!==lastY)
  }
 }
}

export function keepPinned<T extends {locked:boolean}>(card:T|undefined){
 return card?.locked?card:undefined
}

// Only map-space overlays participate. Drawers, controls and dialogs outside
// these cards own their wheel events. Keep native scrolling even at the ends.
const overlays='.lootCard,.areaCard,.taskPeek,.inspect,.qa-pins,.spotMenu,.goalMenu'
export function mapWheelTarget(target:Element,canvas:Element,style:(el:Element)=>Pick<CSSStyleDeclaration,'overflowY'>=el=>getComputedStyle(el)){
 if(target===canvas)return true
 const panel=target.closest(overlays)
 if(!panel)return false
 for(let el:Element|null=target;el;el=el.parentElement){
  if(el.scrollHeight>el.clientHeight&&/^(auto|scroll|overlay)$/.test(style(el).overflowY))return false
  if(el===panel)break
 }
 return true
}
