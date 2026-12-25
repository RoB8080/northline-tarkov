import {useUpdates} from './Updates'
import {radarCamera,clampRange} from './radar'
import {screenshotInterval,locationDefault,sameCoordinates} from './desktop-feed'
import {useOverlay,OverlaySettings,FloatingControls,type Hud} from './WindowHud'
import {Paths} from './Paths'
import type {Clock} from './raid-clock'
import {BtrPanel,useBtr} from './BtrPanel'
import {RaidClock,RaidProvider,useRaidClock} from './RaidClock'
import {loadIcons} from './sprites'
import {LegendIcon} from './LegendIcon'
import {LootFilters,useLoot} from './LootFilters'
import {useState,useEffect,useMemo,useRef} from 'react'
import {createRoot} from 'react-dom/client'
import {Map as MapIcon,Settings,UserRound,NotebookTabs,PanelRight,PanelLeft,Crosshair,Compass,Layers3,Search,ScanLine,RefreshCw,Route,ChevronRight,Eye,Check,LocateFixed,MousePointer2,Flag,Radio} from 'lucide-react'
import {Button} from './components/ui/button'
import {Switch} from '@base-ui/react/switch'
import {Tasks} from './Tasks'
import {MapCanvas,type View} from './MapCanvas'
import {selected,refresh} from './atlas'
import {appendTrail,observation} from './trail'
import {floorName,model} from './model'
import type {Actor,Bundle,MapEntry,Position,Reply,Result,State,Log,Status,Task,Goal,Fix,Message} from './types'
import './style.css'
import {ProfilePage} from './ProfilePage'
import {identity,scope,profileKey,loadProfile,type Game,type Side} from './profile'
import {useMirror,publish,floating} from './mirror'
import './console.css'
const emptyLog:Log={active:[],done:[],objectives:[],at:''}
const names:Record<string,string>={customs:'海关',woods:'森林',factory:'工厂','night-factory':'夜间工厂','ground-zero':'中心区','ground-zero-21':'中心区 21+',shoreline:'海岸线',interchange:'立交桥',reserve:'储备站',lighthouse:'灯塔','the-lab':'实验室','streets-of-tarkov':'塔科夫街区','the-labyrinth':'迷宫',terminal:'终点站'}
async function file<T>(key:string):Promise<T>{
 const r=await fetch('./maps/'+key+'.json',{cache:'no-store'})
 if(!r.ok)throw Error(key+' 数据未同步')
 return r.json()
}
type Shell={core:{invoke:<T>(cmd:string,p?:object)=>Promise<T>}}
const shell=(window as Window&{__TAURI__?:Shell}).__TAURI__
async function readLog(){
 return shell?shell.core.invoke<Log>('mission_progress').catch(()=>file<Log>('progress')):file<Log>('progress')
}
function load(storage:string):State{
 try{const s=JSON.parse(localStorage.getItem(storage)||'null');if(s?.tasks&&Array.isArray(s.skip))return s}catch{}
 return {tasks:{},skip:[]}
}
type Pack={bundle:Bundle;binary:ArrayBuffer}
type Initial={entries:MapEntry[];tasks:Task[];initial:Log}
declare const __PRODUCT_NAME__:string
function App(props:Initial){
 const [game,set]=useState<Game>(()=>localStorage.getItem('northline.game')==='PvP'?'PvP':'PvE')
 const [page,setPage]=useState('map')
 return <RaidProvider key={game} shell={shell} game={game}><Session key={game} {...props} {...{page,setPage,game}} chooseGame={g=>{localStorage.setItem('northline.game',g);set(g)}}/></RaidProvider>
}
function Session({entries,tasks:catalog,initial,page,setPage,game,chooseGame}:Initial&{page:string;setPage:(p:string)=>void;game:Game;chooseGame:(g:Game)=>void}){
 const mirror=useMirror()
 const storage='northline.'+game.toLowerCase()+'.v1'
 const [profile,config]=useState(()=>loadProfile(game))
 const hud=useOverlay(shell?.core)
 const [left,dock]=useState(localStorage.getItem('northline.dock')==='left')
 const updates=useUpdates(floating?undefined:shell?.core)
 const mapVisible=page==='map'||floating
 const [selectedMap,choose]=useState(entries[0].key),[localState,setState]=useState(()=>load(storage)),[localLog,setLog]=useState(game==='PvE'?initial:emptyLog)
 const state=mirror?.state??localState,log=mirror?.log??localLog
 const info=useMemo(()=>identity(catalog,log,profile.side),[catalog,log,profile.side])
 const side=mirror?.side??info.side
 const tasks=useMemo(()=>scope(catalog,side),[catalog,side])
 const sync=async()=>{
  if(game!=='PvE')throw Error('未接入 PvP 进度')
  const next=await readLog();setLog(next);note('日志已刷新')
 }
 const [pack,setPack]=useState<Pack>(),[error,fail]=useState('')
 const [listening,listen]=useState(locationDefault(!!shell)),[pointSample,setFix]=useState<{raid:string;point:Position;capturedAt?:number}>()
 const live=mirror?.live??listening,sample=mirror?.sample??pointSample
 const [target,focus]=useState<{map:string;uid:string}>()
 const clock=useRaidClock()
 const session=clock?.id
 const key=floating&&clock&&!sameCoordinates(clock.raidMapId,selectedMap)&&entries.some(e=>e.key===clock.raidMapId)?clock.raidMapId:mirror?.map??selectedMap
 const fix=live&&sameCoordinates(clock?.raidMapId,key)&&sample?.raid===session?sample?.point:undefined
 const [message,note]=useState('')
 useEffect(()=>{if(!floating)localStorage.setItem(storage,JSON.stringify(state))},[state])
 useEffect(()=>{
  if(floating||game!=='PvE')return
  const sync=async()=>{try{const next=await readLog();setLog(last=>refresh(last,next))}catch{note('日志暂不可用，保留上次进度')}}
  const timer=setInterval(sync,15000)
  return ()=>clearInterval(timer)
 },[])
 useEffect(()=>{
  if(floating||!live||!shell)return
  let busy=false,stopped=false
  const readPosition=async()=>{
   if(busy)return
   busy=true
   try{
    const r=await shell.core.invoke<{mapId?:string;scene:string;position:number[]|null;phase:string;session:string;capturedAt?:number}>('observe')
    if(stopped)return
    if(r.position?.length!==4||!r.position.every(Number.isFinite)||r.phase!=='战局中'){
     note(r.phase==='战局中'?'等待坐标':'');setFix(undefined);return
    }
    if(r.mapId&&entries.some(m=>m.scene===r.scene&&m.key!==r.mapId)){setFix(undefined);note('地图版本不一致');return}
    const [x,y,z,yaw]=r.position
    const raid=r.scene.toLowerCase().replace(/(?:_preset)?\.bundle$/,'')+'@'+Date.parse(r.session.replace(' ','T'))
    setFix(prev=>prev?.raid===raid&&prev.capturedAt===r.capturedAt&&prev.point.x===x&&prev.point.y===y&&prev.point.z===z&&prev.point.yaw===yaw
     ?prev:{raid,capturedAt:r.capturedAt,point:{x,y,z,yaw}})
    note('本地坐标')
   }catch{if(!stopped){setFix(undefined);note('未取得本地坐标')}}finally{busy=false}
  }
  void readPosition()
  const timer=setInterval(readPosition,screenshotInterval)
  return ()=>{stopped=true;clearInterval(timer)}
 },[live,session])
 useEffect(()=>{
  let stale=false
  fail('');setPack(undefined)
  Promise.all([file<Bundle>(key),fetch('./maps/'+key+'.bin').then(async r=>{
    if(!r.ok)throw Error('白模未生成')
    const bytes=await r.arrayBuffer(),magic=new Uint8Array(bytes,0,2)
    if(magic[0]!==31||magic[1]!==139)return bytes
    return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  })])
   .then(([bundle,binary])=>{if(!stale)setPack({bundle,binary})}).catch(e=>{if(!stale)fail(String(e))})
  return ()=>{stale=true}
 },[key])
 const get=(id:string):Status=>log.done.includes(id)?'done':state.tasks[id]??(log.active.includes(id)?'active':'pending')
 const change=(id:string,s:Status)=>setState(prev=>({...prev,tasks:{...prev.tasks,[id]:s},skip:prev.skip.filter(k=>!k.startsWith(id+'/'))}))
 function open(k:string,uid=''){focus(uid?{map:k,uid}:undefined);choose(k);setPage('map')}
 return <>
 {shell&&<FloatingControls hud={hud} capturedAt={fix?sample?.capturedAt:undefined}/>}
 <header className="flex items-center">
 <div className="brand">
  <span className="wordmark" role="img" aria-label={__PRODUCT_NAME__}>
   {/^n/i.test(__PRODUCT_NAME__)?<><svg aria-hidden="true" viewBox="70.2 60 115.6 136" fill="none">
    <polygon points="70.2,196 70.2,60 97.7,60 185.8,196 158.3,196 97.7,101 97.7,196" fill="currentColor"/>
    <polygon points="158.3,60 185.8,60 185.8,174 158.3,133" fill="#F2EFE9"/>
   </svg><span>{__PRODUCT_NAME__.slice(1).toUpperCase()}</span></>:__PRODUCT_NAME__.toUpperCase()}
  </span>
  <small>FIELD OPERATIONS</small>
 </div>
 {!floating&&<nav>{['map','tasks','profile','settings'].map((k,i)=>{
  const Icon=[MapIcon,NotebookTabs,UserRound,Settings][i]
  return <Button key={k} id={k+'-tab'} aria-pressed={page===k} onClick={()=>setPage(k)}><Icon/>{['战术地图','任务日志','角色与进度','设置'][i]}</Button>
 })}</nav>}
 <div className="right">{hud.mini&&!clock&&<span className="raidClock idleTimer">--:--</span>}<RaidClock names={names} go={entries.some(e=>e.key===clock?.raidMapId)?open:undefined}/><span className="pve">{game}</span><span className="status">{side}</span>{message&&<span role="status" className="mapNotice">{message}</span>}

</div>
 </header>
 {page==='profile'&&<ProfilePage game={game} choose={chooseGame} value={profile} save={v=>{config(v);localStorage.setItem(profileKey(game),JSON.stringify(v))}} identity={info} log={log} sync={sync}/>}
 {page==='settings'&&<Paths updates={updates} hud={hud} invoke={shell?.core.invoke} reset={()=>{setFix(undefined);note('路径已更新')}}/>}
 {!floating&&<Tasks key={side} {...{tasks,names,get,change,log,open,maps:entries.map(m=>m.key),hidden:page!=='tasks',sync,levels:profile,side}}/>}
 <main hidden={!mapVisible} className={'atlas '+(left?'left':'')}>
 {pack&&pack.bundle.data.key===key?<MapPage dockControl={!floating&&(<Button id="dock" title="切换停靠位置" onClick={()=>{localStorage.setItem('northline.dock',left?'right':'left');dock(!left)}}>{left?<PanelRight/>:<PanelLeft/>}</Button>)} key={key} hud={hud} side={side} sample={sample} pve={game==='PvE'} {...{pack,entries,tasks,get,change,log,state,setState,open,hidden:!mapVisible,live,fix,target,session,clock}}
  toggle={()=>{listen(!live);setFix(undefined);note(live?'':'等待坐标')}}
  apply={async()=>{
   if(game!=='PvE')return
   try{
    const next=await readLog();setLog(last=>refresh(last,next))
    const ids=new Set(tasks.filter(t=>t.maps.includes(key)).map(t=>t.id))
    setState(prev=>({tasks:Object.fromEntries(Object.entries(prev.tasks).filter(([k])=>!ids.has(k))),skip:prev.skip.filter(k=>!ids.has(k.split('/')[0]))}))
    note('已应用本图日志')
   }catch{note('日志读取失败，保留本机配置')}
  }}/> : <div className="pad">{error||'载入地形…'}</div>}
 </main></>
}

type Props={dockControl:React.ReactNode;side:Side;pve:boolean;sample?:{raid:string;point:Position;capturedAt?:number};hud:Hud;clock:Clock|null;target?:{map:string;uid:string};session?:string;pack:Pack;entries:MapEntry[];tasks:Task[];get:(id:string)=>Status;change:(id:string,s:Status)=>void;log:Log;state:State;setState:React.Dispatch<React.SetStateAction<State>>;open:(k:string)=>void;hidden:boolean;apply:()=>void;live:boolean;toggle:()=>void;fix?:Position}
function MapPage({dockControl,side,sample,pve,hud,clock,target,session,pack,entries,tasks,get,change,log,state,setState,open,hidden,apply,live,toggle,fix}:Props){
 const {mini}=hud
 const mirror=useMirror()
 const {bundle,binary}=pack,{data,marks}=bundle,key=data.key
 const btr=useBtr(bundle.btr,clock?.raidMapId===key?clock:null)
 const loot=useLoot(key,tasks,log,get)
 const [[a,b],[c,d]]=data.bounds
 const home=key==='the-labyrinth'?{x:0,z:26,range:116,pitch:62,yaw:Math.PI,follow:false}:key==='the-lab'?{x:-180,z:-312,range:276,pitch:58,yaw:Math.PI,follow:false}:{x:(a+c)/2,z:(b+d)/2+Math.abs(b-d)*.135,range:Math.max(Math.abs(c-a)*.9,Math.abs(d-b)*1.1),pitch:45,yaw:Math.PI,follow:false}
 const [view,setView]=useState<View>({...home,mode:'C',floor:0,trail:true,pois:['pmc','scav','shared','unknown']})
 const update=(q:Partial<View>)=>setView(v=>({...v,...q}))
 const exits=useMemo(()=>bundle.pois.flatMap(p=>p.type==='extract'?[p]:[]),[bundle])
 const sides=useMemo(()=>(['pmc','scav','shared','unknown'] as const).map(key=>({
  key,count:exits.filter(p=>p.exits?.some(e=>(e.faction||'unknown')===key)).length
 })).filter(s=>s.key!=='unknown'||s.count),[exits])
 const showPoi=(k:string)=>setView(v=>({...v,pois:v.pois.includes(k)?v.pois.filter(p=>p!==k):[...v.pois,k]}))
 const [localRouting,plan]=useState(false)
 const routing=!data.raster&&(mirror?.routing??localRouting)
 const [localPin,focusPin]=useState<Goal>()
 const pin=mirror?mirror.map===key?mirror.pin:undefined:localPin
 const [search,query]=useState(''),[all,browse]=useState(false),[expand,reveal]=useState('')
 const pos=fix
 const geo=useMemo(()=>model(data),[data])
 const actor=useMemo(()=>pos?observation(geo,pos):null,[geo,pos])
 // Keep the full-size camera untouched while a known player is framed in the radar.
 const {camera,cut,zoom,dock}=hud.state
 useEffect(()=>{publish({map:key,side,state,log,clock,sample,live,filter:loot.filter,pois:view.pois,trail:view.trail,routing,pin})},[key,side,state,log,clock,sample,live,loot.filter,view.pois,view.trail,routing,pin])
 const radar=useMemo(()=>{
   const shared=mirror?{...view,pois:mirror.pois,trail:mirror.trail}:view
   return mini?{...shared,...radarCamera({camera,cut,zoom,dock},home,actor)}:shared
 },
   [view,mirror,mini,actor,camera,cut,zoom,dock,home.x,home.z])
 const north=()=>update({follow:false,yaw:Math.PI,pitch:45})
 function miniZoom(p:Partial<View>){
  if(p.range!==undefined)void hud.save({...hud.state,zoom:clampRange(p.range)}).catch(e=>hud.note(String(e)))
 }
 const [route,result]=useState<Result>(),[history,trail]=useState<Actor[]>([]),[warning,warn]=useState(''),[busy,loading]=useState(true)
 const worker=useRef<Worker|null>(null),counter=useRef(0),sent=useRef(false)
 const goals=useMemo(()=>selected(marks,log,state).filter(g=>tasks.some(t=>t.id===g.task)),[marks,log,state,tasks])
 useEffect(()=>{
  const w=new Worker(new URL('./route.worker.ts',import.meta.url),{type:'module'})
  worker.current=w
  w.onmessage=({data:r}:MessageEvent<Reply>)=>{
   if(counter.current!==r.seq)return
   loading(false);result(r.result);warn(r.error||'')
  }
  w.onerror=e=>{warn(e.message);loading(false)}
  return ()=>w.terminate()
 },[])
 useEffect(()=>{trail([])},[live,session])
 useEffect(()=>{if(actor)trail(t=>appendTrail(t,actor))},[actor])
 useEffect(()=>{
  const seq=++counter.current
  if(!pos||!routing){result(undefined);loading(false);return}
  result(undefined);loading(true)
  worker.current?.postMessage({bundle:sent.current?undefined:bundle,goals,position:pos,seq} satisfies Message)
  sent.current=true
 },[goals,pos,routing])
 const local=tasks.filter(t=>t.maps.includes(key))
 const hasPins=new Set(marks.map(p=>p.task))
 const filtered=local.filter(t=>search?(t.name+t.trader+t.id).toLowerCase().includes(search.toLowerCase()):all||(hasPins.has(t.id)&&get(t.id)==='active')).sort((a,b)=>Number(hasPins.has(b.id))-Number(hasPins.has(a.id)))
 const leg=route?.direct.legs[0],next=leg&&route?.stops[leg.to] as (Fix&Goal)|undefined
 const point=(p:Position)=>{focusPin('uid' in p?p as Goal:undefined);update({x:p.x,z:p.z,range:85,follow:false,floor:p.floor||0})}
 useEffect(()=>{
  if(target?.map!==key)return
  const p=marks.find(g=>g.uid===target.uid)
  if(p)point(p)
 },[target,key,marks])
 const floors=[...new Set([1,...(data.raster?.floors??[]),...data.features.map(f=>f.level).filter(Boolean)])].sort((a,b)=>b-a)
 const skip=(uid:string)=>setState(s=>({...s,skip:s.skip.includes(uid)?s.skip.filter(x=>x!==uid):[...s.skip,uid]}))
 const turn=leg?.edges.find(e=>e.kind==='bridge'||e.kind==='stairs')
 return <>
 <div className="viewport">
 {routing&&next&&leg&&<div className="miniGoal"><strong>{next.name}</strong><b>{Math.round(leg.meters)} m</b></div>}
 <MapCanvas mini={mini} btr={btr.layer} station={btr.choose} loot={loot.matches} required={loot.required} {...{routing,bundle,binary,view:radar,update:mini?miniZoom:update,goals,route,pin,actor,history,hidden}}/>
 <div className="mapname"><small>{key.toUpperCase()}</small><h1>{names[key]||key}</h1></div>
 <div className="tool"><Button title="显示全图" onClick={()=>{focusPin(undefined);update(home)}}><ScanLine/></Button><Button title="回到玩家" disabled={!actor} onClick={()=>actor&&point(actor)}><LocateFixed/></Button>
 {shell&&<Button id="local-position" aria-pressed={live} onClick={toggle}><Radio/> 本地坐标</Button>}
 <Button disabled={!!data.raster} title={data.raster?"瓦片底图缺少可通行边界":undefined} id="plan" onClick={()=>plan(!routing)} aria-pressed={routing}><Route/>{routing?'收起路线':'规划路线'}</Button>{dockControl}</div>
 <div className="levels">{[0,...floors].map(f=><Button key={f} aria-pressed={view.floor===f} onClick={()=>update({floor:f})}>{f?(key==='shoreline'&&f>=4?(f===4?'屋顶':'高屋面'):key==='reserve'&&f===5?'平台':floorName(f)):'自动'}</Button>)}</div>
 {pin&&<div className="inspect"><Button onClick={()=>focusPin(undefined)} aria-label="关闭目标详情">×</Button><small>{pin.place}　{floorName(pin.floor)}{pin.candidate?'　候选':''}</small><h2>{pin.name}</h2>
 {pin.keys.length||pin.nearby.length?<p>{pin.keys.length?'需要 '+pin.keys.join('、'):'附近锁房 '+pin.nearby.join('、')}</p>:null}
 <small>X {pin.x.toFixed(1)}　Y {pin.y.toFixed(1)}　Z {pin.z.toFixed(1)}</small></div>}
 {routing?<div className="navbox">
 <div className="flex items-center gap-2"><Route/> <small>下一目标　 /　 {goals.length} 个位置</small><strong id="distance">{busy?'…':leg?Math.round(leg.meters)+' m':'—'}</strong></div>
 <h2>{warning||(!pos?'等待位置':next?.name||(busy?'计算中':goals.length?'暂无可达目标':'未选择任务'))}</h2>
 <p>{next&&next.place+'　'+floorName(next.floor)}　{turn?.kind==='bridge'?'经海关大桥':turn?'经楼梯换层':''}</p>
 {pos&&<div className="metrics">全程 {Math.round(route?.direct.meters||0)} m <small>{route&&!route.exact?'近似排序 ':''}{busy?'更新中':route?.blocked.length?'部分未连通':''}</small></div>}
 </div>:<div className="navbox summary"><h2>{new Set(goals.map(g=>g.task)).size} 个任务　{goals.length} 个位置</h2></div>}
 {actor&&<div className="readout"><span><MousePointer2/> 本地坐标　{floorName(actor.floor)}</span>
 <div>X {actor?.x.toFixed(1)}　 Z {actor?.z.toFixed(1)}</div>
 <small>{routing&&route?.stops[0]?'吸附 '+route.stops[0].snap.toFixed(1)+' m　 ':''}航向 {Math.round(((pos?.yaw||0)*180/Math.PI+360)%360)}°</small></div>}
 <div className="mapfoot">{data.raster?'Tarkov.dev':data.author+' / tarkov.dev　 CC BY-NC-SA 4.0'}</div>
 </div>
 <aside className="rail scroll"><section><h2><MapIcon/>作战区域</h2>
 <select id="region" aria-label="地图" value={key} onChange={e=>open(e.target.value)}>{entries.map(m=><option key={m.key} value={m.key}>{m.name}</option>)}</select>
 </section>
 {!floating&&<OverlaySettings hud={hud} controls/>}
 <section className="layerFilters" aria-labelledby="layers-heading">
 <h2 id="layers-heading"><Layers3/>图层筛选</h2>
 <div className="layerGroup">
 <h3>撤离点 <small id="exit-count">{exits.filter(p=>p.exits?.some(e=>view.pois.includes(e.faction||'unknown'))).length} / {exits.length}</small></h3>
 <div className="row exitOptions" role="group" aria-label="按阵营显示撤离点">{sides.map(({key:k,count})=>
  <Button key={k} id={'exit-'+k} aria-pressed={view.pois.includes(k)} onClick={()=>showPoi(k)}>
   <LegendIcon name={k}/>{k==='shared'?'公共/合作':k==='unknown'?'未标注':k.toUpperCase()} <small>{count}</small>
  </Button>)}</div>
 </div>
 <div className="layerGroup">
 <h3>设施与辅助</h3>
 <div className="row poi">{(['lock','stairs'] as const).map((k,i)=><Button key={k} aria-pressed={view.pois.includes(k)} onClick={()=>showPoi(k)}><LegendIcon name={k}/>{i?'楼梯':'锁门'}</Button>)}</div>
 <div className="trailtools" data-samples={history.length} data-visible={view.trail}>
 <span><LegendIcon name="trail"/>历史足迹 <small>{history.length}</small></span>

 <Switch.Root id="trail" className="switch" checked={view.trail} onCheckedChange={trail=>update({trail})} aria-label="历史足迹"><Switch.Thumb/></Switch.Root>{history.length>0&&<Button id="clear-trail" onClick={()=>trail([])}>清空</Button>}</div>
 {bundle.btr&&<BtrPanel data={bundle.btr} control={btr}/>}
 </div>
 <LootFilters control={loot} counts={bundle.lootCounts}/>
 </section>
 <section><h2><Flag/>任务标记 <small>{goals.length}</small></h2>
 {pve&&<Button id="apply" className="primary w-full" onClick={apply}><RefreshCw/> 同步日志</Button>}
 <label className="search"><Search/><input placeholder={'搜索本图 '+local.length+' 个任务'} value={search} onChange={e=>query(e.target.value)}/><Button aria-pressed={all} onClick={()=>browse(!all)}>{all?'收起':'全部'}</Button></label>
 <div className="missionlist scroll">
 {filtered.map(t=>{
  const points=marks.filter(p=>p.task===t.id),on=get(t.id)==='active',locked=log.done.includes(t.id)
  return <div key={t.id}>
   <div className="mission"><Button className="tick" data-id={t.id} disabled={locked} title={locked?'日志已完成':'切换进行中'} aria-pressed={on} onClick={()=>change(t.id,on?'pending':'active')}>{on||locked?<Check/>:null}</Button>
   <Button className="taskname" onClick={()=>reveal(t.id===expand?'':t.id)}>{t.name}<small>{locked?'已完成':points.length?points.length+' 点':'无坐标'}</small><ChevronRight/></Button></div>
   {expand===t.id&&<div className="sub">{points.length?points.map((p,i)=><div className="row" key={p.uid}><Button title={p.keys.join("、")||p.nearby.join("、")} onClick={()=>point(p)}>{i+1}　{p.place} {floorName(p.floor)} {p.candidate?'候选':''}</Button>
   <Button disabled={locked||p.objectives.every(id=>log.objectives.includes(id))} onClick={()=>skip(p.uid)}>{state.skip.includes(p.uid)?'恢复':'跳过'}</Button></div>):'无坐标'}</div>}
   </div>})}
 {!filtered.length&&<p>无匹配任务</p>}</div>

 {routing&&!!route?.blocked.length&&<p className="warning">{route.blocked.length} 个位置未连通，仍保留在清单</p>}
 </section>
 <section><h2><Eye/>视角控制</h2>
 <div className="mapKeys">
 <Button id="north" title="指北归零" onClick={north}><Compass/>指北</Button></div>

 </section>
 <section><h2><Layers3/>楼层剖切</h2><div className="seg">{['A','B','C'].map((k,i)=><Button key={k} aria-pressed={view.mode===k} onClick={()=>update({mode:k})}>{['全局','透视圈','当前楼栋'][i]}</Button>)}</div></section>
 </aside></>
}
const root=createRoot(document.getElementById('root')!)
Promise.all([file<{maps:MapEntry[]}>('manifest'),file<Task[]>('tasks'),readLog(),loadIcons()]).then(([m,t,l])=>root.render(<App entries={m.maps} tasks={t} initial={l}/>)).catch(e=>root.render(<div className="pad">地图数据不可用　{String(e)}</div>))

