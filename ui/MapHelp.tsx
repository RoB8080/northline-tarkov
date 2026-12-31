import {useExiting} from './motion'
import {useEffect,useState} from 'react'
import {useLocale} from './Language'
import {panelKey} from './controls'
import {dismissHelp,helpInitiallyOpen,loadDock,saveDock} from './map-preferences'
import {exclusive} from './overlay-kit/layout'
import './map-help.css'

type Panel='help'|'tasks'|'radar'|'layers'|'btr'
export function useMapPanel(mini:boolean,hidden:boolean,hasBtr:boolean){
 const [active,setActive]=useState<Panel|undefined>(()=>mini?undefined:helpInitiallyOpen()?'help':loadDock()?'layers':undefined)
 const [display,setDisplay]=useState<'main'|'mini'>('main')
 function closePanels(){
  if(active==='help')dismissHelp()
  window.dispatchEvent(new Event('northline-open-dock'))
  setActive(undefined);saveDock(false)
 }
 function togglePanel(next:Panel){
  if(active==='help')dismissHelp()
  window.dispatchEvent(new Event('northline-open-dock'))
  const value=exclusive(active,next)
  saveDock(value==='layers')
  setActive(value);setDisplay('main')
 }
 useEffect(()=>{
  if(mini)return
  if(hidden){
   window.addEventListener('overlay-layout-reset',closePanels)
   return ()=>window.removeEventListener('overlay-layout-reset',closePanels)
  }
  function pins(){
   if(active==='help')dismissHelp()
   setActive(undefined);saveDock(false)
  }
  function canvasClick(e:MouseEvent){
   if((active==='help'||active==='radar')&&e.target instanceof Element&&e.target.matches('.viewport,.viewport > canvas'))closePanels()
  }
  function keys(e:KeyboardEvent){
   if(document.querySelector('dialog[open],[data-slot=select-popup][data-open]')||e.key==='Escape'&&document.querySelector('.taskPeek,.goalMenu,.spotMenu,#region-list:not([hidden])'))return
   const action=panelKey(e,e.target instanceof HTMLElement?e.target:document.activeElement as HTMLElement|null)
   if(!action||e.repeat||action==='btr'&&!hasBtr||action==='close'&&!active)return
   e.preventDefault();e.stopImmediatePropagation()
   if(action==='close')closePanels()
   else togglePanel(action)
  }
  window.addEventListener('overlay-layout-reset',closePanels)
  window.addEventListener('click',canvasClick,true)
  window.addEventListener('keydown',keys,true)
  window.addEventListener('northline-open-pins',pins)
  return ()=>{
   window.removeEventListener('overlay-layout-reset',closePanels)
   window.removeEventListener('click',canvasClick,true)
   window.removeEventListener('keydown',keys,true)
   window.removeEventListener('northline-open-pins',pins)
  }
 },[active,hidden,mini,hasBtr])
 return {helpOpen:active==='help',display:active==='radar'?display:undefined,setDisplay,togglePanel,
  tasksOpen:active==='tasks',layers:active==='layers',btrOpen:active==='btr'}
}

type Row=[string[],string]
export function MapHelp({close,altReserved,hasBtr}:{hasBtr:boolean;close:()=>void;altReserved:boolean}){
 const en=useLocale()==='en'
 const left=en?'LMB':'左键',wheel=en?'Scroll':'滚轮'
 const rows:Row[]=[
  [[en?'Left drag':'左键拖拽'],en?'Pan view':'平移视角'],
  [[en?'Right drag':'右键拖拽'],en?'Orbit view':'旋转视角'],
  [[wheel],en?'Zoom':'缩放'],
  [[en?'Click building':'单击建筑'],en?'Focus floors':'切换楼层器'],
  [['Alt',wheel],en?'Switch floor':'切换楼层'],
  [['PgUp','/','PgDn'],en?'Switch floor':'切换楼层'],
  [['H'],en?'Hide controls':'隐藏控件'],
  [[']'],en?'Filters':'筛选'],
  ...(hasBtr?[[['['],en?'BTR routes':'BTR 线路'] as Row]:[]),
  [['?'],en?'Guide':'操作说明'],
  [['Esc'],en?'Close':'关闭'],
  [altReserved?[en?'Pins button':'标点按钮']:['Alt','M'],en?'Toggle pins':'开关标点'],
  [['Shift',left],en?'Place pin':'放置标记'],
  [[en?'Screenshot key':'游戏截图键'],en?'Locate (Borderless)':'无边框局内定位']
 ]
 const title=en?'Map controls':'地图操作'
 return <div data-drawer="map-tools" id="map-guide" inert={useExiting()} role="region" aria-label={title}>
   <div className="guideTitle">{title}<button type="button" aria-label={en?'Close':'关闭'} onClick={()=>{close();document.getElementById('map-help')?.focus()}}>×</button></div>
   {rows.map(([keys,label],i)=><div className="guideRow" key={i}>
    <span>{keys.map((k,j)=>k==='/'?<small key={k}>/</small>:<kbd key={j} title={i===rows.length-1?(en?'Press the in-game screenshot key (default PrintScreen) to locate automatically.':'在游戏内按截图键（默认 PrintScreen）即可自动定位。'):undefined}>{k}</kbd>)}</span>
    <span>{label}{i===rows.length-1&&<small>{en?'Default PrintScreen':'默认 PrintScreen'}</small>}</span>
   </div>)}
 </div>
}
