import {placeCard} from './overlay-kit/position'
import {OverlayWindow} from './overlay-kit'
import {LootCard,type LootSelection} from './LootCard'
import {hasMotion} from './controls'
import {forceRows,factions} from './hostiles'
import {levelTag,shortPress,type Emphasis} from './marker-level'
import {SpotMenu,type Spot} from './SpotMenu'
import type {RaidTools,XYZ} from './raid-marks'
import {imageName,type Pin} from './qa-data'
import {openFeedback} from './feedback'
import {description} from './objectives'
import {ObjectiveMenu,UndoGoal,type Action} from './ObjectiveMenu'
import {goalDone} from './objectives'
import {coversMarker,taskChoices,taskPoints} from './task-clusters'
import {taskPlace} from './places'
import {locale as placeLocale} from './i18n'
import {registerScene} from './feedback'
import {Presence} from './motion'
import {TaskPeek,type Journal,type Placement,type MoveCard} from './TaskPeek'
import {deckTitle} from './map-copy'
import {bossLabel,bossSlug,useBossIcons} from './boss-icons'
import {finishes} from './v3/door-frames.mjs'
import {doorLevel,type Door} from './door-keys'
import {prepared} from './v3/runtime.mjs'
import {spawnLevel,undergroundOnly} from './sections'
import {useWinter} from './Coating'
import {useDocumentIcons} from './document-icons'
import {seasonalTitle,selectedPools} from './seasonal'
import {transitTitle} from './transit'
import {restoreSlice,cameraFrame} from './map-refresh'
import {demandFrames} from './performance.ts'
import {Building2,ChevronDown} from 'lucide-react'
import {useLocale} from './Language'
import {taskName,uiText} from './i18n'
import type {Layer} from './btr'
import {LootLevels} from './loot-levels'
import {LootMotion} from './loot-motion'
import {useZoneSelection} from './ZoneDetails'
import {mapLabels} from './extracts'
import {Slicer,focusDistance} from './sections'
import {floors} from './floor-session'
import {pick} from './qa-pick'
import './sections.css'
import {useEffect,useMemo,useRef,useState} from 'react'
import {paint,describe,type Hit,type Exclusion} from './overlay'
import type {Match,Needs} from './loot'
import {panelKey,mapKey,advance,shift,northBearing,dragYaw} from './controls'
import {board} from './scene'
import {afterDraw,type MapLoad} from './map-load'
import {lines} from './ribbon'
import {clamp,dampAngle} from './model'
import {visibleTrail} from './trail'
import type {Actor,Goal,Fix,Bundle,Result} from './types'

export type View={door?:Door;cutRadius?:number;exterior?:number;replayCuts?:[number,number][];x:number;z:number;range:number;pitch:number;yaw:number;follow:boolean;mode:string;floor:number;trail:boolean;pois:string[]}
type Props={lootEntries:Map<string,import('./item-index').Entry>;taskNotes:Map<string,string[]>;tools:RaidTools;calibrate:(depart:boolean,id:number)=>void;routeSlot:(el:HTMLDivElement|null)=>void;cameraControls:React.ReactNode;navigation:React.ReactNode;underground:boolean;globalCut:(floor:number)=>void;keyNames:ReadonlyMap<string,string>;replay?:import('./raid-record').Raid;load?:MapLoad;quests:Journal;onNavStatus:(status:string)=>void;locks:(Door&{highlighted:boolean})[];mini:boolean;btr?:Layer;station:(id:number)=>void;loot:Match[];required:Needs;routing:boolean;bundle:Bundle;binary:ArrayBuffer;view:View;update:(p:Partial<View>)=>void;goals:Goal[];route?:Result;actor:Actor|null;pin?:Goal;history:Actor[];hidden:boolean}
const translations:Record<string,string>={Silos:'筒仓区','Blue Containers':'蓝色集装箱',Rafters:'高架走道',Maze:'迷宫','Big Red':'大红仓库',Dorms:'宿舍区','Powerline Tower':'高压线塔',Skeleton:'老烂尾','Sniper Ridge':'狙击山脊','Warehouse 3':'三号仓库','Warehouse 7':'七号仓库','Warehouse 4':'四号仓库','Military Checkpoint':'军事检查站',Depot:'库房','New Gas':'新加油站','Old Gas':'老加油站',Fortress:'新烂尾',Crackhouse:'情报楼',Sawmill:'伐木场','Scav Town':'拾荒者村','Old Sawmill':'旧伐木场','Cultist Village':'邪教村','USEC Camp':'USEC 营地','Military Camp':'军事营地'}

function buildingTitle(site:{name:string;en:string},en:boolean){
 return en?site.en:site.name
}

import {active as monitor} from './perf/monitor'
import {Commit} from './perf/Commit'
export function MapCanvas(props:Props){
 const reactStart=monitor?.running?performance.now():undefined
 if(window.northlineProbe)window.northlineProbe.map++
 const replayTrack=useRef<SVGPolylineElement>(null)
 const replayPins=useRef<HTMLDivElement>(null)
 const currentBoard=useRef<ReturnType<typeof board>|null>(null)
 const canvas=useRef<HTMLCanvasElement>(null),layer=useRef<HTMLCanvasElement>(null),tip=useRef<HTMLDivElement>(null)
 const doorTargets=useRef<Hit[]>([])
 const hits=useRef<Hit[]>([]),wake=useRef(()=>{}),hover=useRef<Hit|null>(null)
 const fx=useRef<Emphasis>({since:0}),repaint=useRef(()=>{})
 const flight=useRef(0)
 const {tools}=props,{menu,show:showMenu}=tools
 const [lootCard,setLootCard]=useState<LootSelection>()
 const leaveLoot=useRef(0)
 useEffect(()=>{setLootCard(undefined);return ()=>clearTimeout(leaveLoot.current)},[props.hidden,props.bundle,props.loot,props.mini])
 const [spot,showSpot]=useState<Spot>()
 const [undo,setUndo]=useState<Action>()
 const handled=useRef(false)
 useEffect(()=>{showMenu(undefined);showSpot(undefined);setUndo(undefined)},[props.quests.game,props.hidden,props.replay])
 const [peek,inspect]=useState<Placement>()
 const previousGoals=useRef(props.goals)
 useEffect(()=>{
  if(previousGoals.current===props.goals)return
  const finished=new Set(previousGoals.current.filter(p=>p.objectives.length&&p.objectives.every(id=>goalDone(props.quests.log,p.task,id))).map(g=>g.uid))
  previousGoals.current=props.goals
  fx.current.leaving=hits.current.filter(h=>h.anchor?.uid&&finished.has(h.anchor.uid)&&h.w>11&&
   (!h.anchor.members||h.anchor.members.every(p=>finished.has(p.uid))))
  fx.current.exit=performance.now()
 },[props.goals,props.quests.log])
 const opened=useRef(peek)
 opened.current=peek
 const anchor=useRef<MoveCard>(uid=>{
  const hit=hits.current.find(m=>m.anchor?.uid===uid||m.anchor?.members?.some(p=>p.uid===uid))
  if(hit)return [hit.sx,hit.sy,hit.w]
  // Checking the last objective can remove its marker while the card stays open.
  const point=opened.current?.points.find(p=>p.uid===uid)
  const engine=currentBoard.current
  if(point&&engine){
   const [x,y]=engine.project(point.x,point.y,point.z)
   if(Number.isFinite(x+y))return [Math.round(x),Math.round(y),16]
  }
 })
 useEffect(()=>inspect(undefined),[props.quests.game,props.hidden,props.mini,props.bundle.data.key])
 const scale=useRef<HTMLElement>(null)
 const compass=useRef<HTMLSpanElement>(null)
 const gesture=useRef<Partial<View>>({}),timer=useRef(0)
 const height=useRef(1),moved=useRef(false)
 const winter=useWinter()
 const ice=useRef(winter);ice.current=winter
 const {view,bundle,binary,goals,route,update}=props
 const language=useLocale(),en=language==='en'
 const zones=useZoneSelection(bundle,view.pois,!props.hidden&&!props.mini&&!!prepared(binary),en,props.quests.tasks,prepared(binary)?.play.hazards,peek?.points,props.pin)
 const zoneRef=useRef(zones);zoneRef.current=zones
 const frame=useRef(props)
 if(frame.current.mini!==props.mini){
  gesture.current={}
  clearTimeout(timer.current)
 }
 frame.current=props
 const path=useMemo(()=>props.replay?.route??(props.routing&&route?.direct.legs.length?lines(route):null),[route,props.routing,props.replay])
 const overlay=useRef(path)
 overlay.current=path
 const visible=useMemo(()=>new Set([...goals.map(g=>g.uid),props.pin?.uid||'']),[goals,props.pin])
 const active=useRef(visible);active.current=visible
 const drag=useRef<{x:number;z:number;u:number;v:number;startYaw:number;rotate:boolean}|null>(null)
 const state=useRef<Slicer|null>(null)
 const savedCut=useRef<{locked:boolean;id?:number;cuts:Map<number,number>}|undefined>(undefined)
 useEffect(()=>{
  const slicer=state.current
  if(!slicer)return
  clearTimeout(timer.current);gesture.current={}
  if(props.replay){
   savedCut.current={locked:slicer.locked,id:slicer.active?.id,cuts:new Map(slicer.cuts)}
   slicer.reset()
  }else if(savedCut.current){
   const {locked,id,cuts}=savedCut.current
   slicer.reset()
   if(locked){slicer.lock(slicer.sites.find(s=>s.id===id));slicer.cuts=cuts}
   savedCut.current=undefined
  }
  wake.current()
 },[props.replay])
 const swap=useRef<{pose:ReturnType<typeof cameraFrame>;slicer:Slicer;paused:boolean;aim:number;renderer:ReturnType<typeof board>['renderer']}|null>(null)
 const clickSite=useRef((_u:number,_v:number,_label?:{x:number;z:number}):boolean=>false)
 const [hasGround,setGround]=useState(false)
 const [panel,setPanel]=useState('')
 const ctrl=state.current,site=ctrl?.active
 function restore(){ctrl?.reset();wake.current()}
 const scene=bundle.data.key
 const [indoors,setIndoors]=useState(floors.indoors)
 function changeInterior(on:boolean){
  floors.indoors=on;setIndoors(on);wake.current()
 }
 function step(by:number){
  const ctrl=state.current,site=ctrl?.active
  if(!ctrl||!site)return
  if(ctrl.player||frame.current.replay)ctrl.step(by)
  else{
   const list=site.levels.filter(l=>!l.openApron&&!l.connector)
   const i=list.findIndex(l=>l.ordinal===ctrl.cuts.get(site.id))
   const next=list[i+by]
   if(next)floors.choose(scene,site,next.ordinal)
  }
  wake.current()
 }
 const pools=useMemo(()=>selectedPools(props.quests.game==='pvp-season'?bundle.seasonal??[]:[],view.pois),[bundle,view.pois,props.quests.game])
 const iconVersion=useDocumentIcons([...new Set(pools.map(p=>p.icon))])
 const bossVersion=useBossIcons(view.pois.includes('spawn-boss')?(bundle.bosses??[]).map(p=>bossSlug(p[3])||''):[])
 useEffect(()=>{wake.current()},[iconVersion,bossVersion])
 const labels=useMemo(()=>{
  const tasks=goals.filter(g=>g.uid!==props.pin?.uid).map((g,i)=>{
   const idx=props.routing&&route?route.direct.legs.findIndex(l=>(route.stops[l.to] as Goal&Fix).uid===g.uid):i
   return {...g,goal:g,total:taskChoices([g],props.quests.log,taskName).length,type:'task',label:(g.priority?'★ ':'')+(props.routing?(idx<0?'!':String(idx+1).padStart(2,'0'))+'  ':'')+taskName(g.task,g.name)+(g.candidate?' ?':''),title:uiText(taskPlace(g,placeLocale()==='en'))+' / '+taskName(g.task,g.name)+(g.candidate?(en?' (candidate)':' (候选位置)'):'')}
  }).sort((a,b)=>a.label.localeCompare(b.label))
  const docs=pools.map(p=>({
   x:p.x,y:p.y,z:p.z,bid:p.bid,floor:p.floor,icon:p.icon,matched:p.matched,mixed:'mixed' in p&&p.mixed,type:'seasonal',label:'',title:seasonalTitle(p,language==='en')
  }))
  const transits=view.pois.includes('transit')?(bundle.transits??[]).map(p=>({
   transit:p,x:p.x,y:p.y,z:p.z,floor:p.floor??undefined,type:'transit',label:'',title:transitTitle(p,language==='en')
  })):[]
  const sites=bundle.data.labels.filter(l=>!l.size).map(({text,zh,position:[x,z]})=>({x,z,type:'site',floor:1,title:language==='en'?text:zh||text,label:language==='en'?text:zh||translations[text]||text}))
  const native=prepared(binary),play=native?.play
  const spawn:{x:number;y:number;z:number;type:string;title:string;label:string;icon?:string;tint?:string}[]=play?.spawns.filter(p=>view.pois.includes(p.type)).map(p=>({...p,label:'',title:(p.type==='spawn-scav'?(en?'Player Scav':'玩家 Scav'):'PMC')+(en?' spawn':' 出生点')}))??[]
  for(const {x,y,z,byType} of forceRows(bundle.bosses??[],props.quests.game).groups){
   const enabled=[...byType].filter(([k])=>view.pois.includes('spawn-'+k)).sort(([a],[b])=>Number(b==='boss')-Number(a==='boss'))
   if(!enabled.length)continue
   const [key,ids]=enabled[0]
   const title=enabled.map(([k,n])=>k==='boss'?bossLabel(n.join(' / '),en):k==='af'?n.map(id=>id==='Sentry'?(en?'Sentry':'守军'):id==='vsRF'?(en?'Russian forces':'俄军'):(en?'Russian sniper':'俄军狙击手')).join(' / '):k==='untar'&&n.includes('untarQRF')?(en?'UNTAR QRF candidate':'UNTAR 快速反应部队候选'):factions[k][en?1:0]).join('\n')
   spawn.push({x,y,z,type:'spawn-'+key,icon:bossSlug(ids[0]),tint:factions[key][2],label:'',title})
  }
  const mines=view.pois.includes('hide-mine')?[]:play?.mines.map(([x,y,z])=>({x,y,z,type:'mine',title:en?'Directional mine':'定向雷',label:''}))??[]
  const points=spawn.map(p=>({...p,...spawnLevel(native?.sites??[],p)}))
  return [...points,...mines,...(props.pin?[{...props.pin,goal:props.pin,total:taskChoices([props.pin],props.quests.log,taskName).length,type:'highlight',title:taskName(props.pin.task,props.pin.name)+' / '+uiText(taskPlace(props.pin,placeLocale()==='en')),label:taskName(props.pin.task,props.pin.name)}]:[]),...transits,...docs,...tasks,...mapLabels([...props.locks,...bundle.pois.filter(p=>p.type!=='lock')],view.pois,bundle.data.key,en),...sites].map(a=>{
   if(!native||!('y' in a)||a.y==null||a.type==='site'||a.type==='seasonal'||a.type.startsWith('spawn-'))return a
   const pos=spawnLevel(native.sites,{x:a.x,y:a.y,z:a.z})
   if('goal' in a&&a.goal){
    const level={bid:pos.bid??0,floor:pos.bid?pos.floor:a.goal.floor}
    return {...a,...level,goal:{...a.goal,...level}}
   }
   return {...a,...pos}
  })
 },[props.quests.log,props.quests.game,props.locks,binary,bundle,route,goals,props.pin,props.routing,view.pois,language,pools])
 const anchors=useRef(labels);anchors.current=labels
 useEffect(()=>{
  const raster=!prepared(binary)&&!!bundle.data.raster

  const prior=swap.current
  swap.current=null
  const c=canvas.current!
  let engine:ReturnType<typeof board>
  try{engine=board(c,bundle.data,bundle.marks,binary,invalidate,props.mini,prior?.renderer)}
  catch(error){
   if(props.load?.snapshot().status!=='busy')throw error
   props.load.fail()
   return
  }
  let cancelPresentation:(()=>void)|undefined
  const slicer=prior?restoreSlice(prior.slicer,engine.sites):new Slicer(engine.sites)
  state.current=slicer
  setGround(engine.sites.some(b=>b.levels.some(l=>l.ordinal===1)))
  let navStatus='',lastRoom='',focusTimer=0,signature='',oldMode='',lastExterior=frame.current.view.exterior
  let lastDoor:Door|undefined,doorCut:string|undefined
  let picked:{site:NonNullable<Slicer['active']>;x:number;z:number}|undefined
  let pause:typeof frame.current.view|undefined,restored:View['replayCuts']
  clickSite.current=(u,v,label)=>{
   if(frame.current.view.follow)return false
   const hit=label?undefined:pick(engine,u,v)
   const b=label?slicer.pick(label):hit&&hit.kind!=='sealed'?slicer.pick(hit.world,hit.building):undefined
   // A place label can cover the only clickable surface above a bunker.
   if(label&&!b)return false
   pause=undefined
   if(b&&frame.current.view.mode!=='D')frame.current.update({mode:'D',floor:0})
   const view=frame.current.view
   const target=label??(b&&view.range>=focusDistance.enter?{x:(b.bounds[0]+b.bounds[2])/2,z:(b.bounds[1]+b.bounds[3])/2}:view)
   picked=b?{site:b,x:target.x,z:target.z}:undefined
   if(b&&!label&&target!==view)frame.current.update({x:target.x,z:target.z,range:98})
   if(!b)slicer.reset()
   invalidate()
   return !!b
  }
  currentBoard.current=engine
  const unregisterFeedback=registerScene(()=>frame.current.hidden||frame.current.mini||!engine.qa.frame?undefined:{canvas:c,engine})
  const top=layer.current!,ctx=top.getContext('2d')!
  const doorEnds=new WeakMap<object,[number,number]>()
  const v={...frame.current.view}
  if(prior){
   const {x,z,range,yaw,pitch}=prior.pose
   Object.assign(v,{x,z,range,yaw,pitch})
  }
  if(prior){
   if(prior.paused)pause=frame.current.view
   restored=frame.current.view.replayCuts
   const bid=slicer.active?.id??0
   engine.retain({...prior.pose,aim:prior.aim,bid,mode:v.mode,floor:v.mode==='D'?slicer.cuts.get(bid)??1:v.floor||1})
  }
  let lastBearing=NaN,last=0,blocks:Exclusion[]=[]
  const levels=new LootLevels(),motion=new LootMotion(),reduced=matchMedia('(prefers-reduced-motion: reduce)')
  let btrTimer=0
  let lastLabels:typeof anchors.current|undefined,projected:Parameters<typeof paint>[2]=[]
  let cachedLoot:Match[]|undefined,localLoot:Match[]=[]
  let dirty=true,layout:ReturnType<typeof paint>|undefined
  const frames=demandFrames(t=>{
   const loading=frame.current.load
   if(loading?.snapshot().status==='error')return
   try{tick(t)}catch(error){
    if(loading?.snapshot().status!=='busy')throw error
    loading.fail()
   }
  },()=>!!frame.current.view.follow&&!!frame.current.actor&&!keys.size&&!drag.current&&!Object.keys(gesture.current).length)
  const schedule=frames.request;repaint.current=schedule
  function invalidate(){dirty=true;schedule()}
  reduced.addEventListener('change',invalidate)
  wake.current=invalidate
  const keys=new Set<string>()
  let stamp=0
  function integrate(){
   if(frame.current.mini){keys.clear();drag.current=null;return}
   const now=performance.now(),dt=clamp((now-stamp)/1000,0,.08)
   stamp=now
   if(!hasMotion(keys)||!dt)return
   const {actor,view}=frame.current
   const base={...view,...gesture.current}
   if(base.follow&&actor)Object.assign(base,{x:actor.x,z:actor.z,yaw:actor.yaw??0})
   Object.assign(gesture.current,advance(base,keys,dt))
  }
  function press(e:KeyboardEvent){
   if(frame.current.hidden||frame.current.mini||drag.current||document.querySelector('dialog[open]'))return
   if(e.code==='KeyV'&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&!e.repeat&&prepared(binary)?.plants.length&&!(e.target instanceof HTMLElement&&e.target.closest('input,textarea,select,[contenteditable=true]'))){
    const {view,update}=frame.current
    update({pois:view.pois.includes('vegetation')?view.pois.filter(x=>x!=='vegetation'):[...view.pois,'vegetation']})
    e.preventDefault();return
   }
   if(slicer.active&&!(e.target instanceof HTMLElement&&e.target.closest('input,textarea,select,[contenteditable=true]'))){
    if(e.key==='Escape'&&document.querySelector('.goalMenu'))return
    if(panelKey(e,e.target instanceof HTMLElement?e.target:null)==='close'){pause=frame.current.view;slicer.reset();invalidate();return}
    if(e.key==='PageUp'||e.key==='PageDown'){e.preventDefault();step(e.key==='PageUp'?1:-1);return}
   }
   const key=mapKey(e,e.target instanceof HTMLElement?e.target:document.activeElement as HTMLElement|null)
   if(!key||((gesture.current.follow??frame.current.view.follow)&&'wasd'.includes(key)))return
   e.preventDefault()
   if(e.repeat||keys.has(key))return
   clearTimeout(timer.current)
   integrate();keys.add(key);invalidate()
  }
  function stop(){
   if(!keys.size)return
   integrate();keys.clear();commit();invalidate()
  }
  function release(e:KeyboardEvent){
   const key=e.key.toLowerCase()
   if(!keys.has(key))return
   integrate();keys.delete(key)
   if(!keys.size)commit()
   invalidate()
  }
  window.addEventListener('keydown',press)
  window.addEventListener('keyup',release)
  window.addEventListener('blur',stop)
  window.addEventListener('pointerdown',stop,true)
  document.addEventListener('focusin',stop)
  document.addEventListener('visibilitychange',stop)

  let linked=engine.native?.warmup(engine.qa.camera)
  function tick(t:number){
   clearTimeout(btrTimer)
   const p=frame.current,player=p.actor
   if(p.hidden||!engine.size.y){motion.clear();layout=undefined;stop();return}
   if(linked){
    if(!linked()){invalidate();return}
    linked=undefined
   }
   const start=performance.now()
   const perf=monitor
   perf?.advance(t)
   if(!dirty&&layout){
    const next=layout.redraw(t)
    perf?.mark(3,start)
    hits.current=next.hits
    if(window.northlineProbe){
     const {splits,merges,pulses}=next
     window.northlineProbe.frames.push({calls:0,triangles:0,duration:performance.now()-start,splits,merges,pulses,overlayOnly:true})
    }
    if(next.moving)schedule()
    else if(next.nextBtr)btrTimer=window.setTimeout(next.drive?invalidate:schedule,next.nextBtr)
    return
   }
   dirty=false
   integrate()
   const view={...p.view,...gesture.current}
   height.current=engine.size.y
   const dt=clamp(t-last,10,34),left=flight.current-last
   const k=left>0?(reduced.matches?1:1-Math.pow(Math.max(0,1-dt/left),4)):1-Math.exp(-dt/67);last=t
   const track=player&&view.follow
   const target={x:track?player.x:view.x,z:track?player.z:view.z,pitch:view.pitch,range:view.range}
   let moving=false
   for(const key of ['x','z','range','pitch'] as const){
    const delta=target[key]-v[key]
    if(Math.abs(delta)<.015||(drag.current||keys.size)&&(key==='x'||key==='z'))v[key]=target[key]
    else{v[key]+=delta*k;moving=true}
   }
   const yaw=track?(player.yaw??0):view.yaw
   if(keys.size||drag.current?.rotate||Math.abs(dampAngle(v.yaw,yaw,1)-v.yaw)<.0002)v.yaw=yaw
   else{v.yaw=dampAngle(v.yaw,yaw,k);moving=true}
   const distance=Math.round(v.range)+' m'
   if(scale.current&&scale.current.textContent!==distance)scale.current.textContent=distance
   if(compass.current&&v.yaw!==lastBearing){
    lastBearing=v.yaw;compass.current.style.transform='rotate('+northBearing(v.yaw)+'rad)'
   }
   const cameraEnd=perf?.running?performance.now():0
   const browsing=!p.mini&&!p.replay&&!track
   const outside=browsing&&!floors.indoors
   const dynamic=!p.mini&&(view.mode==='D'||outside||browsing&&view.mode==='A'&&!view.floor)
   const radius=dynamic?view.cutRadius??20:23
   if(oldMode!==view.mode){slicer.reset();oldMode=view.mode}
   clearTimeout(focusTimer)
   if(dynamic){
    if(lastExterior!==view.exterior){
     lastExterior=view.exterior;slicer.reset();picked=undefined;pause=track?undefined:view
    }
    if(pause&&(track||outside||pause.x!==view.x||pause.z!==view.z||pause.range!==view.range))pause=undefined
    if(picked&&(track||picked.x!==view.x||picked.z!==view.z))picked=undefined
    const direct=(id:number,ord:number)=>{
     const site=engine.sites.find(b=>b.id===id)
     if(!site)return
     if(browsing){
      floors.choose(scene,site,ord)
      picked={site,x:view.x,z:view.z}
     }else{slicer.lock(site);slicer.sync(site,ord)}
    }
    if(view.replayCuts&&restored!==view.replayCuts){
     restored=view.replayCuts;pause=undefined;slicer.reset()
     for(const [id,ord] of view.replayCuts)direct(id,ord)
     if(!browsing&&view.replayCuts.length>1)slicer.cuts=new Map(view.replayCuts)
    }
    if(view.door&&lastDoor!==view.door){
     lastDoor=view.door;pause=undefined;slicer.reset()
     const dest=doorLevel(slicer,lastDoor)
     doorCut=dest?dest.b.id+'/'+dest.ordinal:undefined
     if(dest)direct(dest.b.id,dest.ordinal)
     else pause=view
    }
    if(track&&player)slicer.follow(player,radius)
    else if(browsing){
     if(outside||pause||v.range>=focusDistance.enter)slicer.reset()
     else slicer.inspect({...engine.freeAim(v,t/1000),range:v.range},t,floors.cuts(scene,engine.sites,true),picked?.site)
    }else if(!pause)slicer.free(engine.freeAim(v,t/1000),t)
    if(slicer.pending)focusTimer=window.setTimeout(invalidate,Math.max(1,181-t+slicer.since))
   }
   const cuts=dynamic?slicer.cuts:browsing&&view.mode==='A'?floors.cuts(scene,engine.sites,false,view.floor):undefined
   const bid=slicer.active?.id??0
   const floor=dynamic?slicer.cuts.get(bid)??1:view.floor||player?.floor||1
   const mode=dynamic?'D':(!player&&view.floor)||(bundle.data.author==='Northline'&&view.floor===-1)?'A':view.mode
   // Reframe once on entry, never chase the pointer when the user pans.
   // A district's midpoint may fall far outside all surveyed chambers.
   const room=dynamic&&bid&&floor<0&&!track&&!slicer.closeCut?bid+'/'+floor:''
   const aimedDoor=dynamic&&(doorCut?doorCut===bid+'/'+floor:pause===view)&&view.door&&view.x===view.door.x&&view.z===view.door.z?view.door:undefined
   if(room&&!browsing&&lastRoom!==room&&!aimedDoor&&!view.replayCuts){
    const point=engine.native?.roomTarget(bid,floor,view.x,view.z,view.range)
    if(point&&(point[0]!==view.x||point[2]!==view.z)){
     v.x=point[0];v.z=point[2]
     p.update({x:v.x,z:v.z})
    }
   }
   lastRoom=room
   const sig=bid?[bid,floor,+slicer.locked,+!!track,slicer.manual.size,...slicer.auto.keys()].join('/'):''
   if(sig!==signature){signature=sig;setPanel(sig)}
   if(cachedLoot!==p.loot){
    cachedLoot=p.loot
    localLoot=engine.native?p.loot.map(item=>{
     const pos=spawnLevel(engine.sites,item)
     return {...item,bid:pos.bid??0,floor:pos.floor}
    }):p.loot
   }
   if(lastLabels!==anchors.current){
    lastLabels=anchors.current
    projected=lastLabels.map(a=>{
     if(a.type!=='lock'||!engine.native)return a
     const dest=doorLevel(slicer,{...a,type:'lock',name:a.title})
     return dest?{...a,bid:dest.b.id,floor:dest.ordinal}:a
    })
   }
   const loot=localLoot,labels=projected
   engine.native?.setZones(zoneRef.current.plan)
   engine.setWinter(ice.current)
   engine.draw({doorY:aimedDoor?.y,exterior:outside||!!pause,independent:browsing&&dynamic,following:!!track,view:v,mode,floor,override:dynamic?(!track||slicer.manual.size?floor:0):view.floor,bid:dynamic?bid:player?.bid||0,cuts,radius,nav:overlay.current,player,active:active.current,trail:visibleTrail(p.history,view.trail&&!p.replay)},t/1000,p.btr,view.pois,perf?.running?perf.submit:undefined)
   const rendered=perf?.running?performance.now():0
   if(perf){
    if(perf.running){
     perf.mark(0,start,cameraEnd)
     perf.mark(1,cameraEnd,perf.submitAt)
     perf.mark(2,perf.submitAt,rendered)
    }
    perf.draw(engine.renderer,v,mode,dynamic&&bid?floor:mode==='A'?floor:0,dynamic?bid:0,view.pois)
   }
   if(!cancelPresentation&&p.load?.snapshot().status==='busy'){
    cancelPresentation=afterDraw(engine.renderer.getContext() as WebGL2RenderingContext,p.load)
   }
   const nav=engine.native?.navStatus??'off'
   if(nav!==navStatus){navStatus=nav;p.onNavStatus(nav)}
   layout=paint(ctx,engine,labels,loot,player,mode,floor,radius,blocks,motion,t,reduced.matches,levels,v.range,p.btr,p.mini,ice.current,cuts,fx.current,p.replay?undefined:p.tools.marks)
   if(import.meta.env.DEV&&window.northlineProbe){
    Object.assign(window.northlineProbe,{sectionPending:engine.native?.sectionPending,nav:navStatus,sceneId:engine.qa.camera.uuid,clip:[engine.qa.camera.near,engine.qa.camera.far],matrix:engine.qa.camera.matrixWorld.toArray(),aim:engine.qa.target.toArray(),cuts:[...cuts??[]],locked:slicer.locked,resources:{...engine.renderer.info.memory},model:binary.byteLength})
   }
   const result=layout.redraw(t)
   if(replayTrack.current&&p.replay){
    const pts=p.history.map(m=>engine.project(m.x,m.h,m.z))
    replayTrack.current.setAttribute('points',pts.map(([x,y])=>x+','+y).join(' '))
    const cursor=replayTrack.current.nextElementSibling
    const end=pts.at(-1)
    if(cursor&&end){cursor.setAttribute('x',String(end[0]-12));cursor.setAttribute('y',String(end[1]-12))}
   }
   if(replayPins.current)p.replay?.pins.forEach(({world},i)=>{
    const el=replayPins.current?.children[i] as HTMLElement|undefined
    const [x,y]=engine.project(world.x,world.y,world.z)
    if(el)el.style.transform='translate('+x+'px,'+y+'px) translate(-50%,-100%)'
   })
   const doorHits=doorTargets.current
   doorHits.length=0
   const language=document.documentElement.lang==='en'?1:0
   for(const {door:d,top} of engine.native?.doors??[]){
    const [x,,z]=d.center
    const [sx,sy]=engine.project(x,top,z)
    if(sx<0||sy<0||sx>engine.size.x||sy>engine.size.y)continue
    let end=doorEnds.get(d)
    if(!end){
     const a=d.axis_deg*Math.PI/180,r=d.size[0]/2
     end=[x+r*Math.cos(a),z+r*Math.sin(a)]
     doorEnds.set(d,end)
    }
    const [u,v]=engine.project(end[0],top,end[1])
    const label=finishes[d.kind][language]
    const key=d.kind==='keyed'&&d.key_id?(p.keyNames.get(d.key_id)||d.key_id):''
    doorHits.push({sx,sy,w:Math.abs(u-sx)+5,h:Math.abs(v-sy)+5,anchor:{type:'door-frame',x,z,label:'',title:key?label+'\n'+key:label}})
   }
   if(import.meta.env.DEV&&window.northlineProbe)Object.assign(window.northlineProbe,{framesOnFloor:engine.native?.doors.length,doorHits:doorHits.map(h=>[h.sx,h.sy,h.anchor?.title])})
   hits.current=result.hits
   zoneRef.current.position(result.hits,engine.size.x,engine.size.y)
   if(opened.current)viewport.dispatchEvent(new Event('questmove'))
   if(import.meta.env.DEV&&window.northlineProbe)Object.assign(window.northlineProbe,{
    layerHits:result.hits.map(h=>[h.sx,h.sy,h.anchor?.type??h.group?.group,h.anchor?.title,h.ghost,h.anchor?.bid,h.anchor?.floor]),markers:result.hits.flatMap(h=>h.anchor?.uid?[{x:h.sx,y:h.sy,id:h.anchor.uid}]:[])
   })
   if(import.meta.env.DEV&&window.northlineProbe)Object.assign(window.northlineProbe,{bosses:result.hits.filter(h=>h.anchor?.type==='spawn-boss').length,locks:result.hits.filter(h=>h.anchor?.type==='lock').map(h=>h.anchor?.title),seasonal:result.hits.filter(h=>h.anchor?.type==='seasonal').map(h=>[h.sx,h.sy,h.anchor?.title]),transits:result.hits.filter(h=>h.anchor?.type==='transit').map(h=>[h.sx,h.sy,h.anchor?.title])})
   if(!hover.current?.anchor?.exit&&!hover.current?.anchor?.goal&&!hover.current?.anchor?.transit){hover.current=null;fx.current.hover=undefined}
   if(!hover.current&&tip.current&&!tip.current.hidden){tip.current.hidden=true;c.style.cursor=''}
   if(window.northlineProbe)top.dataset.highlight=String(layout.focus)
   if(window.northlineProbe){
    window.northlineProbe.camera={...v}
    const {calls,triangles}=engine.stats()
    const {clusterMs,points,clusters,level,revision}=layout
    const {splits,merges,pulses}=result
    window.northlineProbe.frames.push({calls,triangles,duration:performance.now()-start,clusterMs,points,clusters,level,revision,splits,merges,pulses})
    window.northlineProbe.exits=result.hits.flatMap(h=>h.anchor?.badge?[{x:h.sx,y:h.sy,badge:h.anchor.badge,title:h.anchor.title}]:[])
    const example=result.hits.find(h=>h.group&&h.group.count>1&&(h.alpha??1)>.9)
    const pinned=result.hits.find(h=>h.group?.pinned&&(h.alpha??1)>.75)
    top.dataset.stations=JSON.stringify(result.hits.filter(h=>h.anchor?.station).map(h=>[h.sx,h.sy,h.anchor?.station]))
    top.dataset.pinned=pinned?[pinned.sx,pinned.sy].join(','):''
    top.dataset.example=example?[example.sx,example.sy].join(','):''
   }
   if(perf?.running)perf.mark(3,rendered)
   if(moving||hasMotion(keys))invalidate()
   else if(result.moving)schedule()
   else if(result.nextBtr)btrTimer=window.setTimeout(result.drive?invalidate:schedule,result.nextBtr)
  }
  // HUD geometry only changes on resize, sidebar changes or mounting a panel.
  const viewport=c.parentElement!
  const readBlocks=()=>{
   const bounds=viewport.getBoundingClientRect()
   blocks=Array.from(viewport.querySelectorAll<HTMLElement>(':scope > :not([data-rail]),[data-window],[data-drawer]')).flatMap(item=>{
    if(!item.offsetWidth||item===tip.current||item.matches('.taskPeek,.goalMenu,.goalUndo,.lootCard,.areaCard,.replayPins,canvas,.qa-host'))return []
    const r=item.getBoundingClientRect()
    const left=r.left-bounds.left,top=r.top-bounds.top
    return [{left,top,right:left+item.offsetWidth,bottom:top+item.offsetHeight}]
   })
   invalidate()
  }
  const observer=new ResizeObserver(readBlocks)
  viewport.addEventListener('overlaylayout',readBlocks)
  const observePanels=()=>{
   observer.disconnect()
   for(const item of Array.from(viewport.children))if(item!==tip.current&&!item.matches('.taskPeek,.goalMenu,.goalUndo,.lootCard,.areaCard'))observer.observe(item)
  }
  const changes=new MutationObserver(observePanels)
  changes.observe(viewport,{childList:true})
  observePanels();invalidate()
  return ()=>{
   cancelPresentation?.()
   const keep=frame.current.binary!==binary&&frame.current.bundle.data.key===bundle.data.key&&props.mini===frame.current.mini
   if(keep)swap.current={pose:cameraFrame(v,engine.pivot()),slicer,paused:!!pause,aim:engine.qa.target.y,renderer:engine.renderer}
   clearTimeout(focusTimer);state.current=null
   unregisterFeedback()
   currentBoard.current=null
   motion.clear();reduced.removeEventListener('change',invalidate)
   window.removeEventListener('keydown',press);window.removeEventListener('keyup',release)
   window.removeEventListener('blur',stop);window.removeEventListener('pointerdown',stop,true)
   document.removeEventListener('focusin',stop);document.removeEventListener('visibilitychange',stop)
   clearTimeout(btrTimer);clearTimeout(timer.current);viewport.removeEventListener('overlaylayout',readBlocks);changes.disconnect();observer.disconnect();frames.dispose();engine.dispose(keep)
  }
 },[binary,props.mini])
 useEffect(()=>{
  const engine=currentBoard.current
  if(!engine)return
  if(engine.qa.data!==bundle.data){
   engine.qa.data=bundle.data
   engine.updateMarks(bundle.marks)
   hits.current=[];hover.current=null
  }
  let cancelled=false,unmount:(()=>void)|undefined
  if(!props.mini&&!props.replay)void import('./qa-panel').then(({mount})=>{
   if(!cancelled)unmount=mount(canvas.current!,engine,props.routeSlot,q=>{
    clearTimeout(timer.current);gesture.current={};frame.current.update(q)
   })
  })
  return ()=>{cancelled=true;unmount?.()}
 },[binary,bundle,props.mini,props.replay])
 useEffect(()=>wake.current(),[zones.plan,winter,view,labels,path,props.actor,props.history,props.hidden,props.loot,props.btr,tools.marks])
 function commit(){
  clearTimeout(timer.current)
  if(Object.keys(gesture.current).length)frame.current.update(gesture.current)
  gesture.current={}
 }
 function defer(){
  clearTimeout(timer.current);timer.current=window.setTimeout(commit,115);wake.current()
 }
 function end(){drag.current=null;commit()}
 function hit(e:MouseEvent,context=false){
  const covers=(t:Hit)=>coversMarker(t,e.offsetX,e.offsetY)
  if(context){
   const targets=hits.current.filter(covers)
   for(const test of [(a:NonNullable<Hit['anchor']>)=>!!a.uid,(a:NonNullable<Hit['anchor']>)=>!!a.station,(a:NonNullable<Hit['anchor']>)=>!!a.badge,(a:NonNullable<Hit['anchor']>)=>/^spawn-(pmc|scav)$/.test(a.type)]){
    const pick=targets.find(h=>h.anchor&&test(h.anchor))
    if(pick)return pick
   }
  }
  return hits.current.find(covers)??doorTargets.current.find(covers)??null
 }
 function marker(h:Hit){
  // Positions identify markers without exporting user-entered labels.
  const a=h.anchor
  return a?[a.type,a.x.toFixed(1),a.z.toFixed(1)].join(' '):'group'
 }
 function hint(h:Hit|null){
  if(!lootCard?.locked&&!props.mini){
   clearTimeout(leaveLoot.current)
   if(h?.group){
    if(hover.current!==h)setLootCard({group:h.group,x:h.sx,y:h.sy,tag:h.tag,locked:false})
   }else if(lootCard)leaveLoot.current=window.setTimeout(()=>{
    if(!canvas.current?.parentElement?.querySelector('.lootCard:hover'))setLootCard(undefined)
   },160)
  }
  if(hover.current===h)return
  if(h&&monitor?.running)monitor.event('hover',marker(h))
  zones.point(h)
  hover.current=h
  fx.current.hover=h?.anchor?.goal??h?.anchor??h?.group;fx.current.since=performance.now();repaint.current()
  const box=tip.current!
  box.hidden=!h||!!h.group||!!lootCard?.locked||!!(!props.mini&&h.anchor?.exit&&currentBoard.current?.native)
  canvas.current!.style.cursor=h?.anchor?.uid||h?.anchor?.exit||h?.anchor?.type==='transit'||h?.anchor?.type==='seasonal'?'pointer':h?'zoom-in':''
  if(!h||h.group)return
  const tag=h.tag??levelTag(h.anchor?.floor??1)
  const content=(describe(h,props.required,en)+(h.ghost?'\n'+(en?'Click to view ':'点击切换至 ')+tag:'')).split('\n').map(line=>uiText(line)).join('\n')
  box.classList.toggle('exitTip',!!h.anchor?.badge)
  const docs=h.anchor?.type==='seasonal'
  box.classList.toggle('docsTip',docs)
  if(docs){
   const [title,...items]=content.split('\n')
   const heading=document.createElement('strong')
   heading.textContent=title
   box.replaceChildren(heading,...items.map((text,i)=>{
    const line=document.createElement('div')
    line.textContent=text
    if(i<(h.anchor?.matched??0))line.className='docSelected'
    return line
   }))
  }else if(h.anchor?.badge){
   const lines=content.split('\n')
   box.replaceChildren(...lines.map((line,index)=>{
    const el=document.createElement(index%2?'span':'strong')
    el.textContent=line
    el.dataset.side=line.startsWith('PMC')?'pmc':line.startsWith('SCAV')?'scav':'shared'
    return el
   }))
  }else box.textContent=content
  const x=h.sx+330>canvas.current!.clientWidth?h.sx-320:h.sx+18
  placeCard(box,x,h.sy-16)
 }
 const measure=tools.marks.measure
 const pickFrame=useRef(0)
 useEffect(()=>()=>{cancelAnimationFrame(pickFrame.current);pickFrame.current=0},[measure?.start,measure?.fixed,props.replay])
 const picking=!!measure&&!measure.fixed&&!props.replay
 function ground(x:number,y:number){
  const c=canvas.current,b=currentBoard.current
  if(!c||!b)return
  const r=c.getBoundingClientRect()
  return pick(b,(x-r.left)/r.width,(y-r.top)/r.height)
 }
 function menuPin(x:number,y:number,at?:XYZ,note=''):Pin|undefined{
  const b=currentBoard.current
  if(!b)return
  const hit=ground(x,y)??(at&&ground(innerWidth/2,innerHeight/2))
  if(!hit)return
  const world=at??hit.world,pos=spawnLevel(b.sites,world)
  const id=Math.max(0,...tools.pins.map(p=>p.id))+1
  return {...hit,world,scene:{...world,x:-world.x},id,created:new Date().toISOString(),image:imageName(id),tag:'战术点',note,
   building:pos.bid??hit.building,hitFloor:pos.bid?pos.floor:hit.hitFloor}
 }
 useEffect(()=>{
  if(!measure||props.replay)return
  const cancel=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!document.querySelector('dialog[open]')){e.preventDefault();e.stopImmediatePropagation();tools.patch({measure:undefined})}}
  window.addEventListener('keydown',cancel,true)
  return()=>window.removeEventListener('keydown',cancel,true)
 },[measure,props.replay])
 useEffect(()=>{
  const p=tools.focus
  if(!p||props.replay)return
  const pos=spawnLevel(currentBoard.current?.sites??[],p)
  flight.current=performance.now()+360;fx.current.pulse={x:p.x,z:p.z,t:flight.current}
  update({x:p.x,z:p.z,range:54,mode:'D',follow:false,floor:0,door:undefined,replayCuts:pos.bid?[[pos.bid,pos.floor]]:undefined,exterior:pos.bid?undefined:performance.now()})
  tools.fly(undefined)
 },[tools.focus])
 const toggleLabel=indoors?(en?'Show exteriors only':'仅看外立面'):(en?'Show interiors':'显示室内')
 const buildingToggle=!view.follow&&!props.replay&&<button className="indoorSwitch" title={toggleLabel} aria-label={toggleLabel} aria-pressed={indoors} onClick={()=>changeInterior(!indoors)}><Building2 size={17}/></button>
 const resetFloors=<button className="resetFloors" onClick={()=>{
  floors.clear(scene);changeInterior(true);if(view.mode!=='D')props.globalCut(0)
 }}>{en?'Reset floors':'重置楼层'}</button>
 const floorRail=<>
 {!props.mini&&!props.replay&&!view.follow&&(hasGround||props.underground)&&(!panel||!site)&&<div className="localFloors" data-global="true">
  {buildingToggle}
  <strong>{en?'Map view':'全图视角'}</strong>
  <div>{hasGround&&<button aria-pressed={indoors&&view.mode==='A'&&view.floor===1} onClick={()=>{changeInterior(true);props.globalCut(1)}}>{en?'All 1F':'全图 1F'}</button>}
   {props.underground&&<button id="global-underground" aria-pressed={indoors&&view.mode==='A'&&view.floor<0} onClick={()=>{changeInterior(true);props.globalCut(-1)}}>{en?'Underground':'全图地下'}</button>}
   <button aria-pressed={!indoors||view.mode==='D'&&!ctrl?.cuts.size} onClick={()=>props.globalCut(0)}>{en?'Exterior':'全景'}</button></div>
  {resetFloors}
 </div>}
 {!props.mini&&panel&&site&&ctrl&&<div className="localFloors" data-deck={!!deckTitle(bundle.data.key,1,en)} data-count={ctrl.cuts.size}>
  {buildingToggle}
  {view.follow&&ctrl.auto.size>1?<label className="buildingPicker">
   <span>{buildingTitle(site,en)}</span><ChevronDown size={13} aria-hidden="true"/>
   <select aria-label={en?'Building':'建筑'} value={site.id} onChange={e=>{ctrl.preferred=Number(e.target.value);wake.current()}}>{ctrl.sites.filter(s=>ctrl.auto.has(s.id)).map(s=><option value={s.id} key={s.id}>{buildingTitle(s,en)}</option>)}</select>
  </label>:<strong>{buildingTitle(site,en)}</strong>}
  {view.follow&&<small>{ctrl.manual.size?(en?'Manual':'手动'):ctrl.auto.size>1?(en?`Following (${ctrl.auto.size})`:`跟随 ${ctrl.auto.size} 栋`):(en?'Following':'自动跟随')}</small>}
  <div>{view.follow&&undergroundOnly(site)&&<button aria-pressed={!ctrl.cuts.has(site.id)} onClick={()=>{ctrl.surface();wake.current()}}>{en?'Surface':'地面'}</button>}
   {site.levels.filter(l=>view.follow||props.replay||!l.openApron&&!l.connector).reverse().map(l=><button key={l.ordinal} aria-pressed={ctrl.cuts.get(site.id)===l.ordinal} onClick={()=>{
    if(view.follow||props.replay)ctrl.choose(l.ordinal)
    else floors.choose(scene,site,l.ordinal)
    wake.current()
   }}>{l.subsurface?'B'+(-l.ordinal):l.ordinal===1.5?(en?'M':'夹层'):l.label}{deckTitle(bundle.data.key,l.ordinal,en)&&<span>{deckTitle(bundle.data.key,l.ordinal,en)}</span>}</button>)}
  </div>
  {view.follow?ctrl.manual.size>0&&<button onClick={restore}>{en?'Resume auto':'恢复自动'}</button>:!props.replay&&resetFloors}
 </div>}
 </>
 return <>
 {spot&&!props.replay&&<SpotMenu s={spot} tools={tools} en={en} close={()=>showSpot(undefined)} calibrate={props.calibrate} update={update} cut={!!ctrl?.cuts.size||view.mode==='A'&&view.floor!==0}/>}
 {picking&&<div className="measureHint">{en?'Left click to finish  /  Right click or Esc to cancel':'左键定终点 / 右键或 Esc 取消'}</div>}
 {!props.replay&&tools.undo&&<div className="goalUndo" role="status">{tools.undo.label}<button onClick={()=>{tools.undo?.run();tools.offer(undefined)}}>{en?'Undo':'撤销'}</button></div>}
 {props.replay&&<svg className="replayPath" width="100%" height="100%" aria-hidden="true"><polyline ref={replayTrack} fill="none" stroke="#99e4ce" strokeWidth="2.5" strokeDasharray="7 4" strokeLinejoin="round"/>{props.history.length>0&&<image href="./tarkov-icons/player-position.png" width="24" height="24"/>}</svg>}
 {props.replay&&<div className="replayPins" ref={replayPins}>{props.replay.pins.map(p=><b key={p.id} style={{background:p.color}}>#{p.id}</b>)}</div>}
 {menu&&<ObjectiveMenu key={menu.x+'/'+menu.y} menu={menu} tools={tools} report={a=>{
  const p=menuPin(menu.x,menu.y,a.point,a.name+' / '+(description(a.id,en)??''))
  if(p)openFeedback(p);else openFeedback()
 }} q={props.quests} en={en} close={showMenu} done={action=>{
  props.quests.toggleGoal(action.id,action.task);setUndo(action)
 }}/>}
 {undo&&<UndoGoal action={undo} q={props.quests} en={en} close={setUndo}/>}
 <canvas ref={canvas} aria-label={uiText("三维战术地图")}
  onContextMenu={e=>{if(handled.current||moved.current)e.preventDefault();handled.current=false}}
  onPointerDown={e=>{
   if(props.mini||(e.button!==0&&e.button!==2))return
   inspect(undefined)
   handled.current=false
   if(e.isTrusted)e.currentTarget.setPointerCapture(e.pointerId)
   moved.current=false
   drag.current={rotate:e.button===2,startYaw:view.follow?props.actor?.yaw??view.yaw:view.yaw,u:e.clientX,v:e.clientY,x:view.follow&&props.actor?props.actor.x:view.x,z:view.follow&&props.actor?props.actor.z:view.z}
  }}
  onPointerUp={e=>{
   const d=drag.current
   if(e.button===2&&d?.rotate&&!moved.current&&shortPress(e.clientX-d.u,e.clientY-d.v)&&!props.replay){
    const x=e.clientX,y=e.clientY,a=hit(e.nativeEvent,true)?.anchor
    handled.current=true;hint(null)
    const items=taskChoices(taskPoints(a),props.quests.log,taskName)
    const pinId=document.elementFromPoint(d.u,d.v)?.closest<HTMLElement>('[data-temporary]')?.dataset.temporary
    const temp=pinId&&tools.pins.find(p=>p.id===Number(pinId))
    if(measure)tools.patch({measure:undefined})
    else if(temp)showSpot({x,y,temp,pin:temp,kind:"pin"})
    else if(items.length)showMenu({items,x,y})
    else{
     const relevant=a&&(a.badge||a.station||/^spawn-(pmc|scav)$/.test(a.type))
     const at=relevant&&a?{x:a.x,y:a.y??currentBoard.current!.surfaceY(1,a.x,a.z),z:a.z}:undefined
     const pin=menuPin(x,y,at,relevant?a?.title:'')
     if(pin)showSpot({x,y,pin,station:a?.station,reserved:props.btr?.data.reserved,kind:relevant?a!.type:'ground'})
    }
   }
   end()
  }} onPointerCancel={end} onPointerLeave={()=>hint(null)}
  onPointerMove={e=>{
   if(props.mini)return
   const d=drag.current
   if(picking&&!e.buttons){
    const {clientX,clientY}=e
    cancelAnimationFrame(pickFrame.current)
    pickFrame.current=requestAnimationFrame(()=>{
     const end=ground(clientX,clientY)?.world
     if(end)tools.patch({measure:{...measure,end}})
    })
    return
   }
   if(!d||!e.buttons){hint(hit(e.nativeEvent));return}
   if(Math.hypot(e.clientX-d.u,e.clientY-d.v)<(d.rotate?4:2)&&!moved.current)return
   moved.current=true;hint(null)
   if(d.rotate){
    Object.assign(gesture.current,{x:d.x,z:d.z,yaw:dragYaw(d.startYaw,e.clientX-d.u),follow:false})
    wake.current()
    return
   }
   const k=(gesture.current.range??view.range)/height.current,u=(e.clientX-d.u)*k,v=(e.clientY-d.v)*k
   const yaw=view.follow?props.actor?.yaw??view.yaw:view.yaw
   const delta=shift(yaw,view.pitch,-u,v)
   Object.assign(gesture.current,{x:d.x+delta.x,z:d.z+delta.z,yaw,follow:false})
   wake.current()
  }}
  onWheel={e=>{
   if(e.altKey&&!props.mini&&ctrl?.active){step(e.deltaY<0?1:-1);return}
   if(e.shiftKey&&!props.mini)gesture.current.pitch=clamp((gesture.current.pitch??view.pitch)-(e.deltaY||e.deltaX)*.055,22,89)
   else gesture.current.range=clamp((gesture.current.range??view.range)*Math.exp(e.deltaY*.001),18,2400)
   defer()
  }}
  onClick={e=>{
   if(props.mini||moved.current)return
   if(picking){const end=ground(e.clientX,e.clientY)?.world;if(end)tools.patch({measure:{...measure,end,fixed:true}});return}
   const h=hit(e.nativeEvent)
   if(h&&monitor?.running)monitor.event('select',marker(h))
   zones.select(h)
   if(h?.group){clearTimeout(leaveLoot.current);setLootCard({group:h.group,x:h.sx,y:h.sy,tag:h.tag,locked:true})}
   const dest=h?.anchor??h?.group?.points[0]
   if(!props.replay&&h&&dest&&!h.anchor?.members){
    if(h.ghost&&dest.bid&&dest.floor){
     flight.current=performance.now()+360
     fx.current.pulse={x:dest.x,z:dest.z,t:performance.now()}
     update({x:dest.x,z:dest.z,follow:false,range:Math.min(54,view.range),mode:'D',floor:0,replayCuts:[[dest.bid,dest.floor]],door:undefined})
     if(!h.anchor?.uid)return
    }else if(!dest.bid&&dest.type!=='site'&&(view.floor<0||(ctrl?.cuts.get(site?.id??0)??0)<0)){
     update({mode:'D',floor:0,exterior:performance.now(),replayCuts:undefined,follow:false})
     if(!h.anchor?.uid&&!h.anchor?.station)return
    }
   }
   if(h?.anchor?.uid&&(h.anchor.type==='task'||h.anchor.type==='highlight')){
    const points=taskPoints(h.anchor)
    if(props.replay){hint(h);return}
    if(points.length){
     hint(null)
     inspect({points,x:h.sx,y:h.sy,half:h.w})
     return
    }
   }
   if(h?.anchor?.exit&&currentBoard.current?.native){hint(h);return}
   if(h?.anchor?.type==='door-frame'||h?.anchor?.type==='transit'||h?.anchor?.type==='seasonal'){hint(h);return}
   if(h?.anchor?.station){props.station(h.anchor.station);return}
   if(h?.group&&h.group.points.length===1)return
   const target=h?.group??h?.anchor
   if(h?.anchor?.type==='site'&&clickSite.current(0,0,h.anchor)){
    update({x:h.anchor.x,z:h.anchor.z,range:Math.min(92,view.range)})
    return
   }
   if(h?.anchor?.type.startsWith('spawn-')&&h.anchor.bid&&h.anchor.floor){
    const a=h.anchor
    // replayCuts resets and locks atomically. Clearing here unmounts a same-floor panel.
    update({x:a.x,z:a.z,follow:false,range:54,mode:'D',floor:0,replayCuts:[[h.anchor.bid,h.anchor.floor]],door:undefined})
    return
   }
   if(target){restore();update({x:target.x,z:target.z,range:h?.group?Math.max(18,view.range*.42):92,follow:false,floor:0,mode:'D'})}
   else if(!e.shiftKey){const r=e.currentTarget.getBoundingClientRect();clickSite.current((e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height)}
  }}
  />
 <canvas ref={layer} className="drawLayer" aria-hidden="true"/>
 {!props.mini&&<div className="mapBearing">{props.cameraControls}
  <output title={en?'Map center / View range':'地图中心 / 视距'}>
   <span>{props.actor?(en?'Player':'玩家'):(en?'Center':'中心')}</span>
   X {(props.actor??view).x.toFixed(1)}　Z {(props.actor??view).z.toFixed(1)}
   <b ref={scale}/>
  </output>
  <button type="button" id="north" title={uiText('指北归零')} aria-label={uiText('指北归零')}
   onClick={()=>update({yaw:Math.PI,follow:false,...(view.follow&&props.actor?{x:props.actor.x,z:props.actor.z}:{})})}>
   <span ref={compass}><b>N</b><svg width="18" height="26" viewBox="0 0 18 26" aria-hidden="true">
    <path d="M9 0 17 16 9 12 1 16Z" fill="currentColor"/><path d="M9 26 16 17 9 14 2 17Z" fill="#827967"/>
   </svg></span>
 </button></div>}
 {props.replay?floorRail:!props.mini&&<OverlayWindow id="map-nav" label={en?'Map & floors':'地图与楼层'} extra={floorRail}>{props.navigation}</OverlayWindow>}
 <Presence exit={120}>{!props.replay&&peek&&!props.hidden&&!props.mini&&<TaskPeek key={peek.points.map(p=>p.uid).join('/')} quests={props.quests} placement={peek} anchor={anchor}
  close={()=>inspect(undefined)} locate={p=>{
   const target=spawnLevel(currentBoard.current?.sites??[],p)
   update({x:p.x,z:p.z,range:Math.min(peek.points.length>1?24:54,view.range),follow:false,door:undefined,
    mode:target.bid?'D':'A',floor:target.bid?0:p.floor,replayCuts:target.bid?[[target.bid,target.floor]]:undefined})
  }}/>}</Presence>
 {lootCard&&<LootCard selection={lootCard} entries={props.lootEntries} notes={props.taskNotes} en={en} close={()=>setLootCard(undefined)}/>}
 {zones.details}
 {reactStart!==undefined&&<Commit start={reactStart}/>}
 <div className="lootTip" ref={tip} role="tooltip" hidden/>
 </>
}
