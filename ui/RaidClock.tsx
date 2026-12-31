import {Field} from './components/ui/field'
import {layerActive} from './components/ui/layers'
import type {Game} from './profile'
import {uiText} from './i18n'
import {floating,useMirror} from './mirror'
import {desktopFeed} from './desktop-feed'
import {createContext,useContext,useEffect,useRef,useState,type ReactNode,type Dispatch,type SetStateAction} from 'react'
import {Button} from './components/ui/button'
import {adjust,formatTime,pairRaid,parseTime,secondsLeft,synchronize,type Clock,type ClockRow,type Sample,type Durations} from './raid-clock'
import './raid-clock.css'

declare const __RAID_MINUTES__:Durations
const sources={escape:'战局日志',session:'战局日志',atlas:'地图估时'}
type Shell={core:{invoke:<T>(command:string,args?:object)=>Promise<T>;Channel?:new()=>{onmessage:(data:ClockRow[])=>void}}}
export interface GlobalRaidState{
 inRaid:boolean
 raidMapId:string|null
 remainingSeconds:number
 clock:Clock|null
 offline:boolean
 set:Dispatch<SetStateAction<Clock|null>>
}
const RaidState=createContext<GlobalRaidState|null>(null)
// Most consumers only need a new deadline on entry, calibration or exit.
export const RaidEvents=createContext<ClockRow[]>([])
const Deadline=createContext<Clock|null>(null)
export const useRaidClock=()=>useContext(Deadline)
export function useRaid(){
 const state=useContext(RaidState)
 if(!state)throw Error('Missing RaidProvider')
 return state
}
export function RaidProvider({shell,game,children}:{shell?:Shell;game:Game;children:ReactNode}){
 const [events,receive]=useState<ClockRow[]>([])
 const [clock,set]=useState<Clock|null>(null)
 const [now,tick]=useState(()=>performance.now())
 const [offline,fail]=useState(false)
 const mirror=useMirror()
 useEffect(()=>{if(floating)set(mirror?.clock??null)},[mirror])
 useEffect(()=>{
  if(floating)return
  set(null)
  if(shell){
   const stream=desktopFeed(shell.core,rows=>{
    receive(prev=>JSON.stringify(prev)===JSON.stringify(rows)?prev:rows)
    const sample=pairRaid(rows,__RAID_MINUTES__,Date.now(),game)
    const at=performance.now()
    set(last=>synchronize(last,sample,at))
    fail(false)
   },()=>fail(true))
   const timer=window.setInterval(stream.check,1000)
   document.addEventListener('visibilitychange',stream.check)
   return ()=>{stream.stop();clearInterval(timer);document.removeEventListener('visibilitychange',stream.check)}
  }
  if(!import.meta.env.DEV)return
  let stop=false,timer=0
  const read=async()=>{
   const before=performance.now()
   try{
    const res=await fetch('./maps/raid-clock.json?mode='+(game==='pve'?'PvE':game),{cache:'no-store',signal:AbortSignal.timeout(4500)})
    if(!res.ok)throw Error('No log reader')
    const sample:Sample|null=await res.json()
    if(stop)return
    const at=performance.now()
    // LAN clocks may differ. Only the host computes wall-clock age.
    const measured=sample?{...sample,remaining:Math.max(0,sample.remaining-(at-before)/2)}:sample
    set(last=>synchronize(last,measured,at))
    fail(false)
   }catch{if(!stop)fail(true)}
   finally{if(!stop)timer=window.setTimeout(read,1500)}
  }
  void read()
  return ()=>{stop=true;clearTimeout(timer)}
 },[shell,game])
 useEffect(()=>{
  if(!clock||clock.paused!==undefined)return
  let timer=0
  const run=()=>{
   clearTimeout(timer)
   const t=performance.now()
   tick(t)
   if(clock.end>t)timer=window.setTimeout(run,(clock.end-t)%1000+5)
  }
  run()
  document.addEventListener('visibilitychange',run)
  return ()=>{clearTimeout(timer);document.removeEventListener('visibilitychange',run)}
 },[clock])
 const state:GlobalRaidState={inRaid:!!clock,raidMapId:clock?.raidMapId??null,
  remainingSeconds:clock?secondsLeft(clock,now):0,clock,offline,set}
 return <RaidEvents.Provider value={events}><Deadline.Provider value={clock}><RaidState.Provider value={state}>{children}</RaidState.Provider></Deadline.Provider></RaidEvents.Provider>
}

export function RaidClock({names,go,away}:{away?:boolean;names:Record<string,string>;go?:(key:string)=>void}){
 const {clock,remainingSeconds:left,offline,set}=useRaid()
 const [open,show]=useState(false)
 const [draft,write]=useState('')
 const holder=useRef<HTMLDivElement>(null)
 useEffect(()=>{show(false);write('')},[clock?.id])
 useEffect(()=>{if(!open)write('')},[open])
 useEffect(()=>{
  if(!open)return
  const outside=(e:PointerEvent)=>{if(!holder.current?.contains(e.target as Node))show(false)}
  const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!layerActive(e))show(false)}
  document.addEventListener('pointerdown',outside)
  document.addEventListener('keydown',escape)
  return ()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape)}
 },[open])
 if(!clock)return null
 const paused=clock.paused!==undefined
 const direct=parseTime(draft)
 const {raidMapId:map}=clock
 const urgency=left<180?'danger':left<600?'warn':'normal'
 const ratio=Math.min(1,left*1000/clock.duration)
 return <div className="raidClock" ref={holder} data-urgency={urgency} data-paused={paused}>
  <Button id="raid-map" disabled={!go} onClick={()=>{show(false);go?.(map)}} title={uiText(go?'返回当前战局地图':'当前地图尚未收录')}>
   <span className="raidSignal"/>{away&&go&&<span aria-hidden="true">↩</span>}{uiText(names[map]||map)}
  </Button>
  <Button id="raid-toggle" aria-label={uiText('校时 '+formatTime(left))} aria-expanded={open} aria-controls="raid-controls"
   data-urgency={urgency} onClick={()=>show(!open)} title={uiText(paused?'已暂停':sources[clock.source])}>
   <b>{formatTime(left)}</b>
  </Button>
  <span className="raidProgress" style={{transform:'scaleX('+ratio+')'}}/>
  {open&&<div id="raid-controls" role="group" aria-label={uiText("战局校时")}>
   <div className="clockHeading">{uiText("战局计时")}<small>{sources[clock.source]}</small></div>
    <div className="clockAdjust">{[-60,-10,10,60].map(s=>
     <Button key={s} data-seconds={s} onClick={()=>set(adjust(clock,performance.now(),s*1000))}>
      {s>0?'+':''}{Math.abs(s)===60?s/60+'m':s+'s'}
     </Button>)}</div>
    <form onSubmit={e=>{
     e.preventDefault()
     if(direct===null)return
     set(paused?{...clock,paused:direct}:{...clock,end:performance.now()+direct})
     write('')
    }}>
     <Field aria-label={uiText("剩余时间")} maxLength={5} placeholder="MM:SS" value={draft}
      aria-invalid={!!draft&&direct===null} onChange={e=>write(e.target.value)}/>
     <Button type="submit" disabled={direct===null}>{uiText("校准")}</Button>
    </form>
    <div className="clockAdjust">
     <Button id="raid-pause" onClick={()=>{
      const t=performance.now()
      set(paused?{...clock,paused:undefined,end:t+clock.paused!}:{...clock,paused:Math.max(0,clock.end-t)})
     }}>{uiText(paused?'继续':'暂停')}</Button>
     <Button id="raid-reset" onClick={()=>{
      write('')
      set({...clock,end:clock.base,paused:undefined})
     }}>{uiText("重置")}</Button>
    </div>
    {offline&&<p>{uiText("日志离线，沿用上次读数")}</p>}
  </div>}
 </div>
}
