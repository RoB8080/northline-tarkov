import {locale,uiText} from './i18n'
import {useEffect,useMemo,useState} from 'react'
import {Button} from './components/ui/button'
import {X,RotateCcw} from 'lucide-react'
import {loadBtr,saveBtr} from './map-preferences'
import {alignRoads,patrolPlan,toggleRoute,candidates,estimate,left,observe,phase,type BtrData,type Layer,type Loop,type Sighting} from './btr'
import {formatTime,type Clock} from './raid-clock'
import './btr.css'

import {loadSplines} from './btr-native'
export function useBtr(raw:BtrData|undefined,live:Clock|null,key:string,scope:string){
 const [pack,loaded]=useState<{raw:BtrData;value:BtrData}>()
 useEffect(()=>{
  let active=true
  if(raw)loadSplines(key,raw).then(value=>{if(active)loaded({raw,value})}).catch(()=>{
   if(!active)return
   const fallback=alignRoads(raw)
   loaded({raw,value:key==='lighthouse'?{...fallback,reserved:true,routes:[]}:fallback})
  })
  return ()=>{active=false}
 },[raw,key])
 const data=raw&&pack?.raw===raw?pack.value:undefined
 const [manual,start]=useState<Clock|null>(null)
 const clock=live??manual
 const [on,setOn]=useState(()=>loadBtr())
 const [stop,select]=useState(0)
 const [routes,show]=useState(data?.routes??[])
 const [last,set]=useState<Sighting>()
 useEffect(()=>{show(data?.routes??[]);select(0);set(undefined);start(null)},[data,live?.id,scope])
 const sight=last&&last.raid===clock?.id?last:undefined
 const plan=useMemo(()=>data&&on?patrolPlan(data,routes,sight):undefined,[data,routes,on,sight])
 const layer=useMemo<Layer|undefined>(()=>data&&plan?
  {data,...plan,routes,clock,sight,selected:stop}:undefined,[data,plan,routes,clock,sight,stop])
 function toggle(value:boolean){
  saveBtr(value)
  setOn(value)
  if(value)reset()
 }
 function reset(){show(data?.routes??[]);select(0);set(undefined)}
 function choose(id:number){
  if(!data)return
  select(id);show(candidates(data,id));set(undefined)
 }
 function mark(departure:boolean,id=stop){
  if(!data)return
  const now=performance.now()
  const timer=live??{id:'manual',raidMapId:key,source:'manual' as Clock['source'],base:now,end:now+3600000,duration:3600}
  const sample=observe(data,timer,now,id,departure)
  if(!sample)return
  if(!live)start(timer)
  if(!on){saveBtr(true);setOn(true)}
  const available=candidates(data,id)
  const preferred=routes.find(r=>available.includes(r))
  select(id)
  show([preferred??available[0]])
  set(sample)
 }
 function filter(next:Loop[]){
  // Explicitly reopening the network must not leave one hidden, timed route.
  if(sight&&data&&(next.length!==1||!candidates(data,sight.stop).includes(next[0])))set(undefined)
  show(next)
 }
 return {data,layer,choose,mark,toggle,show:filter,reset,clear(){
  reset()
  return ()=>{show(routes);select(stop);set(last)}
 }}
}
type Control=ReturnType<typeof useBtr>
export function BtrPanel({data,control,close}:{data:BtrData;control:Control;close:()=>void}){
 const {layer,toggle,reset}=control,en=locale()==='en'
 const changed=layer&&(layer.selected||layer.routes.length!==data.routes.length)
 const label=en?'BTR routes':'BTR 线路'
 return <div className="btr">
  <div className="btrHeading"><strong>{label}　{layer?.routes.length??0}/{data.routes.length}</strong>
   {!!changed&&<Button id="btr-all" title={en?'Reset':'重置'} onClick={reset}><RotateCcw/>{en?'Show all':'全部显示'}</Button>}
   <Button aria-label={en?'Close':'关闭'} onClick={close}><X/></Button>
  </div>
  <Button id="btr-toggle" aria-pressed={!!layer} onClick={()=>toggle(!layer)}>
   {en?'Show routes':'显示线路'}<span/>
  </Button>
  {data.reserved?<p className="btrNotice"><strong>{en?'Experimental / Reserved':'实验 / 预留路线'}</strong><br/>{en?'1.4 assets include this route, but default spawn tables do not enable it.':'1.4 资产包含此路线，默认刷车表未启用。'}</p>:
  layer&&<Tracker layer={layer} control={control}/>}
 </div>
}
function Tracker({layer,control}:{layer:Layer;control:Control}){
 const {clock,data,route,selected,sight}=layer
 const [,refresh]=useState(0)
 useEffect(()=>{
  if(!clock||clock.paused!==undefined)return
  let id=0
  function update(){
   const t=performance.now(),remaining=left(clock,t)
   refresh(t)
   if(!remaining)return
   const elapsed=sight?Math.max(0,sight.atLeft-remaining):0
   const delay=sight?1000-elapsed*1000%1000:remaining*1000%1000
   id=window.setTimeout(update,Math.min(delay,remaining*1000)+4)
  }
  update()
  return ()=>clearTimeout(id)
 },[clock,sight])
 const now=performance.now(),result=estimate(layer,now)
 const en=locale()==='en'
 const name=(id:number)=>data.stops.find(s=>s.id===id)!.name
 const available=!!selected&&(!clock||clock.id==='manual'||left(clock,now)>0)
 return <div className="btrMenu">
  {!sight&&<p className="btrNotice">{en?'BTR not calibrated. Right-click a stop or use the buttons below.':'本局尚未校准。右键站点或点击下方按钮校准。'}</p>}
  <div className="btrStatus"><strong>{uiText(result?(result.waiting?name(result.from)+' 停靠中':'前往'+name(result.to)):clock?phase(data,clock,now):en?'Manual estimate':'手动估算')}</strong>
   <small>{data.window.map(formatTime).join('–')}</small>
  </div>
  <h3>{en?'Sighted at':'目击站点'}</h3>
  <div className="btrStops">{data.stops.map(s=><Button key={s.id} data-stop={s.id} aria-pressed={s.id===selected} onClick={()=>control.choose(s.id)}>{uiText(s.name)}</Button>)}</div>
  <div className="btrActions">
   <Button id="btr-arrive" disabled={!available} onClick={()=>control.mark(false)}>{uiText("刚到站")}</Button>
   <Button id="btr-depart" disabled={!available} onClick={()=>control.mark(true)}>{uiText("刚离站")}</Button>
  </div>
  <h3>{en?'Routes':'线路'}</h3>
  <div className="btrRoutes">{data.routes.map(r=>{
   const names=r.segments.map(k=>uiText(name(data.legs[k].from)))
   return <Button key={r.name} className="btrRoute" aria-pressed={layer.routes.includes(r)} onClick={()=>control.show(toggleRoute(layer.routes,r))}>
    <b>{r.name}</b><span>{names.join(' → ')}</span>
   </Button>
  })}</div>
  {result&&<div className="btrTimes">
   <div className="btrEta">{route?.name} / {uiText("预计到达倒计时")}</div>
   {result.waiting&&<div>{uiText("预计离站")} <b>{formatTime(result.departIn)}</b></div>}
   {[...result.eta].slice(0,3).map(([id,seconds])=><div key={id}>{uiText(name(id))} <b>{formatTime(seconds)}</b></div>)}
   {!result.eta.size&&<p>{uiText("本局结束前预计无法抵达下一站")}</p>}
  </div>}
 </div>
}
