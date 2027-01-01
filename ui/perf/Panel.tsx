import {storage as preferencesStore} from '../platform/storage.ts'
import {SettingActionRow,SettingToggle,SettingSegmented} from '../settings/primitives'
import {obstacles} from '../overlay-kit/position'
import {fit,safeArea} from '../overlay-kit/layout'
import {useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react'
import {Check,Copy,Download,ChevronDown,ChevronUp,FolderOpen,GripVertical,Radio,Square,X} from 'lucide-react'
import {attach,Monitor,defaults,preferences,type Preferences} from './monitor'
import {encode,fileName,traceIssue,traceHint} from './trace'
import {Wave} from './Wave'
import './perf.css'

export type Invoke=<T>(cmd:string,args?:object)=>Promise<T>
type Platform={en:boolean;invoke?:Invoke}
const key='northline.performance.v1'
let prefs=defaults
try{prefs=preferences(preferencesStore.getItem(key))}catch{/* Storage may be disabled. */}
const listeners=new Set<()=>void>()
const subscribe=(notify:()=>void)=>{listeners.add(notify);return ()=>{listeners.delete(notify)}}
const get=()=>prefs
function patch(p:Partial<Preferences>){
 prefs={...prefs,...p}
 try{preferencesStore.setItem(key,JSON.stringify(prefs))}catch{/* Keep this session usable. */}
 listeners.forEach(fn=>fn())
}
function Folder({invoke,en,compact}:Platform&{compact?:boolean}){
 const [issue,fail]=useState<ReturnType<typeof traceIssue>>()
 const label=en?'Open folder':'打开目录'
 return invoke?<><button className="perfFolder" title={label} aria-label={label}
  onClick={()=>void invoke('open_traces_dir').then(()=>fail(undefined),err=>fail(traceIssue(err)))}>
  <FolderOpen/>{!compact&&label}
 </button>{issue&&<span className="perfError" role="alert">{traceHint(issue,en)}</span>}</>:null
}
export function DeveloperSettings({en,invoke}:Platform){
 const {enabled,hud,pill,limit}=useSyncExternalStore(subscribe,get)
 const name=en?'Developer Mode':'开发者模式',label=en?'Performance HUD':'性能监视浮层'
 return <article id="developer-settings">
  <SettingToggle label={name} on={enabled} change={()=>patch({enabled:!enabled})}
   description={en?'Enable the performance HUD and trace recording.':'启用性能监视浮层与 Trace 录制功能。'}/>
  {enabled&&<>
   <SettingToggle label={label} badge={<kbd>Ctrl + Shift + P</kbd>} on={hud} change={()=>patch({hud:!hud})}/>
   <SettingSegmented label={en?'HUD layout':'浮层形态'} selected={Number(pill)} options={[[0,en?'Compact':'紧凑浮层'],[1,en?'Pill':'折叠胶囊']]} change={v=>patch({pill:!!v})}/>
   <SettingSegmented label={en?'Auto-stop recording':'自动停止录制'} selected={limit} options={[[15,'15 s'],[30,'30 s'],[60,'60 s']] as const} change={limit=>patch({limit})}/>
   <SettingActionRow label={en?'Trace output':'录制输出'} value={invoke?<code>NorthlineData/traces/</code>:null}>
    {invoke?<Folder invoke={invoke} en={en}/>:<span>{en?'Automatic download':'停止后自动下载'} <code>.trace.json</code></span>}
   </SettingActionRow>
   <small>{en?'Traces include map and camera coordinates. Share only with people you trust.':'Trace 包含地图和相机坐标，请仅分享给可信任的人员。'}</small>
  </>}
 </article>
}
type HostProps=Platform&{map:string;page:string}
export function PerformanceHost(props:HostProps){
 const options=useSyncExternalStore(subscribe,get)
 return options.enabled?<Enabled {...props} {...options}/>:null
}

type Summary={name:string;seconds:string;frames:number;p95:string}
type Result=Summary&(
 |{state:'saving'}
 |{state:'failed';data:string;issue:ReturnType<typeof traceIssue>}
 |{state:'saved';path:string}
 |{state:'download';blob:Blob})
function download(name:string,blob:Blob){
 const a=document.createElement('a')
 a.href=URL.createObjectURL(blob)
 a.download=name
 try{a.click()}finally{setTimeout(()=>URL.revokeObjectURL(a.href),30000)}
}
function Recent({last,en,invoke,retry}:Platform&{last:Result;retry:()=>void}){
 const [copy,status]=useState<'idle'|'ok'|'manual'>('idle')
 const label=copy==='ok'?(en?'Copied':'已复制'):(en?'Copy path':'复制路径')
 const again=en?'Download again':'重新下载'
 const text=last.state==='failed'?(en?'Export failed':'导出失败'):last.state==='saving'?(en?'Saving':'保存中'):
  last.state==='saved'?(en?'Saved':'已保存'):(en?'Exported':'已导出')
 async function copyPath(path:string){
  try{await navigator.clipboard.writeText(path);status('ok')}
  catch{status('manual')}
 }
 return <div className="perfRecent" data-error={last.state==='failed'}>
  {copy==='manual'&&last.state==='saved'?
   <input readOnly aria-label={label} value={last.path} autoFocus onFocus={e=>e.target.select()}/>:
   <b role="status" title={last.state==='saved'?last.path:last.name}>{text} {last.seconds}s　{last.frames}{en?' frames':' 帧'}　P95 {last.p95}ms</b>}
  {last.state==='download'&&<button title={again} aria-label={again} onClick={()=>download(last.name,last.blob)}><Download/></button>}
  {last.state==='failed'&&<>
   <button onClick={retry}>{en?'Retry':'重试'}</button>
   <span className="perfError" role="alert">{traceHint(last.issue,en)}</span>
  </>}
  {last.state==='saved'&&<>
   <button title={label} aria-label={label} onClick={()=>void copyPath(last.path)}>{copy==='ok'?<Check/>:<Copy/>}</button>
   <Folder compact {...{invoke,en}}/>
  </>}
 </div>
}
function Enabled({map,page,en,invoke,hud,pill,limit}:HostProps&Preferences){
 const [monitor]=useState(()=>new Monitor())
 const [recording,record]=useState(false)
 const [last,setLast]=useState<Result>()
 async function output({name,seconds,frames,p95}:Summary,data:string){
  const info={name,seconds,frames,p95}
  try{
   if(invoke){
    setLast({...info,state:'saving'})
    const path=await invoke<string>('save_perf_trace',{name,data})
    setLast({...info,state:'saved',path})
   }else{
    const blob=new Blob([data],{type:'application/json'})
    download(name,blob)
    setLast({...info,state:'download',blob})
   }
  }catch(error){setLast({...info,state:'failed',data,issue:traceIssue(error)})}
 }
 useLayoutEffect(()=>{
  monitor.onStop=trace=>{
   record(false)
   const {frames,p95}=trace.summary
   void output({name:fileName(trace),seconds:(trace.durationMs/1000).toFixed(1),frames,p95:p95.toFixed(1)},encode(trace))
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
  else{monitor.begin(limit);record(true)}
 }
 if(!hud||page==='settings')return null
 const retry=()=>{if(last?.state==='failed')void output(last,last.data)}
 return <Hud {...{monitor,pill,en,recording,toggle,last,invoke,retry,page}}/>
}

type Controls=Platform&{monitor:Monitor;page:string;pill:boolean;recording:boolean;toggle:()=>void;last?:Result;retry:()=>void}
function Hud({monitor:m,en,pill,recording,toggle,last,invoke,retry,page}:Controls){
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
 // The HUD lives across route changes. Project its preferred position into
 // the current viewport without persisting temporary drawer avoidance.
 useLayoutEffect(()=>{
  const el=box.current!
  function place(){
   const w=el.offsetWidth,h=el.offsetHeight
   if(!w)return
   const root=document.querySelector<HTMLElement>('.atlas:not([hidden]) [data-overlay-root]')
   const origin=root?.getBoundingClientRect()
   const top=origin?.top??56,left=origin?.left??0
   const safe=safeArea(root?.clientWidth??innerWidth,root?.clientHeight??innerHeight-top)
   const preferred=dock??{x:innerWidth-w-16,y:116}
   const avoid=root&&!drag.current?obstacles(root):[]
   const next=fit({x:preferred.x-left,y:preferred.y-top,w,h},safe,avoid)
   el.style.left=next.x+left+'px'
   el.style.top=next.y+top+'px'
  }
  place()
  const observer=new ResizeObserver(place)
  observer.observe(el)
  document.addEventListener('overlaylayout',place,true)
  return ()=>{observer.disconnect();document.removeEventListener('overlaylayout',place,true)}
 },[dock,bounds,page])

 const f=m.latest,c=f.camera
 const rec=recording?(en?'Stop':'停止'):(en?'Record trace':'录制 Trace')
 const fold=pill?(en?'Expand':'展开'):(en?'Collapse':'折叠')
 const fmt=(v:number)=>v.toLocaleString('en-US')
 const heading=en?'Performance':'性能监视'
 const action=<button className="perfRec" data-recording={recording} disabled={last?.state==='saving'} aria-label={rec} title={rec} onClick={toggle}>
  {recording?<Square fill="currentColor"/>:<Radio/>}{!pill&&rec}{recording&&<span>{s.seconds.toFixed(1)}s</span>}</button>
 const count=<strong className="perfNumber">{s.fps.toFixed(0)} <small>FPS</small></strong>
 return <div ref={box} className={'perfHud'+(pill?' pill':'')}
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
   {pill&&action}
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
    <span>{m.pending.map} / {f.floor?(f.building?'#'+f.building+' ':'')+(f.floor<0?'B'+-f.floor:f.floor+'F'):(en?'Exterior':'外立面')}</span>
    <b>{c.range.toFixed(1)} m</b>
    <span>X {c.x.toFixed(1)}　Z {c.z.toFixed(1)}</span><b>{c.pitch.toFixed(0)}°</b>
   </div>
   <div className="perfActions">{action}</div>
  </>}
  {last&&(!pill||last.state==='failed')&&<Recent key={last.name} {...{last,en,invoke,retry}}/>}
 </div>
}
