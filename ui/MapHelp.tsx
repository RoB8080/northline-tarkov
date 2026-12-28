import {useExiting} from './motion'
import {useEffect,useState} from 'react'
import {useLocale} from './Language'
import {panelKey} from './controls'
import {dismissHelp,helpInitiallyOpen,loadDock,saveDock,toggleDock,type Dock} from './map-preferences'
import './map-help.css'

type Panel='archive'|'help'|'tasks'|'radar'
export function useMapPanel(mini:boolean,hidden:boolean,hasBtr:boolean){
 const [tasksOpen,setTasks]=useState(false)
 const [panel,set]=useState<Panel|null>(()=>!mini&&helpInitiallyOpen()?'help':null)
 const [stack,arrange]=useState<Dock[]>(()=>!mini&&loadDock()?['layers']:[])
 const [wide,resize]=useState(()=>window.innerWidth>=1200)
 useEffect(()=>{
  const query=matchMedia('(min-width: 1200px)')
  const change=()=>resize(query.matches)
  query.addEventListener('change',change)
  return ()=>query.removeEventListener('change',change)
 },[])
 useEffect(()=>{
  if(!wide)arrange(old=>old.slice(-1))
 },[wide])
 function togglePanel(next:Panel|Dock){
  if(next==='tasks'){
   setTasks(v=>!v)
   return
  }
  if(panel==='help')dismissHelp()
  window.dispatchEvent(new Event('northline-open-dock'))
  if(next==='layers'||next==='btr'){
   // A temporary popup can cover the saved filter panel. Reveal it on the first click.
   const updated=panel&&stack.includes(next)?stack:toggleDock(stack,next,wide)
   set(null);arrange(updated)
   if(next==='layers'||!wide)saveDock(updated.includes('layers'))
  }else set(panel===next?null:next)
 }
 useEffect(()=>{
  if(hidden||mini)return
  function hide(){
   if(panel==='help')dismissHelp()
   set(null);arrange([])
  }
  function canvasClick(e:MouseEvent){
   if(panel==='help'&&e.target instanceof HTMLCanvasElement&&e.target.closest('.viewport')){
    dismissHelp()
    set(null)
   }
  }
  window.addEventListener('click',canvasClick,true)
  function keys(e:KeyboardEvent){
   if(e.key==='Escape'&&document.querySelector('.taskPeek'))return
   const action=panelKey(e,e.target instanceof HTMLElement?e.target:document.activeElement as HTMLElement|null)
   if(!action||e.repeat||(action==='btr'&&!hasBtr))return
   const next=action==='close'?panel??stack.at(-1)??(tasksOpen?'tasks':undefined):action
   if(!next)return
   e.preventDefault()
   e.stopImmediatePropagation()
   togglePanel(next)
  }
  window.addEventListener('keydown',keys,true)
  window.addEventListener('northline-open-pins',hide)
  return ()=>{
   window.removeEventListener('click',canvasClick,true)
   window.removeEventListener('keydown',keys,true)
   window.removeEventListener('northline-open-pins',hide)
  }
 },[panel,stack,wide,hidden,mini,hasBtr,tasksOpen])
 return {panel,togglePanel,tasksOpen,layers:!panel&&stack.includes('layers'),btrOpen:!panel&&stack.includes('btr')}
}

type Row=[string[],string]
export function MapHelp({close,altReserved,hasBtr}:{hasBtr:boolean;close:()=>void;altReserved:boolean}){
 const en=useLocale()==='en'
 const left=en?'LMB':'左键',wheel=en?'Scroll':'滚轮'
 const rows:Row[]=[
  [[en?'Left drag':'左键拖拽'],en?'Pan view':'平移视角'],
  [[en?'Right drag':'右键拖拽'],en?'Orbit view':'旋转视角'],
  [[wheel],en?'Zoom':'缩放'],
  [[en?'Click building':'单击建筑'],en?'Lock floor':'锁定楼层剖切'],
  [['Alt',wheel],en?'Switch floor':'切换楼层'],
  [['PgUp','/','PgDn'],en?'Switch floor':'切换楼层'],
  [[']'],en?'Filters':'筛选'],
  ...(hasBtr?[[['['],en?'BTR routes':'BTR 线路'] as Row]:[]),
  [['?'],en?'Guide':'操作说明'],
  [['Esc'],en?'Unlock / Close':'解锁 / 关闭'],
  [altReserved?[en?'Pins button':'标记按钮']:['Alt','M'],en?'Toggle pins':'开关标记'],
  [['Shift',left],en?'Place pin':'放置标记'],
  [[en?'Screenshot key':'游戏截图键'],en?'Locate (Borderless)':'无边框局内定位']
 ]
 const title=en?'Map controls':'地图操作'
 return <div id="map-guide" inert={useExiting()} role="region" aria-label={title}>
   <div className="guideTitle">{title}<button type="button" aria-label={en?'Close':'关闭'} onClick={()=>{close();document.getElementById('map-help')?.focus()}}>×</button></div>
   {rows.map(([keys,label],i)=><div className="guideRow" key={i}>
    <span>{keys.map((k,j)=>k==='/'?<small key={k}>/</small>:<kbd key={j} title={i===rows.length-1?(en?'Press the in-game screenshot key (default PrintScreen) to locate automatically.':'在游戏内按截图键（默认 PrintScreen）即可自动定位。'):undefined}>{k}</kbd>)}</span>
    <span>{label}{i===rows.length-1&&<small>{en?'Default PrintScreen':'默认 PrintScreen'}</small>}</span>
   </div>)}
 </div>
}
