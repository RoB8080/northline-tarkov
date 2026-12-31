import {Select} from './components/ui/select'
import './quest-relations.css'
import {locale,uiText} from './i18n'
import {GateBadges} from './GateSettings'
import type {Projection,Levels} from './advance'
import {contains,visibleCard,visibleLink,windowFor,type Rect} from './graphWindow'
import {flushSync} from 'react-dom'
import {useLayoutEffect,useRef,useState} from 'react'
import {Expand,LocateFixed,ZoomIn,ZoomOut,ChevronRight,Check,Play} from 'lucide-react'
import {Button} from './components/ui/button'
import {TraderAvatar} from './TraderAvatar'
import {completed,type Progress} from './relations'
import {stageNames,W,H,DX,DY,stage,tier,zoomAt,type layout,type Viewport} from './questGraph'
import type {ManualStatus,Task,Status} from './types'
type Props={
 progress:Progress;broad:boolean;onBroad:()=>void
 projection?:Projection;levels:Levels;history:boolean;isolates:boolean;onFocus:()=>void;onHistory:()=>void;onIsolates:()=>void
 expanded:boolean;fold:()=>void
 graph:ReturnType<typeof layout>;match:Set<string>;current:Task;focus:number
 get:(id:string)=>Status;select:(id:string)=>void;detail:()=>void;set:(s:ManualStatus)=>void;locked:boolean
}
export function QuestTree({projection,progress,broad,onBroad,levels,history,isolates,onFocus,onHistory,onIsolates,expanded,fold,graph,match,current,focus,get,select,detail,set,locked}:Props){
 if(window.northlineProbe)window.northlineProbe.tree++
 const en=locale()==='en'
 const [hover,setHover]=useState<string>()
 const conflicts=hover?progress.conflicts.get(hover)??[]:[]
 const front=!!projection&&!projection.summary,summary=projection?.summary
 const fitted=useRef(false)
 const panel=useRef<HTMLDivElement>(null)
 const drag=useRef<{x:number;y:number;view:Viewport}|null>(null)
 const moved=useRef(false)
 const currentView=useRef<Viewport>({x:0,y:0,scale:1})
 const plane=useRef<HTMLDivElement>(null),percent=useRef<HTMLOutputElement>(null)
 const size=useRef({w:0,h:0}),frame=useRef(0)
 // Traversal always uses the full graph. Update mounted rows only when
 // approaching the edge of the overscan band or zooming in significantly.
 const [visible,setVisible]=useState<Rect>()
 const bounds=useRef<Rect|undefined>(undefined)
 function refresh(v:Viewport,sync=false){
  const {w,h}=size.current
  if(!w||!h)return
  const current=bounds.current
  if(current&&contains(current,windowFor(v,w,h,16))&&
     current.right-current.left<(w+480)*2/v.scale)return
  const rect=windowFor(v,w,h)
  bounds.current=rect
  if(sync)flushSync(()=>setVisible(rect))
  else setVisible(rect)
 }
 function move(next:Viewport){
  currentView.current=next
  if(frame.current)return
  frame.current=requestAnimationFrame(()=>{
   frame.current=0
   if(!plane.current||!percent.current)return
   refresh(currentView.current,true)
   const {x,y,scale}=currentView.current
   plane.current.style.transform='translate3d('+x+'px,'+y+'px,0) scale('+scale+')'
   const pct=Math.round(scale*100)+'%'
   if(percent.current.value!==pct)percent.current.value=pct
  })
 }
 const {cells,edges,width,height,lanes,sections,mode}=graph,center=cells.get(current.id)!
 const chain=graph.chain(current.id)
 const lane=lanes.find(l=>l.name===center.lane)
 const split=mode!=='all'
 const matrix=graph.matrix
 const atLane=lanes.indexOf(lane!)
 function visit(row:number,col:number){
  const block=matrix[row][col]
  if(!block.length)return
  select(block[0].task.id)
  jump(sections[col].x,lanes[row].y)
 }
 function jump(x:number,y:number){
  move({scale:.82,x:26-x*.82,y:16-y*.82})
 }
 const cross=edges.filter(e=>e.a.lane!==e.b.lane||mode==='matrix'&&tier(e.a.task)!==tier(e.b.task)).length
 function locate(all=false){
  const {clientWidth:w,clientHeight:h}=panel.current!
  if(!w||!h)return
  fitted.current=all
  if(!split){
   const fullW=width-DX+W,fullH=height-DY+H
   if(all||summary){
    const scale=Math.min(1.12,(w-38)/fullW,(h-38)/fullH)
    move({scale,x:(w-fullW*scale)/2,y:(h-fullH*scale)/2});return
   }
   if(front){
    const group=Array.from(cells.values()).filter(c=>c.component===center.component)
    const fit=Math.min(1.05,(w-44)/fullW,(h-44)/fullH)
    if(fit>=.76){
     move({scale:fit,x:(w-fullW*fit)/2,y:(h-fullH*fit)/2});return
    }
    const scale=Math.min(1.05,(w-38)/(DX*3+W))
    // Keep the selected neighbourhood readable without panning past the graph.
    function offset(key:'x'|'y',extent:number,card:number,screen:number){
     if(extent*scale<=screen-38)return (screen-extent*scale)/2
     const values=group.map(c=>c[key])
     const mid=(Math.min(...values)+Math.max(...values)+card)/2
     const anchor=center[key]+card/2
     const step=key==='x'?DX:DY
     const span=Math.max(0,Math.floor(((screen-38)/scale-card)/step))*step
     const first=Math.round((mid-anchor-span/2)/step)*step
     const at=anchor+Math.max(-span,Math.min(0,first))+span/2
     return Math.max(screen-19-extent*scale,Math.min(19,screen/2-at*scale))
    }
    move({scale,x:offset('x',fullW,W,w),y:offset('y',fullH,H,h)});return
   }
  }
  const s=all?Math.min((w-38)/width,(h-38)/height):split?Math.min(.82,(w-26)/(DX*5)):Math.min(.96,w/1060)
  const row=Array.from(cells.values()).filter(c=>c.component===center.component)
  const mid=(Math.min(...row.map(c=>c.y))+Math.max(...row.map(c=>c.y))+H)/2
  const anchor=Math.max(center.y+H/2-h*.23,Math.min(mid,center.y+H/2+h*.23))
  if(!all&&lane){
   const start=mode==='matrix'&&tier(current)>1?sections[1].x:0
   const x=Math.max(start,center.x-DX*(mode==='matrix'?2:3))
   const y=center.y+H+32<=lane.y+h/s?lane.y:Math.max(lane.y,center.y+H/2-h*.52/s)
   move({scale:s,x:22-x*s,y:14-y*s});return
  }
  move({scale:s,x:all?(w-width*s)/2:w*.34-(center.x+W/2)*s,y:all?(h-height*s)/2:h/2-anchor*s})
 }
 useLayoutEffect(()=>{
  const p=panel.current!
  const observer=new ResizeObserver(()=>{
   size.current={w:p.clientWidth,h:p.clientHeight}
   if(fitted.current)locate(true)
   refresh(currentView.current,true)
  })
  observer.observe(p)
  return ()=>{observer.disconnect();cancelAnimationFrame(frame.current);frame.current=0}
 },[graph])
 const lastFold=useRef({history,isolates,focus})
 useLayoutEffect(()=>{
  size.current={w:panel.current!.clientWidth,h:panel.current!.clientHeight}
  const prev=lastFold.current
  lastFold.current={history,isolates,focus}
  locate(front&&prev.focus===focus&&(prev.history!==history||prev.isolates!==isolates||fitted.current))
  refresh(currentView.current)
 },[focus,graph])
 function zoom(f:number){fitted.current=false;const v=currentView.current;move(zoomAt(v,v.scale*f,size.current.w/2,size.current.h/2))}
 const active=(id:string)=>match.has(id)
 return <div className="treeView">
 <div className="treeTools">
  <Button title={uiText("缩小")} id="zoom-out" onClick={()=>zoom(.82)}><ZoomOut/></Button><output ref={percent}/>
  <Button title={uiText("放大")} id="zoom-in" onClick={()=>zoom(1.22)}><ZoomIn/></Button>
  <Button onClick={()=>locate(true)} id="fit"><Expand/>{uiText("全部任务")}</Button>
  <Button id="locate" onClick={()=>locate()}><LocateFixed/>{uiText("定位选中")}</Button>
  {front&&!projection?.filtered?<><Button id="tree-broad" aria-pressed={broad} onClick={onBroad}>{uiText(broad?'聚焦前沿':'全部前沿')} {!broad&&!!projection?.hidden?'+'+projection.hidden:''}</Button>
   <Button id="tree-history" aria-pressed={history} onClick={onHistory}>{uiText(history?'折叠历史':'展开已完成历史')}</Button>
   {!!projection!.optional&&<Button id="tree-isolates" aria-pressed={isolates} onClick={onIsolates}>{uiText(isolates?'收起 独立任务':'展开 独立任务')} {projection!.optional}</Button>}</>:summary?
  <Button className="leaveFocus" onClick={onFocus}>{uiText("退出聚焦")}</Button>:split?<><Select label={uiText("跳转分区")} value={lane?.name??lanes[0]?.name??''}
    onChange={name=>{
     const l=lanes.find(v=>v.name===name)
     if(l?.first){select(l.first);jump(0,l.y)}
    }}
    options={lanes.map(l=>({value:l.name,label:uiText(l.name)+'　'+l.count,disabled:!l.count}))}/>
  {mode==='clusters'?<Button aria-pressed={expanded} onClick={fold}>{uiText(expanded?'收起 独立任务':'展开 独立任务')} {graph.singles.length}</Button>:<small>{cross} {uiText("条跨区依赖")}</small>}</>:null}
 </div>
 {summary&&<div className="focusBar"><strong>{uiText("目标")}　{uiText(summary.name)}</strong><span>{uiText("未完成前置")} <b>{summary.remaining}</b></span><span>{uiText("最高等级")} <b>Lv.{summary.level}</b></span><span>{uiText("最高好感")} <b>LL{summary.ll}</b></span></div>}
 {front&&<div className="advanceHead">{projection!.legend.map(c=><span key={c.label} className={c.state}>{uiText(c.label)} <b>{c.count}</b></span>)}</div>}
 {split&&<div className="laneNav">
 {mode==='ll'?lanes.map(l=><Button key={l.name} disabled={!l.count} aria-pressed={l===lane} onClick={()=>{select(l.first);jump(0,l.y)}}>{uiText(l.name)}　{l.count}</Button>):
 mode==='matrix'?sections.map((b,i)=><Button key={b.name} disabled={!matrix[atLane][i].length} aria-pressed={matrix[atLane][i].includes(center)} onClick={()=>visit(atLane,i)}>{uiText(b.name)}　{matrix[atLane][i].length}</Button>):
 mode==='trader'?<span>{uiText("纵向按商人分区　横向按前置深度展开")}</span>:<span>{lanes.length-Number(expanded)} {uiText("个依赖簇")}　{cells.size} {uiText("个展开任务")}</span>}
 </div>}
 <div ref={panel} className="graphArea" aria-label={uiText("全景任务关系画布")}
  onWheel={e=>{fitted.current=false;const r=e.currentTarget.getBoundingClientRect();const view=currentView.current;move(zoomAt(view,view.scale*Math.exp(-e.deltaY*.0015),e.clientX-r.left,e.clientY-r.top))}}
  onPointerDown={e=>{moved.current=false;drag.current={x:e.clientX,y:e.clientY,view:currentView.current}}}
  onPointerMove={e=>{
   const d=drag.current;if(!d||!e.buttons)return
   const dx=e.clientX-d.x,dy=e.clientY-d.y
   if(Math.abs(dx)+Math.abs(dy)<4)return
   fitted.current=false; moved.current=true
   if(e.isTrusted&&!e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.setPointerCapture(e.pointerId)
   move({...d.view,x:d.view.x+dx,y:d.view.y+dy})
  }} onPointerUp={()=>drag.current=null} onPointerCancel={()=>drag.current=null}>
  <div className="graphPlane" ref={plane} style={{willChange:'transform'}}>
  {lanes.map((l,i)=><div key={l.name} className={'questBand '+(i%2?'odd':'')} style={{top:l.y,height:l.h,width}}>
   {(sections.length?sections:[{name:'',x:0,w:width}]).map(b=><div className="bandBlock" key={b.x} style={{left:b.x,width:b.w}}>
    {Array.from({length:Math.ceil(b.w/1080)},(_,j)=><b key={j} style={{left:j*1080}}>{(mode==='trader'||mode==='matrix')&&<TraderAvatar name={l.name}/>}{uiText(l.name)}　{uiText(b.name||l.count+' 项')}</b>)}
   </div>)}
  </div>)}
  {graph.frames.map(({members,x,y})=>{
   const chosen=members.find(c=>completed(get(c.task.id)))
   const label=en?(chosen?'':'Choose ')+'1 of '+members.length:({2:'二选一',3:'三选一'}[members.length]??members.length+'选一')
   return <div className="choiceFrame" key={members[0].task.id} style={{left:x-8,top:y-32,width:W+16,height:DY*(members.length-1)+H+40}}>
    <span title={chosen?.task.name}>{label}{chosen?' / '+(en?'✓ ':'已选 ')+chosen.task.name:''}</span>
   </div>
  })}
  <svg className="connections"   style={{width,height}} viewBox={'0 0 '+width+' '+height}>
   {visible&&edges.map(({a,b,status})=>{
    if(!visibleLink(visible,a,b))return null
    const frame=graph.frames.find(f=>f.members.includes(b))
    const left=a.x+W,right=b.x-(frame?8:0),top=a.y+H/2,end=frame?frame.y+((frame.members.length-1)*DY+H)/2:b.y+H/2
    const highlight=!!summary||chain.has(a.task.id)&&chain.has(b.task.id)
    const across=a.lane!==b.lane||mode==='matrix'&&tier(a.task)!==tier(b.task)
    const route=across||right<left||(!split&&b.x-a.x>DX)
     ?'M'+left+','+top+' h24 V'+(b.y-12)+' H'+(right-20)+' V'+end+' H'+right
     :'M'+left+','+top+' C'+(left+40)+','+top+' '+(right-40)+','+end+' '+right+','+end
    const fail=status.includes('failed'),parallel=status.includes('active')
    const label=fail?(status.includes('complete')?(en?'Done / fail':'完成或失败'):(en?'On fail':'失败触发')):
     parallel?(status.includes('complete')?(en?'Live / done':'接取或完成'):(en?'Active':'进行中')):''
    const color=fail?'var(--destructive)':parallel?'var(--info)':highlight?'var(--primary)':'var(--muted-foreground)'
    return <g key={a.task.id+b.task.id} opacity={highlight||label?1:across?.25:.55} fill={color}>
     <path fill="none" stroke={color} strokeWidth={highlight?2:1.7}
      strokeDasharray={fail?'6 4':parallel?'2 4':undefined} d={route}/>
     <path d={`M${right-7},${end-4}l7,4 -7,4z`}/>
     {label&&<g className="edgeLabel" transform={`translate(${right-(DX-W)/2},${end-12})`}>
      <rect x="-32" y="-10" width="64" height="19" rx="3" stroke={color}/>
      <text textAnchor="middle" y="3">{label}</text>
     </g>}
    </g>
   })}
  </svg>
  {visible&&Array.from(cells.values(),c=>{
    if(!visibleCard(visible,c)&&c!==center)return null
    const t=c.task,state=stage(t,get)
    const risk=completed(get(t.id))||state==='branchSettled'||state==='impossible'?undefined:progress.conflicts.get(t.id),winner=progress.winner.get(t.id)
    const note=state==='branchSettled'&&winner?uiText('分支已结算')+' / '+winner.trader:state==='failed'&&t.restartable?uiText('失败，可重接'):uiText(stageNames[state])
    const tip=[t.name,note,winner?.name,risk?.length?uiText('完成将导致以下任务失败')+' '+risk.map(u=>u.name).join(', '):''].filter(Boolean).join('\n')
    return <button key={t.id} onMouseEnter={()=>setHover(t.id)} onMouseLeave={()=>setHover(undefined)} className={'qnode '+state+(conflicts.includes(t)?' threatened':'')+(projection?' gated':'')+(c===center?' chosen':'')+(chain.has(t.id)?' linked':active(t.id)||projection?'':' dim')}
     aria-pressed={c===center} data-id={t.id} style={{width:W,height:H,left:c.x,top:c.y}}
     onClick={e=>{if(!moved.current||!e.detail)select(t.id)}} onDoubleClick={detail} title={tip}>
     <small><TraderAvatar name={t.trader}/><span className="traderName">{t.trader}</span>{projection?<GateBadges task={t} levels={levels}/>:<b>{uiText(mode==='ll'||mode==='matrix'?'LL'+tier(t):'LV '+(t.level||1))}</b>}</small><strong>{uiText(t.name)}</strong>
     <span className="stageNote">{state==='done'&&<Check size={13} aria-hidden="true"/>}{note}{!!risk?.length&&<b>{uiText('冲突')} {risk.length}</b>}</span>
    </button>
  })}
  </div>
  {mode==='matrix'&&<details open className="crossIndex" onPointerDown={e=>e.stopPropagation()} onWheel={e=>e.stopPropagation()}>
   <summary>{uiText("商人门槛矩阵　/　全部任务")}</summary>
   <table><thead><tr><th>{uiText("商人")}</th>{sections.map(b=><th key={b.x}>{uiText(b.name)}</th>)}</tr></thead>
    <tbody>{lanes.map((l,row)=><tr key={l.name} className={row===atLane?'marked':''}><th><TraderAvatar name={l.name}/>{uiText(l.name)}</th>
     {matrix[row].map((block,col)=><td key={col}><button disabled={!block.length} aria-label={uiText(l.name+' '+sections[col].name)}
       aria-pressed={block.includes(center)} onClick={()=>visit(row,col)}>{block.length||'–'}</button></td>)}</tr>)}</tbody>
   </table>
  </details>}

 </div>
 <div className="actionbar">
  <div><small><TraderAvatar name={current.trader}/>{current.trader}</small><strong>{uiText(current.name)}</strong></div>
  <Button id="focus-upstream" aria-pressed={!!summary} onClick={onFocus}>{uiText(summary?'退出聚焦':'聚焦前置链')}</Button>
  <Button disabled={locked} onClick={()=>set('active')} aria-pressed={get(current.id)==='active'}><Play/>{uiText("进行中")}</Button>
  <Button disabled={locked} onClick={()=>set('done')} aria-pressed={get(current.id)==='done'}><Check/>{uiText("完成")}</Button>
  <Button id="view-detail" className="primary" onClick={detail}>{uiText("查看详情")} <ChevronRight/></Button>
 </div></div>
}
