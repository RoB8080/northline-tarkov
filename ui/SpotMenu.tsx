import {useEffect,useRef} from 'react'
import {Crosshair,Flag,Trash2,MessageSquarePlus,MapPin,KeyRound,Package,LogIn,LogOut,Layers,Ruler,Pencil,Slash} from 'lucide-react'
import {colors,setTemporary,type TempPin} from './temp-pins'
import {flip,spotKey,type RaidTools} from './raid-marks'
import {levelTag} from './marker-level'
import {openFeedback} from './feedback'
import type {View} from './MapCanvas'
import type {Pin} from './qa-data'
export type Spot={x:number;y:number;pin:Pin;temp?:TempPin;station?:number;kind:string;reserved?:boolean}
export function SpotMenu({s,tools,en,close,calibrate,update,cut}:{s:Spot;tools:RaidTools;en:boolean;close:()=>void;calibrate:(depart:boolean,id:number)=>void;update:(v:Partial<View>)=>void;cut:boolean}){
 const ref=useRef<HTMLDivElement>(null)
 useEffect(()=>{
  const outside=(e:Event)=>{if(!ref.current?.contains(e.target as Node))close()}
  const key=(e:KeyboardEvent)=>{if(e.key==='Escape')close()}
  window.addEventListener('pointerdown',outside,true)
  window.addEventListener('wheel',outside,true)
  window.addEventListener('keydown',key)
  return()=>{window.removeEventListener('pointerdown',outside,true);window.removeEventListener('wheel',outside,true);window.removeEventListener('keydown',key)}
 },[close])
 const {pin,temp,station}=s,{marks,patch,pins,map}=tools,key=spotKey(pin.world)
 const isTarget=marks.exit===key,off=marks.excluded.includes(key),own=marks.spawn&&spotKey(marks.spawn)===key
 const measure=<button onClick={()=>patch({measure:{start:pin.world}})}><Ruler/>{en?'Measure':'测距'}</button>
 const report=<button onClick={()=>openFeedback(pin)}><MessageSquarePlus/>{en?'Report issue':'反馈问题'}</button>
 const add=(i:number)=>setTemporary(map,[...pins,{...pin,tag:['战术点','危险区','物资点','钥匙'][i],color:colors[[0,3,1,2][i]]}])
 return <div ref={ref} className="goalMenu goalAction spotMenu" style={{left:Math.max(12,Math.min(s.x,innerWidth-242)),top:Math.max(68,Math.min(s.y,innerHeight-164))}} onContextMenu={e=>e.preventDefault()} onClick={e=>{if((e.target as HTMLElement).closest('button'))close()}}>
 {temp?<><button onClick={()=>window.dispatchEvent(new CustomEvent('northline:edit-pin',{detail:temp}))}><Pencil/>{en?'Edit':'编辑'}</button>{measure}{report}
 <button className="removePin" onClick={()=>{
  setTemporary(map,pins.filter(p=>p!==temp))
  tools.offer({label:en?'Pin deleted':'标点已删除',run:()=>setTemporary(map,pins)})
 }}><Trash2/>{en?'Delete':'删除'}</button></>:station?<><button disabled={s.reserved} onClick={()=>calibrate(false,station)}><LogIn/>{en?'Arrived':'刚到站'}</button><button disabled={s.reserved} onClick={()=>calibrate(true,station)}><LogOut/>{en?'Departed':'刚离站'}</button>{measure}</>:s.kind==='extract'?<>
 <button onClick={()=>patch({exit:isTarget?undefined:key,excluded:marks.excluded.filter(k=>k!==key)})}><Flag/>{isTarget?(en?'Clear target':'取消目标'):(en?'Target extract':'目标撤离')}</button>
 <button onClick={()=>patch({exit:isTarget?undefined:marks.exit,excluded:flip(marks.excluded,key)})}><Slash/>{off?(en?'Available':'恢复可用'):(en?'Unavailable':'不可用')}</button>{measure}</>:s.kind.startsWith('spawn-')?<>
 <button onClick={()=>patch({spawn:own?undefined:pin.world})}><Crosshair/>{own?(en?'Clear spawn':'取消出生'):(en?'My spawn':'本局出生')}</button>{measure}{report}</>:<>
 <div className="quickPins"><small>{en?'Pin':'打标点'}</small>{[MapPin,Crosshair,Package,KeyRound].map((Icon,i)=><button key={i} title={(en?['Normal','Combat','Loot','Key']:['常规','交火','舔包','钥匙'])[i]} style={{color:colors[[0,3,1,2][i]]}} onClick={()=>add(i)}><Icon/></button>)}</div>
 {measure}
 {cut?<button onClick={()=>update({mode:'D',floor:0,follow:false,exterior:performance.now(),replayCuts:undefined})}><Layers/>{en?'Exterior':'回全景'}</button>:!!pin.building&&!!pin.hitFloor&&<button onClick={()=>update({mode:'D',x:pin.world.x,z:pin.world.z,range:55,follow:false,floor:0,replayCuts:[[pin.building!,pin.hitFloor!]]})}><Layers/>{en?'Lock':'切到此层'} {levelTag(pin.hitFloor)}</button>}
 {report}</>}
 </div>
}
