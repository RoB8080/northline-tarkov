export type Radar={camera:'north'|'heading';cut:'A'|'B'|'C';zoom:number;dock:'left'|'center'|'right'}
type Target={x:number;z:number;yaw?:number}
export function radarCamera(config:Radar,home:Target,player?:Target|null){
 const heading=config.camera==='heading'&&!!player
 return {x:player?.x??home.x,z:player?.z??home.z,range:config.zoom,
  follow:heading,yaw:heading?player.yaw??Math.PI:Math.PI,pitch:heading?45:83,mode:config.cut,floor:0}
}
export function freshness(capturedAt:number|undefined,now:number){
 if(!capturedAt)return {label:'待定位',tone:'waiting'}
 const age=Math.max(0,Math.floor((now-capturedAt)/1000))
 return {label:'更新于 '+(age<60?age+'s':Math.floor(age/60)+'m')+' 前',tone:age<10?'fresh':age<60?'recent':'old'}
}
type Input=Pick<KeyboardEvent,'key'|'code'|'altKey'|'ctrlKey'|'shiftKey'|'metaKey'>
export function recordKey(e:Input){
 const code=e.code&&e.code!=='Unidentified'?e.code:e.key
 if(!code||code==='Unidentified'||/^(Shift|Control|Alt|Meta)(Left|Right)?$/.test(code))return ''
 const key=code.replace(/^Key([A-Z])$/,'$1').replace(/^Digit(\d)$/,'$1')
 return [e.ctrlKey&&'Ctrl',e.altKey&&'Alt',e.shiftKey&&'Shift',e.metaKey&&'Meta',key].filter(Boolean).join('+')
}
export const keyLabel=(v:string)=>v.replace(/\bMeta\+/,'Win+').replace(/\bEqual$/,'=').replace(/\bMinus$/,'-')
export const clampRange=(n:number)=>Math.round(Math.min(800,Math.max(40,n)))
