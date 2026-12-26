import {locale,uiText} from './i18n'
import {useEffect,useMemo,useState} from 'react'
import {Button} from './components/ui/button'
import {X,RotateCcw} from 'lucide-react'
import {loadBtr,saveBtr} from './map-preferences'
import {alignRoads,visibleRoads,toggleRoute,candidates,estimate,left,observe,phase,type BtrData,type Layer,type Sighting} from './btr'
import {formatTime,type Clock} from './raid-clock'
import './btr.css'

export function useBtr(raw:BtrData|undefined,clock:Clock|null){
 const data=useMemo(()=>raw&&alignRoads(raw),[raw])
 const [on,setOn]=useState(()=>loadBtr())
 const [stop,select]=useState(0)
 const [routes,show]=useState(data?.routes??[])
 const [last,set]=useState<Sighting>()
 useEffect(()=>{show(data?.routes??[]);select(0);set(undefined)},[data,clock?.id])
 const sight=last&&last.raid===clock?.id?last:undefined
 const roads=useMemo(()=>data&&on?visibleRoads(data,routes):[],[data,routes,on])
 const layer=useMemo<Layer|undefined>(()=>{
  if(!data||!on)return
  const route=sight?routes.find(r=>r.segments.some(k=>data.legs[k].from===sight.stop)):undefined
  return {data,roads,routes,route,clock,sight,selected:stop}
 },[data,roads,routes,on,clock,sight,stop])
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
 function mark(departure:boolean){
  if(!data)return
  const sample=observe(data,clock,performance.now(),stop,departure)
  if(sample)set(sample)
 }
 return {layer,choose,mark,toggle,show,reset}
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
  {layer&&<Tracker layer={layer} control={control}/>}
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
 const available=!!selected&&left(clock,now)>0
 return <div className="btrMenu">
  <div className="btrStatus"><strong>{uiText(result?(result.waiting?name(result.from)+' 停靠中':'前往'+name(result.to)):phase(data,clock,now))}</strong>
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
