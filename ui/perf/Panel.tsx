import {useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react'
import {Activity,ChartNoAxesColumn,ChevronDown,ChevronUp,FolderOpen,GripVertical,Radio,Square,X} from 'lucide-react'
import {attach,Monitor,defaults,preferences,type Preferences} from './monitor'
import {encode,fileName,type Capture} from './trace'
import {Analysis,Wave} from './Timeline'
import './perf.css'

export type Invoke=<T>(cmd:string,args?:object)=>Promise<T>
type Platform={en:boolean;invoke?:Invoke}
const key='northline.performance.v1'
let prefs=defaults
try{prefs=preferences(localStorage.getItem(key))}catch{/* Storage may be disabled. */}
const listeners=new Set<()=>void>()
const subscribe=(notify:()=>void)=>{listeners.add(notify);return ()=>{listeners.delete(notify)}}
const get=()=>prefs
function patch(p:Partial<Preferences>){
 prefs={...prefs,...p}
 try{localStorage.setItem(key,JSON.stringify(prefs))}catch{/* Keep this session usable. */}
 listeners.forEach(fn=>fn())
}
function Switch({name,on,change}:{name:string;on:boolean;change:()=>void}){
 return <button type="button" className="perfSwitch" role="switch" aria-label={name} aria-checked={on} onClick={change}><i/></button>
}
function Folder({invoke,en}:Platform){
 const [bad,fail]=useState(false)
 return invoke?<button className="perfFolder" onClick={()=>void invoke('open_traces_dir').then(()=>fail(false),()=>fail(true))}><FolderOpen/>{bad?(en?'Open failed':'打开失败'):(en?'Open folder':'打开目录')}</button>:null
}
export function DeveloperSettings({en,invoke}:Platform){
 const {enabled,hud,pill,limit}=useSyncExternalStore(subscribe,get)
 const name=en?'Developer Mode':'开发者模式',label=en?'Performance HUD':'性能监视浮层'
 return <article id="developer-settings">
  <div className="perfTitle"><Activity/><h2>{name}</h2><Switch name={name} on={enabled} change={()=>patch({enabled:!enabled})}/></div>
  {enabled&&<div className="perfOptions">
   <div><b>{label}</b><kbd>Ctrl+Shift+P</kbd><Switch name={label} on={hud} change={()=>patch({hud:!hud})}/></div>
   <div><b>{en?'Layout':'浮层形态'}</b>{[en?'Compact':'紧凑浮层',en?'Pill':'折叠胶囊'].map((v,i)=><button key={i} aria-pressed={pill===!!i} onClick={()=>patch({pill:!!i})}>{v}</button>)}</div>
   <div><b>{en?'Auto-stop':'自动停止录制'}</b>{[15,30,60].map(n=><button key={n} aria-pressed={limit===n} onClick={()=>patch({limit:n})}>{n} s</button>)}</div>
   <div><b>{en?'Trace output':'录制输出'}</b>{invoke?<><code>NorthlineData/traces/</code><Folder invoke={invoke} en={en}/></>:<span>{en?'Automatic download':'停止后自动下载'} <code>.trace.json</code></span>}</div>
   <small>{en?'Traces include map and camera coordinates. Share only with people you trust.':'Trace 包含地图和相机坐标，请仅分享给可信任的人员。'}</small>
  </div>}
 </article>
}
type HostProps=Platform&{map:string;page:string}
export function PerformanceHost(props:HostProps){
 const options=useSyncExternalStore(subscribe,get)
 return options.enabled?<Enabled {...props} {...options}/>:null
}

async function save(trace:Capture,invoke?:Invoke){
 const name=fileName(trace),data=encode(trace)
 if(invoke)return invoke<string>('save_perf_trace',{name,data})
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob([data],{type:'application/json'}))
 a.download=name
 try{a.click()}finally{setTimeout(()=>URL.revokeObjectURL(a.href),30000)}
 return name
}
function Enabled({map,page,en,invoke,hud,pill,limit}:HostProps&Preferences){
 const [monitor]=useState(()=>new Monitor())
 const [recording,record]=useState(false),[open,show]=useState(false)
 const [trace,setTrace]=useState<Capture>()
 const [path,setPath]=useState(''),[saving,setSaving]=useState(false),[failed,fail]=useState(false)
 async function output(data:Capture){
  setSaving(true);fail(false)
  try{setPath(await save(data,invoke))}
  catch{fail(true)}
  finally{setSaving(false)}
 }
 useLayoutEffect(()=>{
  monitor.onStop=data=>{
   record(false);setTrace(data);setPath('')
   void output(data)
  }
  const release=attach(monitor)
  const toggle=(e:KeyboardEvent)=>{
   if(e.ctrlKey&&e.shiftKey&&!e.altKey&&e.code==='KeyP'){
    e.preventDefault();e.stopImmediatePropagation()
    if(!e.repeat)patch({hud:!prefs.hud})
   }
  }
  window.addEventListener('keydown',toggle,true)
  return ()=>{
   if(monitor.running)monitor.stop('disabled')
   release()
   window.removeEventListener('keydown',toggle,true)
  }
 },[monitor,invoke])
 useLayoutEffect(()=>monitor.context(map,page),[map,page,monitor])
 function toggle(){
  if(recording)monitor.stop()
  else{monitor.begin(limit);record(true);show(false)}
 }
 return <>
  {hud&&page!=='settings'&&<Hud {...{monitor,pill,en,recording,toggle,saving,failed}} hasTrace={!!trace} analyze={()=>show(true)}/>}
  {open&&trace&&<Analysis {...{trace,en,path,saving,failed}} close={()=>show(false)} desktop={!!invoke}
   folder={<Folder invoke={invoke} en={en}/>} save={()=>void output({...trace,stamp:Date.now()})}/>}
 </>
}

type Controls={monitor:Monitor;en:boolean;pill:boolean;recording:boolean;toggle:()=>void;
 saving:boolean;failed:boolean;hasTrace:boolean;analyze:()=>void}
function Hud({monitor:m,en,pill,recording,toggle,saving,failed,hasTrace,analyze}:Controls){
 const [s,refresh]=useState(()=>m.sample())
 useEffect(()=>{const id=setInterval(()=>refresh(m.sample()),300);return ()=>clearInterval(id)},[m])
 const box=useRef<HTMLDivElement>(null)
 const drag=useRef<{x:number; y:number}|null>(null)
 const [dock,move]=useState<{x:number;y:number}>()
 const [bounds,resize]=useState([innerWidth,innerHeight])
 useEffect(()=>{
  const update=()=>resize([innerWidth,innerHeight])
  window.addEventListener('resize',update)
  return ()=>window.removeEventListener('resize',update)
 },[])
 function clamp(x:number,y:number,snap=false){
  const w=box.current?.offsetWidth??300,h=box.current?.offsetHeight??258
  const right=bounds[0]-w-14,bottom=bounds[1]-h-56
  const axis=(v:number,min:number,max:number)=>snap?(v<(min+max)/2?min:max):Math.max(min,Math.min(max,v))
  return {x:axis(x,14,right),y:axis(y,116,bottom)}
 }
 useLayoutEffect(()=>{if(dock)move(clamp(dock.x,dock.y))},[bounds,pill])
 const f=m.latest,c=f.camera
 const rec=recording?(en?'Stop':'停止'):(en?'Record trace':'录制 Trace')
 const fold=pill?(en?'Expand':'展开'):(en?'Collapse':'折叠')
 const label=en?'Trace analysis':'Trace 分析'
 const fmt=(v:number)=>v.toLocaleString('en-US')
 const heading=en?'Performance':'性能监视'
 const action=<button className="perfRec" data-recording={recording} disabled={saving} aria-label={rec} title={rec} onClick={toggle}>
  {recording?<Square fill="currentColor"/>:<Radio/>}{!pill&&rec}{recording&&<span>{s.seconds.toFixed(1)}s</span>}</button>
 const review=<button aria-label={label} title={label} disabled={!hasTrace||recording} onClick={analyze}><ChartNoAxesColumn/>{!pill&&(en?'Analyze':'分析')}{failed?' !':''}</button>
 const count=<strong className="perfNumber">{s.fps.toFixed(0)} <small>FPS</small></strong>
 return <div ref={box} className={'perfHud'+(pill?' pill':'')} style={dock?{left:dock.x,top:dock.y,right:'auto'}:undefined}
  role="region" aria-label={heading}
  onMouseDown={e=>{if((e.target as Element).closest('button'))e.preventDefault()}}
  onWheel={e=>{
   const target=document.querySelector('.atlas:not([hidden]) canvas[aria-label]')
   if(target)target.dispatchEvent(new WheelEvent('wheel',{bubbles:true,deltaY:e.deltaY,deltaX:e.deltaX,shiftKey:e.shiftKey,altKey:e.altKey}))
  }}>
  <div className="perfHead">
   <div className="perfGrip" title={en?'Drag to move':'拖动位置'}
    onPointerDown={e=>{
     if(e.button!==0)return
     const r=box.current!.getBoundingClientRect()
     drag.current={x:e.clientX-r.left,y:e.clientY-r.top}
     e.currentTarget.setPointerCapture(e.pointerId)
    }}
    onPointerMove={e=>{const d=drag.current;if(d)move(clamp(e.clientX-d.x,e.clientY-d.y))}}
    onPointerUp={e=>{
     const d=drag.current;drag.current=null
     if(!d)return
     const p=clamp(e.clientX-d.x,e.clientY-d.y)
     const corner=clamp(p.x,p.y,true)
     move(Math.hypot(corner.x-p.x,corner.y-p.y)<76?corner:p)
    }} onLostPointerCapture={()=>{drag.current=null}}>
    <GripVertical/>{!pill&&heading}
   </div>
   {pill?count:<span>{s.idle?(en?'IDLE':'静止'):(en?'DRAW':'绘制')}</span>}
   {pill&&action}{pill&&review}
   <button title={fold} aria-label={fold} onClick={()=>patch({pill:!pill})}>{pill?<ChevronDown/>:<ChevronUp/>}</button>
   {!pill&&<button title="Ctrl+Shift+P" aria-label={en?'Hide HUD':'隐藏浮层'} onClick={()=>patch({hud:false})}><X/></button>}
  </div>
  {!pill&&<>
   <div className="perfRead" title={en?'Display refresh interval. WebGL metrics refer to the last draw.':'浏览器刷新间隔，WebGL 指标取最近一次实际绘制。'}>
    {count}<strong className="perfNumber">{s.ms.toFixed(1)} <small>ms</small></strong>
    <span>{en?'5s slow / tasks':'5秒慢帧 / 长任务'}<b>{s.slow} / {m.drain?s.long:'—'}</b></span>
   </div>
   <Wave samples={s.wave}/>
   <div className="perfGrid">
    <span>{en?'Draw calls':'绘制调用'}<b>{fmt(f.drawCalls)}</b></span><span>{en?'Triangles':'三角面'}<b>{fmt(f.triangles)}</b></span>
    <span>{en?'Geometries':'几何体'}<b>{fmt(f.geometries)}</b></span><span>{en?'Textures':'纹理'}<b>{fmt(f.textures)}</b></span>
    <span>{f.width}×{f.height}<b>×{f.pixelRatio.toFixed(2)}</b></span>
    {m.pending.heapMB!=null&&<span>JS Heap<b>{m.pending.heapMB} MB</b></span>}
   </div>
   <div className="perfLocation">
    <span>{m.pending.map} / {f.mode==='A'?(en?'All ':'全图 '):''}{f.floor?(f.building?'#'+f.building+' ':'')+(f.floor<0?'B'+-f.floor:f.floor+'F'):(en?'Exterior':'全景')}</span>
    <b>{c.range.toFixed(1)} m</b>
    <span>X {c.x.toFixed(1)}　Z {c.z.toFixed(1)}</span><b>{c.pitch.toFixed(0)}°</b>
   </div>
   <div className="perfActions">{action}{review}</div>
  </>}
 </div>
}
