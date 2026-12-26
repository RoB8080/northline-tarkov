import {uiText} from './i18n'
import {useEffect,useMemo,useState} from 'react'
import {Button} from './components/ui/button'
import {LegendIcon} from './LegendIcon'
import {candidates,estimate,left,observe,phase,type BtrData,type Layer,type Sighting} from './btr'
import {formatTime,type Clock} from './raid-clock'
import './btr.css'

export function useBtr(data:BtrData|undefined,clock:Clock|null){
 const [on,toggle]=useState(false)
 const [stop,choose]=useState(data?.stops[0].id??1)
 const [route,pick]=useState(data?.routes[0])
 const [last,set]=useState<Sighting>()
 const sight=last&&last.raid===clock?.id?last:undefined
 const layer=useMemo<Layer|undefined>(()=>data&&route&&on?{data,route,clock,sight,selected:stop}:undefined,[data,route,on,clock,sight,stop])
 function mark(departure:boolean){
  if(!data)return
  const sample=observe(data,clock,performance.now(),stop,departure)
  if(!sample)return
  const choices=candidates(data,stop)
  if(!route||!choices.includes(route))pick(choices[0])
  set(sample)
 }
 return {layer,choose,mark,toggle,pick,reset:()=>set(undefined)}
}
type Control=ReturnType<typeof useBtr>
export function BtrPanel({data,control}:{data:BtrData;control:Control}){
 const {layer,toggle}=control
 return <div className="btr">
  <Button id="btr-toggle" aria-pressed={!!layer} onClick={()=>toggle(!layer)}>
   <LegendIcon name="btr"/>{uiText("BTR 路线")} <small>{data.stops.length} {uiText("站")}</small>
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
 const choices=sight?candidates(data,sight.stop):data.routes
 const name=(id:number)=>data.stops.find(s=>s.id===id)!.name
 const available=left(clock,now)>0
 return <div className="btrMenu">
  <div className="btrStatus"><strong>{uiText(result?(result.waiting?name(result.from)+' 停靠中':'前往'+name(result.to)):phase(data,clock,now))}</strong>
   {result?<Button id="btr-reset" onClick={control.reset}>{uiText("清除目击")}</Button>:<small>{data.window.map(formatTime).join('–')}</small>}
  </div>
  <div className="btrActions">{choices.map(r=><Button key={r.name} className="btrRoute" aria-pressed={route===r} onClick={()=>control.pick(r)}>{uiText(r.name)}</Button>)}</div>
  <select id="btr-stop" aria-label={uiText("目击站点")} value={selected} onChange={e=>control.choose(+e.target.value)}>
   {data.stops.map(s=><option key={s.id} value={s.id}>{uiText(s.name)}</option>)}
  </select>
  <div className="btrActions">
   <Button id="btr-arrive" disabled={!available} onClick={()=>control.mark(false)}>{uiText("刚到站")}</Button>
   <Button id="btr-depart" disabled={!available} onClick={()=>control.mark(true)}>{uiText("刚离站")}</Button>
  </div>
  {result&&<div className="btrTimes">
   <div className="btrEta">{uiText("预计到达倒计时")}</div>
   {result.waiting&&<div>{uiText("预计离站")} <b>{formatTime(result.departIn)}</b></div>}
   {[...result.eta].slice(0,3).map(([id,seconds])=><div key={id}>{uiText(name(id))} <b>{formatTime(seconds)}</b></div>)}
   {!result.eta.size&&<p>{uiText("本局结束前预计无法抵达下一站")}</p>}
  </div>}
  {data.stops.some(s=>!s.source)&&<p>{uiText("灯塔站位为估算值")}</p>}
 </div>
}
