import {useEffect,useState} from 'react'
import {useLocale} from './Language'
import {keyLabel} from './radar'
import {dismissHelp,helpInitiallyOpen} from './map-preferences'
import './map-help.css'

type Panel='help'|'tasks'|'layers'|'btr'|'radar'
export function useMapPanel(mini:boolean,hidden:boolean){
 const [panel,set]=useState<Panel|null>(()=>!mini&&helpInitiallyOpen()?'help':null)
 function togglePanel(next:Panel){
  if(panel==='help')dismissHelp()
  window.dispatchEvent(new Event('northline-open-dock'))
  set(panel===next?null:next)
 }
 useEffect(()=>{
  if(!panel||hidden)return
  function hide(){set(null)}
  function escape(e:KeyboardEvent){
   if(e.key!=='Escape'||e.isComposing||e.defaultPrevented)return
   if(e.target instanceof HTMLElement&&e.target.closest('input,textarea,select,[contenteditable=true]'))return
   e.stopImmediatePropagation()
   if(panel==='help')dismissHelp()
   hide()
  }
  window.addEventListener('keydown',escape,true)
  window.addEventListener('northline-open-pins',hide)
  return ()=>{
   window.removeEventListener('keydown',escape,true)
   window.removeEventListener('northline-open-pins',hide)
  }
 },[panel,hidden])
 return {panel,togglePanel}
}

type Row=[string[],string]
export function MapHelp({close,screenshot,altReserved}:{close:()=>void;screenshot:string;altReserved:boolean}){
 const en=useLocale()==='en'
 const left=en?'LMB':'左键',wheel=en?'Wheel':'滚轮'
 const rows:Row[]=[
  [[left,en?'Drag':'拖拽'],en?'Pan':'平移'],
  [[en?'RMB':'右键',en?'Drag':'拖拽'],en?'Rotate':'旋转'],
  [[wheel],en?'Zoom':'缩放'],
  [[en?'Click building':'单击建筑'],en?'Lock cut':'锁定剖切'],
  [['Alt',wheel],en?'Floor':'切楼层'],
  [['PgUp','/','PgDn'],en?'Floor':'切楼层'],
  [['Esc'],en?'Unlock / Close':'解锁/关闭'],
  [altReserved?[en?'Pins button':'标记按钮']:['Alt','M'],en?'Toggle pins':'开关标记'],
  [['Shift',left],en?'Place pin':'放置标记'],
  [screenshot?keyLabel(screenshot).split('+'):[en?'Screenshot':'游戏截图键'],en?'Locate':'局内定位']
 ]
 const title=en?'Map controls':'地图操作'
 return <div id="map-guide" role="region" aria-label={title}>
   <div className="guideTitle">{title}<button type="button" aria-label={en?'Close':'关闭'} onClick={()=>{close();document.getElementById('map-help')?.focus()}}>×</button></div>
   {rows.map(([keys,label],i)=><div className="guideRow" key={i}>
    <span>{keys.map((k,j)=>k==='/'?<small key={k}>/</small>:<kbd key={j}>{k}</kbd>)}</span>
    <span>{label}{i===rows.length-1&&<small>{en?'Borderless':'无边框窗口'}</small>}</span>
   </div>)}
 </div>
}
