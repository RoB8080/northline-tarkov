import {useEffect,useLayoutEffect,useRef,useState,type ReactNode} from 'react'
import {Check,ChevronLeft,ChevronRight,Copy,Download,X} from 'lucide-react'
import {actionsAt,stages,type Capture} from './trace'
const color=(ms:number)=>ms>33.3?'#ed806a':ms>17?'#e4bd7e':'#81c6a5'
const ms=(v:number)=>v.toFixed(2)+' ms'
export function Wave({samples}:{samples:number[]}){
 const peak=55
 return <svg className="perfWave" viewBox="0 0 276 50" aria-hidden="true">
  {samples.map((v,i)=><path key={i} stroke={color(v)} strokeWidth="1.8" d={'M'+(1+(100-samples.length+i)*1.95)+' 50v-'+Math.min(peak,v)*49/peak}/>)}
  {[16.7,33.3].map((v,i)=><g key={i} transform={'translate(0 '+(50-v*49/peak)+')'}>
   <path d="M0 0H196" stroke="#e5ddc945" strokeDasharray="3 4"/>
   <text x="275" textAnchor="end" y={i?-1:8} fill="#cec6b7" fontSize="10">{v}ms / {i?30:60}fps</text>
  </g>)}
 </svg>
}
type Props={trace:Capture;en:boolean;path:string;saving:boolean;failed:boolean;desktop:boolean;folder:ReactNode;save:()=>void;close:()=>void}
const stageZh=['输入与相机','场景更新','WebGL 提交','标注绘制','React 提交']
const pages:Record<string,string>={map:'地图',raids:'战局',tasks:'任务',stash:'仓库',items:'物品',hideout:'藏身处',profile:'角色',settings:'设置'}
const names:Record<string,string>={tab:'切换标签',map:'切换地图',section:'楼层与建筑',pan:'平移',zoom:'缩放',layer:'图层',hover:'悬停',select:'选中',longtask:'长任务'}
export function Analysis({trace:t,en,path,saving,failed,desktop,folder,save,close}:Props){
 const ref=useRef<HTMLDialogElement>(null)
 const [copied,copy]=useState(false)
 const {summary:q,frames}=t
 const [i,select]=useState(q.slow[0]??0)
 const f=frames[i]
 useLayoutEffect(()=>{
  const d=ref.current!
  d.showModal()
  return ()=>d.close()
 },[])
 const limit=Math.max(50,Math.min(q.max,Math.max(70,q.p99*1.5)))
 const events=f?actionsAt(f,t.events):[]
 const cols=[
  [en?'Duration':'时长',(t.durationMs/1000).toFixed(2)+' s'],[en?'Frames':'帧数',frames.length],
  [en?'Average':'平均',ms(q.avgMs)],['P50',ms(q.p50)],['P95',ms(q.p95)],['P99',ms(q.p99)],['Max',ms(q.max)]
 ]
 return <dialog ref={ref} className="perfDialog" aria-label={en?'Trace analysis':'Trace 分析'} onCancel={close}>
  <div className="perfBar"><h2>{en?'Trace analysis':'Trace 分析'}</h2><code>{t.map}</code>
   <span>{t.reason==='manual'?'':en?'Auto-stopped':'已自动停止'}</span>
   <button aria-label={en?'Close':'关闭'} onClick={close}><X/></button>
  </div>
  <div className="perfStats">{cols.map(([key,v])=><div key={key}>{key}<b>{v}</b></div>)}</div>
  <div className="perfBar"><strong>{en?'Frame time':'帧时间轴'}</strong>
   <span>{en?'Frames over budget':'超时帧'}</span>
   <b>&gt;16.7 ms　{q.over16}</b><b>&gt;33.3 ms　{q.over33}</b><b>&gt;50 ms　{q.over50}</b>
  </div>
  {f?<><Timeline trace={t} index={i} select={select} limit={limit} en={en}/>
   <div className="perfReview">
    <div className="perfDetail">
     <div className="perfBar"><strong>#{i+1}　{ms(f.frameMs)}</strong><code>+{(f.ts/1000).toFixed(3)} s</code>
      <button aria-label={en?'Previous frame':'上一帧'} disabled={i===0} onClick={()=>select(i-1)}><ChevronLeft/></button>
      <button aria-label={en?'Next frame':'下一帧'} disabled={i===frames.length-1} onClick={()=>select(i+1)}><ChevronRight/></button>
     </div>
     <div className="perfSnapshot">{en?f.page:pages[f.page]??f.page} / {f.map}　{f.mode} {f.building?'#'+f.building:''} {f.floor<0?'B'+-f.floor:f.floor?f.floor+'F':''}
     　X {f.camera.x.toFixed(1)}　Z {f.camera.z.toFixed(1)}　{f.camera.range.toFixed(1)} m　{f.camera.pitch.toFixed(0)}°
     <br/>{f.drawCalls} {en?'calls':'次绘制'}　{f.triangles.toLocaleString('en-US')} {en?'triangles':'三角面'}　{f.heapMB!=null&&f.heapMB+' MB'}</div>
     {f.phase.map((d,j)=><div className="perfPhase" key={j}>
      <span>{en?stages[j]:stageZh[j]}</span><i><span style={{width:Math.min(100,d/Math.max(.1,f.frameMs)*100)+'%'}}/></i>
      <b>{ms(d)}</b></div>)}
     <small>{en?'CPU time. React can overlap. Idle frames need no redraw.':'CPU 侧计时。React 区间可重叠，静止帧无需重绘。'}</small>
     <div className="perfEvents">{events.length?events.map((e,j)=><span key={j}>{en?e.name:names[e.name]??e.name} {e.duration?ms(e.duration):!en&&e.name==='tab'?pages[e.detail]??e.detail:e.detail}</span>):en?'No interaction in this frame':'本帧无交互事件'}</div>
    </div>
    <div className="perfSlow"><strong>{en?'Slowest frames':'最慢帧'} / TOP 10</strong>
     {q.slow.map(k=><button key={k} aria-pressed={k===i} onClick={()=>select(k)}><span>#{k+1}</span>
      <span>{(frames[k].ts/1000).toFixed(3)} s</span><b style={{color:color(frames[k].frameMs)}}>{ms(frames[k].frameMs)}</b></button>)}
    </div>
   </div></>:<p>{en?'No complete frames. Record for longer.':'未采集到完整帧，请延长录制时间。'}</p>}
  <div className="perfBar perfExport">
   <output title={path}>{failed?(en?'Save failed. Retry export.':'保存失败，请重新导出。'):saving?(en?'Saving…':'保存中…'):path}</output>
   {desktop&&path&&<button onClick={()=>void navigator.clipboard.writeText(path).then(()=>copy(true),()=>copy(false))}>{copied?<Check/>:<Copy/>}{en?'Copy path':'复制路径'}</button>}
   {folder}
   <button disabled={saving} onClick={save}><Download/>{en?'Export':'导出'}</button>
  </div>
 </dialog>
}

function Timeline({trace,index,select,limit,en}:{trace:Capture;index:number;select:(i:number)=>void;limit:number;en:boolean}){
 const ref=useRef<HTMLCanvasElement>(null)
 const {frames}=trace
 useEffect(()=>{
  const c=ref.current!,ctx=c.getContext('2d')!
  function paint(){
   const w=c.width=c.clientWidth*devicePixelRatio,h=c.height=c.clientHeight*devicePixelRatio
   if(!w||!h)return
   const step=w/frames.length
   ctx.clearRect(0,0,w,h)
   for(const threshold of [16.7,33.3,50]){
    ctx.fillStyle='#ffffff26';ctx.fillRect(0,h*(1-threshold/limit),w,1)
   }
   // A dense column represents its slowest frame, also used for hit-testing.
   for(let x=0;x<w;x++){
    const k=peak(frames,x,w),v=frames[k].frameMs
    ctx.fillStyle=color(v);ctx.fillRect(x,h,1,-Math.max(1,h*v/limit))
   }
   ctx.fillStyle='#fff6de';ctx.fillRect((index+.5)*step-1,0,2,h)
  }
  paint()
  window.addEventListener('resize',paint)
  return ()=>window.removeEventListener('resize',paint)
 },[frames,limit,index])
 return <canvas ref={ref} className="perfTimeline" aria-label={en?'Select a frame':'选取帧'} role="slider" tabIndex={0}
  aria-valuemin={1} aria-valuemax={frames.length} aria-valuenow={index+1}
  onKeyDown={e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();select(Math.max(0,Math.min(frames.length-1,index+(e.key==='ArrowLeft'?-1:1))))}}}
  onClick={e=>{const c=e.currentTarget,r=c.getBoundingClientRect();select(peak(frames,Math.floor((e.clientX-r.left)*c.width/r.width),c.width))}}/>
}
function peak(frames:Capture['frames'],x:number,w:number){
 let k=Math.min(frames.length-1,Math.max(0,Math.floor(x*frames.length/w)))
 for(let j=k+1;j<Math.min(frames.length,Math.floor((x+1)*frames.length/w));j++)
  if(frames[j].frameMs>frames[k].frameMs)k=j
 return k
}
