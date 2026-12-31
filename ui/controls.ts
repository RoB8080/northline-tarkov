function shortcutAllowed(e:{key:string;altKey?:boolean;metaKey?:boolean;ctrlKey?:boolean;isComposing?:boolean;defaultPrevented?:boolean},target:{tagName?:string;isContentEditable?:boolean;closest?:(selector:string)=>unknown}|null){
 if(e.altKey||e.ctrlKey||e.metaKey||e.isComposing||e.defaultPrevented||target?.isContentEditable)return false
 if(/^(INPUT|TEXTAREA|SELECT)$/i.test(target?.tagName||'')||target?.closest?.('[contenteditable]:not([contenteditable="false"]),[role="textbox"],[role="combobox"],[role="listbox"],[data-slot="select-popup"]'))return false
 return true
}
type Keys=Parameters<typeof shortcutAllowed>
export function panelKey(...args:Keys){
 if(!shortcutAllowed(...args))return
 switch(args[0].key){
  case ']':return 'layers'
  case '[':return 'btr'
  case '?':return 'help'
  case 'Escape':return 'close'
 }
}
export function mapKey(...args:Keys){
 if(!shortcutAllowed(...args))return ''
 const [e]=args
 const key=e.key.toLowerCase()
 return /^[wasdqe]$/.test(key)?key:''
}

type Pose={x:number;z:number;yaw:number;pitch:number;range:number}
export function shift(yaw:number,pitch:number,right:number,up:number){
 const c=Math.cos(yaw),s=Math.sin(yaw),forward=up/Math.sin(pitch*Math.PI/180)
 // Game X is mirrored into Three's world. Project the camera basis onto XZ.
 return {x:c*right+s*forward,z:-s*right+c*forward}
}
export function hasMotion(keys:ReadonlySet<string>){
 return keys.has('q')!==keys.has('e')||keys.has('a')!==keys.has('d')||keys.has('w')!==keys.has('s')
}
export function advance(p:Pose,held:ReadonlySet<string>,dt:number){
 const axis=(a:string,b:string)=>Number(held.has(a))-Number(held.has(b))
 const turn=axis('e','q')*dt*100*Math.PI/180
 const right=axis('d','a'),up=axis('w','s')
 const distance=dt*p.range*.55/Math.max(1,Math.hypot(right,up))
 const d=shift(p.yaw-turn*.5,p.pitch,distance*right,distance*up)
 return {x:p.x+d.x,z:p.z+d.z,yaw:p.yaw-turn,follow:false}
}

// At yaw π the camera looks towards world −Z. The compass rotates with the map.
export const northBearing=(yaw:number)=>Math.PI-yaw
export const dragYaw=(initial:number,dx:number)=>initial-dx*Math.PI/600
