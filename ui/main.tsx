import {layerActive} from './components/ui/layers'
import {Select} from './components/ui/select'
import './map-layout.css'
import {OverlayLayoutManager,OverlayWindow} from './overlay-kit'
import {mapDefaults,mapLayoutKey} from './map-layout'
import {forceKeys,forceRows,factions} from './hostiles'
import {taskPlace} from './places'
import {locale as placeLocale} from './i18n'
import {Presence,tabIndicator,nlToast} from './motion'
import {DoorFilter} from './DoorFilter'
import {type Selection,type Door,groupDoors,chosen,readKeys,saveKeys} from './door-keys'
import {clearMaps,loadScene,prepared,sceneKey} from './v3/runtime.mjs'
import {documentURL,useDocumentIcons} from './document-icons'
import {historicalPoints,ordinaryCount,documentGroups,documentLayers,setDocumentSelection,docKey} from './seasonal'
import {transitsFor,type TransitPack} from './transit'
import {refreshKey} from './map-refresh'
import {applyMapCopy} from './map-copy'
import {createPortal} from 'react-dom'
import './atlas-controls.css'
import {History} from 'lucide-react'
import {Raids} from './Raids'
import {ReplayBar,useRecords,type Records} from './RaidHistory'
import {MapHelp,useMapPanel} from './MapHelp'
import {loadMapPrefs,saveLayers} from './map-preferences'
import {usePanels} from './usePanels'
import {Package,House} from 'lucide-react'
import {catalog as loadCatalog,type Catalog} from './item-index'
import './loot-card.css'
import './loot-command.css'
import './items.css'
import {useLocale} from './Language'
import {PerformanceHost} from './perf/Panel'
import {active as monitor} from './perf/monitor'
import {Commit} from './perf/Commit'
import {firstVisit} from './entry'
import {locale,taskName,uiText} from './i18n'
import {loadRelief,reliefKey,reliefFor} from './relief.ts'
import {useUpdates} from './Updates'
import {capabilities,gameSync,packs,shell,storage as preferencesStore,watchScreenAccess,type ScreenAccess} from './platform'
import {DesktopDownload} from './DesktopDownload'
import {ResumeFolders} from './settings/WebData'
import {readLocationEnabled,saveLocationEnabled,locationStatus,locationLabels,locationHints,sameCoordinates} from './desktop-feed'
import {Paths} from './Paths'
import type {Clock} from './raid-clock'
import {BtrPanel,useBtr} from './BtrPanel'
import {RaidClock,RaidProvider,useRaidClock} from './RaidClock'
import {loadIcons} from './sprites'
import {LegendIcon} from './LegendIcon'
import {LootBar,LootModal,LootFilters,useLoot} from './LootFilters'
import type {Journal} from './TaskPeek'
import {effectiveLog,toggleObjective,currentGoal} from './objectives'
import {startTransition,useCallback,useState,useEffect,useMemo,useRef} from 'react'
import {ReferenceBar} from './ReferenceBar'
import {createRoot} from 'react-dom/client'
import {Map as MapIcon,Settings,UserRound,NotebookTabs,SlidersHorizontal,Truck,Layers3,ScanLine,Route,LocateFixed,Flag} from 'lucide-react'
import {Tooltip} from './components/ui/tooltip'
import {Button} from './components/ui/button'
import {Switch} from '@base-ui/react/switch'
import './wiki.css'
import {Region,regionName} from './Region'
import {mapLoad,type MapLoad} from './map-load'
import {ensurePack} from './packs'
import {WebMapDownload,useWebMap} from './WebMapDownload'
import {MapLoading} from './MapLoading'
import {primaryMap,raidDestination} from './map-modes'
import {BoundaryOptions} from './BoundaryOptions'
import {useWinter,setWinter} from './Coating'
import {Feedback} from './FeedbackDialog'
import {MapCanvas,type View} from './MapCanvas'
import {raidGoals} from './atlas'
import {appendTrail,observation} from './trail'
import {goalLocation,model} from './model'
import {resolveProgress,completed as taskComplete} from './relations'
import type {ManualStatus,TaskPin,ItemJump} from './types'
import type {Actor,Bundle,MapEntry,Position,Reply,Result,State,Log,Status,Task,Goal,Fix,Message} from './types'
import './style.css'
import {identity,scope,activeMode,emptyProgress,loadProgress,modeName,modes,progressKey,updateSlot,type Progress,type Profile,type Game,type Side} from './profile'
import './console.css'
import './navigation.css'
import {blank,currentLog,type Scan,type Sync} from './log-sync'
import {resetPins} from './temp-pins'
import {useRaidMarks} from './raid-marks'
import {LocalObjectives} from './LocalObjectives'
import './raid-actions.css'
import {LogSync} from './LogSync'
import {names} from './map-names'
async function file<T>(key:string,signal?:AbortSignal):Promise<T>{
 const r=await packs.read('./maps/'+key+'.json',{cache:'no-store',signal})
 if(!r.ok)throw Error(key+' 数据未同步')
 return r.json()
}

type Pack={load?:MapLoad;bundle:Bundle;binary:ArrayBuffer;revision:number}
const emptyTasks:Task[]=[]
type Initial={entries:MapEntry[];tasks:Task[];initial:Log}
declare const __PRODUCT_NAME__:string
function App(props:Initial){
 const [game,set]=useState<Game>(()=>activeMode(preferencesStore.getItem('northline.game')))
 const [page,setPage]=useState('map')
 return <RaidProvider game={game}><Session {...props} {...{page,setPage,game}} chooseGame={g=>{set(g);preferencesStore.setItem('northline.game',g)}}/></RaidProvider>
}
function Session({entries,tasks:catalog,initial,page,setPage,game,chooseGame}:Initial&{page:string;setPage:(p:string)=>void;game:Game;chooseGame:(g:Game)=>void}){
 const reactStart=monitor?.running?performance.now():undefined
 const language=useLocale()
 const [profilesByMode,saveBook]=useState(()=>loadProgress(preferencesStore,game))
 const {profile,state:localState,hideout}=profilesByMode[game]
 const update=(apply:(slot:Progress)=>Progress)=>saveBook(book=>updateSlot(book,game,apply))
 const config=(profile:Profile)=>update(slot=>({...slot,profile}))
 const setState:React.Dispatch<React.SetStateAction<State>>=value=>update(slot=>({...slot,state:typeof value==='function'?value(slot.state):value}))
 const [saveFailed,failed]=useState(false)
 useEffect(()=>{
  try{preferencesStore.setItem(progressKey,JSON.stringify(profilesByMode));failed(false)}catch{failed(true)}
 },[profilesByMode])
 const updates=useUpdates(shell?.core)
 const mapVisible=page==='map'
 const [selectedMap,choose]=useState(()=>packs.web?.tabMap(entries)??entries[0].key)
 useEffect(()=>{packs.web?.remember(selectedMap)},[selectedMap])
 const [scan,setScan]=useState<Scan>({mode:'pve',log:initial})
 const request=useRef(0),scanning=useRef(false)
 const state=localState,verified=currentLog(scan,game)
 const log=useMemo(()=>effectiveLog(verified,state.checked),[verified,state.checked])
 const toggleGoal=(id:string,task:string)=>setState(prev=>toggleObjective(prev,verified,id,task))
 const [catalogs,setCatalogs]=useState<Partial<Record<Game,Catalog>>>({})
 const items=catalogs[game]
 const modeTasks=items?.tasks??(game==='pve'?catalog:emptyTasks)
 const info=useMemo(()=>identity(modeTasks,log,profile.side),[modeTasks,log,profile.side])
 const side=info.side
 const [unavailable,setUnavailable]=useState(false)
 const [itemJump,requestItem]=useState<ItemJump>()
 useEffect(()=>requestItem(undefined),[game])
 const [jump,journal]=useState<{id:string;fromMap?:boolean}>()
 useEffect(()=>{if(page!=='tasks')journal(undefined)},[page])
 const showIndex=page==='items'||page==='hideout'
 useEffect(()=>{
  let current=true
  setUnavailable(false)
  if(!catalogs[game]){
   loadCatalog(game).then(data=>{
    if(current)setCatalogs(prev=>({...prev,[game]:data}))
   }).catch(()=>{if(current)setUnavailable(true)})
  }
  return ()=>{current=false}
 },[game,showIndex])
 const tasks=useMemo(()=>{
  return scope(modeTasks,side).map(t=>({...t,name:items?.taskNames[t.id]?.[language==='en'?1:0]??taskName(t.id,t.name)}))
 },[modeTasks,items,side,language])
 const readLogs=async(force:boolean)=>{
  if(!capabilities.gameSync||(!force&&scanning.current))return
  scanning.current=true
  const token=++request.current
  try{
   const next=await gameSync.progress(game,force)
   if(token===request.current)setScan(prev=>prev?.mode===game&&JSON.stringify(prev.log)===JSON.stringify(next)?prev:{mode:game,log:next})
  }catch{
   if(token===request.current)setScan(prev=>({mode:game,log:{...currentLog(prev,game),status:'error'}}))
  }finally{if(token===request.current)scanning.current=false}
 }
 const sync:Sync=capabilities.gameSync?()=>readLogs(true):undefined
 const [pack,setPack]=useState<Pack>()
 const [loader,setLoader]=useState<MapLoad>()
 const warmCatalog=useCallback(async(mode:Game)=>{
  const data=await loadCatalog(mode)
  startTransition(()=>setCatalogs(prev=>prev[mode]===data?prev:{...prev,[mode]:data}))
 },[])
 const {tasks:Tasks,items:Items,profile:ProfilePage,hints,waiting,retry:retryPanel}=usePanels(page,loader,game,warmCatalog)
 const [retry,reload]=useState(0)
 const [requested,listen]=useState(()=>!capabilities.desktop||readLocationEnabled(preferencesStore))
 const [access,setAccess]=useState<ScreenAccess>('unavailable')
 const ready=access!=='unavailable'
 const live=requested&&ready
 const [sample,setFix]=useState<{raid:string;point:Position|null;capturedAt?:number}>()
 const checkAccess=capabilities.web||capabilities.desktop&&mapVisible
 useEffect(()=>{
  if(!checkAccess)return
  // Only a new grant resumes a manually paused web session, never an ordinary poll.
  let previous:ScreenAccess='unavailable'
  return watchScreenAccess(next=>{
   if(capabilities.web&&previous==='unavailable'&&next!=='unavailable')listen(true)
   if(next==='unavailable')setFix(undefined)
   previous=next
   setAccess(next)
  })
 },[checkAccess])
 function toggleLocation(){
  const next=!requested
  if(capabilities.desktop&&!saveLocationEnabled(preferencesStore,next)){
   nlToast(language==='en'?'Could not save screenshot preference':'截图定位偏好未能保存','warning')
  }
  listen(next)
  setFix(undefined)
 }
 const [target,focus]=useState<MapTarget>()
 const clock=useRaidClock()
 const session=clock?.id
 const book=useRecords(game,clock,log,state,tasks)
 const replay=mapVisible?book.replay:undefined
 const back=useRef<ReturnView|undefined>(undefined)
 useEffect(()=>{if(!mapVisible||book.replay?.mode!==game)book.play(undefined)},[mapVisible,game])

 // Follow the new raid once. Manual browsing afterwards must stay possible.
 const followed=useRef<string|undefined>(undefined)
 useEffect(()=>{
  const leg=raidDestination(clock,entries,followed.current)
  if(!leg)return
  followed.current=leg.stamp
  book.play(undefined);focus(undefined);choose(leg.map)
 },[session,clock?.raidMapId,entries])
 const key=replay?.map??selectedMap
 const webGate=useWebMap(key)
 const pendingPack=!!webGate
 useEffect(()=>{resetPins()},[selectedMap,game,session])
 const tracking=locationStatus(requested,ready,clock,key,sample)
 const fix=tracking==='located'?sample?.point??undefined:undefined
 const [flash,notify]=useState('')
 useEffect(()=>{
  if(!capabilities.gameSync)return
  void readLogs(false)
  const stop=gameSync.subscribe(()=>void readLogs(false),'logs')
  return ()=>{request.current++;scanning.current=false;stop()}
 },[game])
 useEffect(()=>{
  if(!live||!capabilities.gameSync||!mapVisible||replay||!session||!clock)return
  let busy=false,stopped=false
  const readPosition=async()=>{
   if(busy)return
   busy=true
   try{
    const r=await gameSync.observe(live,session)
    if(stopped)return
    const raid=r.raid
    if(raid!==session||r.phase!=='战局中'){setFix(undefined);return}
    if(r.mapId&&!sameCoordinates(r.mapId,clock.raidMapId)){
     setFix(prev=>prev?.raid===raid&&prev.point===null?prev:{raid,point:null})
     return
    }
    if(r.position?.length!==4||!r.position.every(Number.isFinite)){setFix(undefined);return}
    const [x,y,z,yaw]=r.position
    setFix(prev=>prev?.raid===raid&&prev.capturedAt===r.capturedAt&&prev.point?.x===x&&prev.point.y===y&&prev.point.z===z&&prev.point.yaw===yaw
     ?prev:{raid,capturedAt:r.capturedAt,point:{x,y,z,yaw}})
   }catch{if(!stopped)setFix(undefined)}finally{busy=false}
  }
  void readPosition()
  const stop=gameSync.subscribe(readPosition,'screens')
  return ()=>{stopped=true;stop()}
 },[live,session,clock?.raidMapId,mapVisible,!!replay])
 useEffect(()=>{
  if(pendingPack){setPack(undefined);setLoader(undefined);return}
  let controller:AbortController|undefined
  let revision=0,timer=0,loaded=false
  const geometry=primaryMap(key),nativeKey=sceneKey(geometry)
  const existing=pack&&pack.binary.byteLength&&primaryMap(pack.bundle.data.key)===geometry?pack:undefined
  if(!existing)setPack(undefined)
  setLoader(undefined);notify('')
  const show=(text:string)=>{
   clearTimeout(timer);notify(text);timer=window.setTimeout(()=>notify(''),1500)
  }
  async function load(refresh:boolean){
   if(refresh)clearMaps()
   const id=++revision
   controller?.abort()
   controller=new AbortController()
   const {signal}=controller
   const progress=(refresh||!existing)?mapLoad(key):undefined
   setLoader(progress)
   try{
    await ensurePack(shell?.core,key,false,signal,p=>progress?.transfer(p,()=>controller?.abort()))
    if(id!==revision)return
    progress?.transfer()
    const manifest=refresh?await file<{maps:(MapEntry&{vertexCount:number})[]}>('manifest'):undefined
    const entry=manifest?.maps.find(m=>m.key===key)
    if(manifest&&!entry)throw Error('Missing map')
    if(id!==revision)return
    const reuse=!refresh&&existing
    const geometryBytes=async()=>{
     if(reuse)return reuse.binary
     const fresh=nativeKey&&await loadScene(nativeKey,signal,progress?.report)
     if(fresh)return fresh
     if((entry??entries.find(m=>m.key===key))?.nativeOnly)throw Error(locale()==='en'?'Native map package missing':'原生地图包缺失')
     return packs.read('./maps/'+geometry+'.bin',{cache:'no-store',signal}).then(async r=>{
     if(!r.ok)throw Error('白模未生成')
     const bytes=await r.arrayBuffer(),magic=new Uint8Array(bytes,0,2)
     progress?.report('decode')
     if(magic[0]!==31||magic[1]!==139)return bytes
     return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
    })
    }
    let received=0
    const readPart=async<T,>(name:string)=>{
     const data=await file<T>(name,signal)
     progress?.report('read',++received,4)
     return data
    }
    const [bundle,binary,transit,bosses]=await Promise.all([
     readPart<Bundle>(key),geometryBytes(),readPart<TransitPack>('transit'),
     readPart<Record<string,Record<string,[number,number,number,string][]>>>('boss-spawns')
    ])
    bundle.marks=bundle.marksByMode?.[game]??bundle.marks
    const fees=bundle.extractFees?.[game]
    if(fees)for(const p of bundle.pois)if(p.type==='extract')for(const e of p.exits){
     if(Object.hasOwn(fees,e.id))e.transferItem=fees[e.id]??undefined
    }
    applyMapCopy(bundle)
    bundle.bosses=bosses[game]?.[key]??[]
    bundle.transits=transitsFor(transit,key)
    bundle.seasonal??=historicalPoints(key)
    Object.assign(bundle.lootCounts,bundle.lootCountsByMode?.[game])
    bundle.lootCounts.loose=ordinaryCount(bundle.lootCounts.loose,bundle.seasonal)
    if(id!==revision)return
    if(bundle.data.key!==key||!binary.byteLength||(!prepared(binary)&&(binary.byteLength%32||entry&&entry.vertexCount*32!==binary.byteLength))||!Array.isArray(bundle.data.features))throw Error('Map version mismatch')
    if(reuse){
     const {features,terrain}=reuse.bundle.data
     bundle.data={...bundle.data,features,terrain}
    }
    // The native renderer uses its own terrain. Legacy relief is needed
    // by the fallback renderer and by routing only.
    if(!prepared(binary)&&reliefKey(key)){
     progress?.report('assemble')
     const relief=reuse?reuse.bundle.data.relief:await loadRelief(key)
     if(id!==revision)return
     if(relief){reliefFor(relief);bundle.data.relief=relief}
    }
    progress?.report('upload')
    loaded=true;setPack({bundle,binary,revision:id,load:progress})
    if(refresh)show(locale()==='en'?'Map updated':'地图已更新')
   }catch(reason){
    if(id!==revision)return
    controller.abort()
    if(loaded||existing)setLoader(undefined)
    if(!loaded&&existing){choose(existing.bundle.data.key);show(uiText('地图版本不一致'))}
    else if(!loaded)progress?.fail(typeof reason==='string'?reason:undefined)
    else show(locale()==='en'?'Map update failed':'地图更新失败')
   }
  }
  // React has unmounted the previous keyed MapPage. Let its cleanup
  // release GL and worker resources before starting the next allocation.
  const start=window.setTimeout(()=>{if(!revision)void load(false)},0)
  function changed({keys}:{keys:string[]}){clearMaps();if(keys.includes(key))void load(true)}
  function shortcut(e:KeyboardEvent){
   if(!refreshKey(e)||document.querySelector('main.atlas[hidden]'))return
   e.preventDefault();e.stopPropagation()
   if(!e.repeat)void load(true)
  }
  window.addEventListener('keydown',shortcut,true)
  if(import.meta.hot)import.meta.hot.on('northline:maps-updated',changed)
  return ()=>{
   revision++;controller?.abort();clearTimeout(start);clearTimeout(timer);window.removeEventListener('keydown',shortcut,true)
   if(import.meta.hot)import.meta.hot.off('northline:maps-updated',changed)
  }
 },[key,game,retry,pendingPack])
 const openIndex=useCallback((home:boolean)=>setPage(home?'hideout':'items'),[setPage])
 const progress=useMemo(()=>resolveProgress(tasks,log,state.tasks),[tasks,log.done,log.active,log.failed,state.tasks])
 const {get}=progress
 const change=(id:string,s:ManualStatus)=>setState(prev=>({...prev,tasks:{...prev.tasks,[id]:s},skip:prev.skip.filter(k=>!k.startsWith(id+'/'))}))
 function open(k:string,destination?:string|TaskPin,preview?:string){
  book.play(undefined)
  focus(destination?{map:k,preview,...(typeof destination==='string'?{uid:destination}:{pin:destination})}:undefined)
  choose(k)
  setPage('map')
 }
 return <>
 <header key="shell:header" className="flex items-center">
 <div className="brand">
  <span className="wordmark" role="img" aria-label={uiText(__PRODUCT_NAME__)}>
   {/^n/i.test(__PRODUCT_NAME__)?<><svg aria-hidden="true" viewBox="70.2 60 115.6 136" fill="none">
    <polygon points="70.2,196 70.2,60 97.7,60 185.8,196 158.3,196 97.7,101 97.7,196" fill="currentColor"/>
    <polygon points="158.3,60 185.8,60 185.8,174 158.3,133" fill="#F2EFE9"/>
   </svg><span>{uiText(__PRODUCT_NAME__.slice(1).toUpperCase())}</span></>:__PRODUCT_NAME__.toUpperCase()}
  </span>
  <small>FIELD OPERATIONS</small>
 </div>
 <nav ref={tabIndicator}>{['map','raids','tasks','items','hideout','profile'].map((k,i)=>{
  const Icon=[MapIcon,History,NotebookTabs,Package,House,UserRound][i]
  return <Button key={`tab:${k}`} {...hints(k)} id={k+'-tab'} aria-pressed={page===k} onClick={()=>setPage(k)}><Icon/>{(language==='en'?['Map','Raids','Tasks','Items','Hideout','Profile']:['战术地图','战局','任务','物品','藏身处','角色'])[i]}</Button>
 })}</nav>
 <div className="right">
  <RaidClock names={names} away={key!==clock?.raidMapId||!!replay} go={entries.some(e=>e.key===clock?.raidMapId)?open:undefined}/>
   {capabilities.web&&<DesktopDownload header en={language==='en'}/>}
   {capabilities.web&&<ResumeFolders en={language==='en'}/>}
   <Select id="save-mode" align="end" label={uiText('游戏模式')} value={game} onChange={chooseGame}
    options={modes.map(g=>({value:g,label:modeName(g,language==='en'),detail:uiText(profilesByMode[g].profile.side)}))}/>
   <Feedback core={shell?.core} game={game} en={language==='en'} map={key} name={regionName(entries,key,language==='en')} visible={mapVisible} issue={loader?.snapshot().issue}/>
   <button id="settings-tab" aria-label={uiText('设置')} title={uiText('设置')} aria-pressed={page==='settings'} onClick={()=>setPage('settings')}><Settings/></button>
  {saveFailed&&<span role="status" className="mapNotice">{language==='en'?'Progress could not be saved':'进度未能保存'}</span>}
 </div>
 </header>
 {/* Keep stable hosts mounted. Mode-scoped siblings must never share a React key. */}
 {waiting&&<div key="status:panel" className="pad" role="status">{retryPanel?<Button onClick={retryPanel}>{language==='en'?'Retry':'重新加载'}</Button>:(language==='en'?'Loading…':'正在加载…')}</div>}
 {page==='profile'&&ProfilePage&&<ProfilePage key={`profile:${game}`} game={game} choose={chooseGame} value={profile} save={config} reset={()=>update(emptyProgress)} identity={info} inferred={progress.sources.size} log={log} sync={sync}/>}
 {page==='settings'&&<Paths key="page:settings" entries={entries} core={shell?.core} updated={id=>{if((id==='*'||id===primaryMap(key))&&loader?.snapshot().status==='error')reload(n=>n+1)}} updates={updates} invoke={shell?.core.invoke} reset={()=>{setAccess('unavailable');setFix(undefined);nlToast(uiText('路径已更新'),'success');void readLogs(true)}}/>}
 {items&&Items&&<Items togglePlant={toggleGoal} plantLocked={(goal,task)=>verified.objectives.includes(goal)||taskComplete(get(task))} key={`items:${game}`} itemJump={itemJump} ll={profile.ll} map={key} data={items} {...{game,tasks,get,log,names}} hidden={!showIndex} home={page==='hideout'} tab={openIndex}
  levels={hideout} save={apply=>update(slot=>({...slot,hideout:apply(slot.hideout)}))}
  showTask={id=>{journal({id});setPage('tasks')}}
  showMap={(map,item,door)=>{choose(map);focus(door?{map,door:item}:{map,item});setPage('map')}}/>}
 {showIndex&&!waiting&&!items&&<div key="status:items" className="pad">{unavailable?(language==='en'?'Index unavailable':'索引不可用'):(language==='en'?'Loading items…':'读取物品库…')}</div>}
 {page==='tasks'&&!tasks.length&&<div key="status:tasks" className="pad">{unavailable?(language==='en'?'Index unavailable':'索引不可用'):(language==='en'?'Loading tasks…':'读取任务目录…')}</div>}
 {Tasks&&!!tasks.length&&<Tasks data={items} hideout={hideout} showMap={(map,item,door)=>{choose(map);focus(door?{map,door:item}:{map,item});setPage('map')}} showItem={item=>{requestItem(item);setPage('items')}} key={`tasks:${game}:${side}`} game={game} verified={verified} toggleGoal={toggleGoal} back={jump?.fromMap?()=>setPage('map'):undefined} jump={jump} {...{tasks,names,get,progress,change,log,open,maps:entries.map(m=>m.key),hidden:page!=='tasks',sync,levels:profile,side}}/>}
 {<Raids key={`raids:${game}`} book={book} tasks={tasks} visible={page==='raids'} showTask={id=>{journal({id});setPage('tasks')}} enter={(r,focusPoint)=>{book.play({...r,focusPoint});setPage('map')}}/>}
 <main key="page:map" hidden={!mapVisible} className="atlas">
 {flash&&<div key="map:notice" role="status" style={{position:'absolute',top:60,left:'50%',transform:'translateX(-50%)',zIndex:60,pointerEvents:'none',padding:'6px 14px',background:'#181a1cef',border:'1px solid #524934',color:'var(--primary)',borderRadius:'var(--radius-panel)',fontSize:13}}>{flash}</div>}
 {!pendingPack&&pack&&sameCoordinates(pack.bundle.data.key,key)?<MapPage levels={hideout} exit={()=>{book.play(undefined);setPage('raids')}} back={back} book={book} quests={{game,tasks,get,verified,toggleGoal,log,show:id=>{journal({id,fromMap:true});setPage('tasks')}}} items={items} key={`scene:${primaryMap(key)}`} side={side} sync={sync} {...{pack,entries,tasks,get,change,log,state,setState,open,hidden:!mapVisible,tracking,access,fix,target,session,clock}}
  toggle={toggleLocation}
/> : <OverlayLayoutManager key="map:placeholder" className="viewport" storageKey={mapLayoutKey} defaults={mapDefaults} en={language==='en'} active={mapVisible}>
  {<OverlayWindow label={language==='en'?'Map tools':'地图工具'}>
   <div className="mapRegion"><Region current={key} entries={entries} en={language==='en'} open={open}/></div>
  </OverlayWindow>}
 </OverlayLayoutManager>}
 {capabilities.web&&webGate&&<WebMapDownload gate={webGate} title={regionName(entries,key,language==='en')} en={language==='en'}/>}
 {!pendingPack&&loader?.key===key&&<MapLoading key={`loading:${loader.started}`} load={loader} core={shell?.core} title={regionName(entries,key,language==='en')} en={language==='en'}
   retry={()=>{setPack(undefined);reload(n=>n+1)}}/>}
 </main>
 {<PerformanceHost key="shell:performance" page={page} map={key} en={language==='en'} invoke={shell?.core.invoke}/>}
 {reactStart!==undefined&&<Commit key="shell:commit" start={reactStart}/>}
 </>
}

type MapTarget={map:string;pin?:TaskPin;preview?:string;uid?:string;item?:string;door?:string}
type ReturnView={map:string;view:View;routing:boolean;pin?:Goal}
type Props={levels:Record<string,number>;exit:()=>void;book:Records;back:{current:ReturnView|undefined};quests:Journal;items?:Catalog;side:Side;sync:Sync;clock:Clock|null;target?:MapTarget;session?:string;pack:Pack;entries:MapEntry[];tasks:Task[];get:(id:string)=>Status;change:(id:string,s:ManualStatus)=>void;log:Log;state:State;setState:React.Dispatch<React.SetStateAction<State>>;open:(k:string)=>void;hidden:boolean;tracking:ReturnType<typeof locationStatus>;access:ScreenAccess;toggle:()=>void;fix?:Position}
import {WikiGuide} from './WikiGuide'
function DocumentFilters({points,pois,toggle,reference,selectAll}:{
 points:NonNullable<Bundle['seasonal']>;pois:string[];toggle:(key:string)=>void
 reference?:boolean;selectAll?:(ids:string[],on:boolean)=>void
}){
 const en=useLocale()==='en'
 const groups=useMemo(()=>documentGroups(points),[points])
 const kinds=groups.flatMap(group=>group.kinds)
 const ids=kinds.map(i=>i.id)
 const selected=ids.filter(id=>pois.includes(docKey(id))).length
 useDocumentIcons(ids)
 const short:Record<string,string>={'Blueprints and technical documentation':'Blueprints','PMC personnel files':'PMC files','Project documentation':'Project docs','Financial documents':'Financial docs','User documentation':'User docs','Medical documents':'Medical docs','Technical documentation':'Tech docs','Test documentation':'Test docs'}
 return <div className="layerGroup lootFilter documentFilters" id={selectAll?'s2-docs':'seasonal-docs'}>
  {selectAll?<div className="documentHead">
   <h3>{en?'S2 files':'S2 文件'} <small>({selected}/{ids.length})</small></h3>
   {reference&&<span>{en?'Season ref':'赛季参考'}</span>}
   <button type="button" disabled={selected===ids.length} onClick={()=>selectAll(ids,true)}>{en?'All':'全选'}</button>
   <button type="button" disabled={!selected} onClick={()=>selectAll(ids,false)}>{en?'Clear':'清空'}</button>
  </div>:<h3>{en?'Seasonal docs':'赛季文件'} <small>{selected} / {ids.length}</small></h3>}
  {groups.map(group=><div key={group.label} role="group" aria-label={group.label}>
   {!selectAll&&<div className="seasonLabel">{group.label}</div>}
   <div className="lootOptions">{group.kinds.map(i=>{
   const title=en?i.en:i.zh,key=docKey(i.id)
   return <Button key={i.id} data-document={i.id} title={title} aria-label={title+' '+i.count} aria-pressed={pois.includes(key)} onClick={()=>toggle(key)}>
    <img className="legendIcon" src={documentURL(i.id)} alt=""/><span>{short[title]??title}</span><small>{i.count}</small>
   </Button>
   })}</div>
  </div>)}
 </div>
}
function MapPage({levels,exit:leave,book,back,quests,items,side,sync,clock,target,session,pack,entries,tasks,get,log,state,open,hidden,tracking,access,toggle,fix}:Props){
 const replay=book.replay
 const {bundle,binary}=pack,{data,marks}=bundle,key=data.key
 const forces=useMemo(()=>forceRows(bundle.bosses??[],quests.game).counts,[bundle,quests.game])
 const scope=quests.game+key+(session??"")
 const tools=useRaidMarks(key,scope,!!replay)
 const {hidden:muted,preview,priority}=tools.marks
 const native=prepared(binary)
 const btr=useBtr(bundle.btr,clock?.raidMapId===key?clock:null,key,scope)
 const network=btr.data
 const loot=useLoot(key,quests.game,tasks,log,get,pack.revision,items?.items)
 const [[a,b],[c,d]]=data.bounds
 const home=key==='the-labyrinth'?{x:0,z:26,range:116,pitch:62,yaw:Math.PI,follow:false}:key==='the-lab'?{x:-180,z:-312,range:276,pitch:58,yaw:Math.PI,follow:false}:{x:(a+c)/2,z:(b+d)/2+Math.abs(b-d)*.135,range:Math.max(Math.abs(c-a)*.9,Math.abs(d-b)*1.1),pitch:45,yaw:Math.PI,follow:false}
 const [view,setView]=useState<View>(()=>{
  if(!replay&&back.current?.map===key)return back.current.view
  return {...home,...loadMapPrefs()}
 })
 const [navStatus,setNavStatus]=useState('off')
 useEffect(()=>{
  if(!replay)saveLayers({pois:view.pois,trail:view.trail,cutRadius:view.cutRadius})
 },[view.pois,view.trail,view.cutRadius])
 const update=(q:Partial<View>)=>setView(v=>({...v,...q}))
 const documents=useMemo(()=>documentLayers(bundle.seasonal,quests.game),[bundle.seasonal,quests.game])
 const exits=useMemo(()=>bundle.pois.flatMap(p=>p.type==='extract'?[p]:[]),[bundle])
 const [routeSlot,setRouteSlot]=useState<HTMLDivElement|null>(null)
 const sides=useMemo(()=>(['pmc','scav','shared','unknown'] as const).map(key=>({
  key,count:exits.filter(p=>p.exits?.some(e=>(e.faction||'unknown')===key)).length
 })).filter(s=>s.count),[exits])
 const english=locale()==='en'
 const keyNames=useMemo(()=>new Map(items?.items.map(i=>[i.id,i.name[english?1:0]])),[items,english])
 const groups=useMemo(()=>groupDoors(bundle.pois,items?.items??[],english,items?.doors,key),[bundle,items,english,key])
 const [filter,setFilter]=useState(()=>({map:key,keys:readKeys(key),expanded:false}))
 if(filter.map!==key)setFilter({map:key,keys:readKeys(key),expanded:false})
 const doorKeys=filter.keys
 const locks=useMemo(()=>{
  const target=view.door
  const selected=groups.flatMap(g=>chosen(doorKeys,g.id)?g.doors.map(p=>{
   const located=target?.x===p.x&&target?.z===p.z&&target?.y===p.y
   return {...p,name:g.title,highlighted:doorKeys!==null||located,located}
  }):[])
  return selected.sort((a,b)=>Number(b.located)-Number(a.located))
 },[groups,doorKeys,view.door])
 function selectKeys(keys:Selection,p?:Door){
  saveKeys(key,keys)
  setFilter({map:key,keys,expanded:true})
  if(p)focusPin(undefined)
  setView(v=>({...v,door:undefined,pois:v.pois.includes('lock')?v.pois:[...v.pois,'lock'],
   ...(p?{door:{...p},x:p.x,z:p.z,range:34,pitch:60,follow:false,replayCuts:undefined}:{})}))
 }
 const showPoi=(k:string)=>setView(v=>({...v,pois:v.pois.includes(k)?v.pois.filter(p=>p!==k):[...v.pois,k]}))
 const [localRouting,plan]=useState(()=>!replay&&back.current?.map===key&&back.current.routing)
 const noGraph=entries.some(m=>m.key===key&&m.nativeOnly)
 const routing=!noGraph&&!data.raster&&localRouting
 const [localPin,focusPin]=useState<Goal>()
 useEffect(()=>{focusPin(!replay&&back.current?.map===key?back.current.pin:undefined)},[key])
 const goals=useMemo(()=>raidGoals(marks,log,state,new Set(tasks.map(t=>t.id)),preview,muted,priority)
  .filter(g=>g.preview||get(g.task)==='active'),[marks,log,state,tasks,muted,preview,priority,get])
 const pin=currentGoal(goals,localPin)
 useEffect(()=>{if(localPin&&!pin)focusPin(undefined)},[localPin,pin])
 const live=tracking!=='off'&&tracking!=='unavailable'
 const pos=fix
 const geo=useMemo(()=>model(data),[data])
 const actor=useMemo(()=>pos?{...observation(geo,pos),...(native&&Number.isFinite(pos.y)?{h:pos.y}:{})}:null,[geo,pos,native])
 const {helpOpen,display,togglePanel,layers,btrOpen,tasksOpen}=useMapPanel(hidden||!!replay,!!network)
 const [route,result]=useState<Result>(),[history,trail]=useState<Actor[]>([]),[warning,warn]=useState(''),[busy,loading]=useState(true)
 const worker=useRef<Worker|null>(null),counter=useRef(0),sent=useRef(false)
 const ownGoals=useMemo(()=>goals.filter(g=>!g.preview),[goals])
 const taskPins=!view.pois.includes('hide-task-pins')
 const visibleGoals=useMemo(()=>taskPins?goals:[],[taskPins,goals])
 const goalCount=new Set(goals.map(g=>g.task)).size
 useEffect(()=>{
  if(!routing)return
  const w=new Worker(new URL('./route.worker.ts',import.meta.url),{type:'module'})
  sent.current=false
  worker.current=w
  w.onmessage=({data:r}:MessageEvent<Reply>)=>{
   if(counter.current!==r.seq)return
   loading(false);result(r.result);warn(r.error||'')
  }
  w.onerror=e=>{warn(e.message);loading(false)}
  return ()=>{w.terminate();worker.current=null}
 },[bundle,routing])
 useEffect(()=>{trail([])},[live,session])
 useEffect(()=>{if(actor)trail(t=>appendTrail(t,actor))},[actor])
 useEffect(()=>{
  const seq=++counter.current
  if(!pos||!routing){result(undefined);loading(false);return}
  result(undefined);loading(true)
  worker.current?.postMessage({bundle:sent.current?undefined:bundle,goals:ownGoals,position:pos,seq} satisfies Message)
  sent.current=true
 },[goals,pos,routing,bundle])
 const leg=route?.direct.legs[0],next=leg&&route?.stops[leg.to] as (Fix&Goal)|undefined
 const lastLookup=useRef<MapTarget|null>(null)
 useEffect(()=>{
  if(replay||target?.map!==key)return
  if(target.door){
   const group=groups.find(g=>g.id===target.door)
   if(!group||lastLookup.current===target)return
   lastLookup.current=target
   if(!layers)togglePanel('layers')
   selectKeys([group.id],group.doors[0])
   return
  }
  const item=target.item
  if(item){
   if(lastLookup.current===target)return
   lastLookup.current=target
   const entry=items?.items.find(i=>i.id===item)
   if(!entry){lastLookup.current=null;return}
   if(!layers)togglePanel('layers')
   loot.set(prev=>({...prev,disabled:{},pins:[item],query:'',lookup:undefined}))
   focusPin(undefined)
   update({...home,replayCuts:undefined})
   return
  }
  const pin=target.pin
  const p=pin?marks.find(g=>g.task===pin.taskId&&g.objectives.includes(pin.goalId)):marks.find(g=>g.uid===target.uid)
  if(p&&lastLookup.current!==target){
   lastLookup.current=target
   if(target.preview&&!preview.includes(p.task))tools.patch({preview:[...preview,p.task]})
   focusPin(target.preview?undefined:p)
   tools.fly({...p})
  }
 },[target,key,marks,groups,items,replay])
 const [cursor,seek]=useState<number>()
 const [replayView,pan]=useState<View>()
 useEffect(()=>{if(!replay)back.current={map:key,view,routing,pin}},[view,routing,pin,replay,key])
 const step=Math.min(cursor??Infinity,replay?.points.length??0)
 const samples=useMemo(()=>replay?.points.slice(0,step).map(([x,y,z])=>({...observation(geo,{x,y,z}),h:y}))??[],[geo,replay,step])
 const archived=useMemo(()=>replay?marks.filter(g=>replay.goals.includes(g.uid)):[],[marks,replay])
 useEffect(()=>{
  if(!replay){seek(undefined);pan(undefined)}
  else{
   if(replay.focusPoint)pan({...overview,x:replay.focusPoint.x,z:replay.focusPoint.z,range:44,pitch:65,follow:false})
   const exit=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!e.defaultPrevented&&!layerActive(e))leave()}
   window.addEventListener('keydown',exit)
   return ()=>window.removeEventListener('keydown',exit)
  }
 },[replay])
 useEffect(()=>{if(!replay)book.plan(key,ownGoals,routing?route:undefined)},[goals,route,routing,session,replay])
 const [command,setCommand]=useState(false)
 const winter=useWinter()
 useEffect(()=>{
  if(hidden||replay){setCommand(false);return}
  function shortcut(e:KeyboardEvent){
   if(!(e.ctrlKey||e.metaKey)||e.altKey||e.key.toLowerCase()!=='k'||e.isComposing||layerActive(e)||
    (e.target as HTMLElement)?.closest?.('input,textarea,[role=combobox],[role=listbox],[contenteditable]'))return
   e.preventDefault();setCommand(true)
  }
  window.addEventListener('keydown',shortcut)
  return ()=>window.removeEventListener('keydown',shortcut)
 },[hidden,replay])
 const positionLabel=english?'Screenshot position':'截图定位'
 const positionState=locationLabels[tracking][Number(english)]
 const positionHint=access==='snapshot'&&live&&tracking!=='mismatch'
  ?(english?'One-time import. Select the folder again to update your position.':'本次为单次读取，重新选择截图目录即可更新位置。')
  :locationHints[tracking][Number(english)]
 const locateLabel=english?'Locate me':'定位到我'
 const locateHint=actor?`${english?'Last screenshot':'上次截图'} / X ${actor.x.toFixed(1)}  Z ${actor.z.toFixed(1)}`:positionState+' / '+positionHint
 const displayTitle=english?'Display':'视图开关'
 function option(id:string,label:string,value:boolean,change:(v:boolean)=>void,tail?:React.ReactNode,disabled=false){
  return <div className="displayOption"><label htmlFor={id}>{label}</label>{tail}
   <Switch.Root id={id} disabled={disabled} className="switch" checked={value} onCheckedChange={change} aria-label={label}><Switch.Thumb/></Switch.Root>
  </div>
 }
 const overview:View={...view,...home,pois:[],trail:true,door:undefined,replayCuts:undefined}
 const turn=leg?.edges.find(e=>e.kind==='bridge'||e.kind==='stairs')
 return <>
 <OverlayLayoutManager className="viewport" storageKey={mapLayoutKey} defaults={mapDefaults} en={english} active={!hidden&&!replay}>
 <MapCanvas regionTitle={regionName(entries,key,english)} routeSlot={setRouteSlot} cameraControls={!replay&&<div className="cameraControls">
 <Tooltip side="bottom" content={locateHint}>
  <Button id="locate-me" data-state={tracking} aria-label={locateLabel+' / '+locateHint} aria-pressed={!!actor&&view.follow}
   onClick={()=>actor?update({x:actor.x,z:actor.z,follow:true,range:Math.min(80,view.range)}):nlToast(locateHint)}>
   <LocateFixed/>
  </Button>
 </Tooltip>
 <Button title={english?'Reset view':'重置视角'} onClick={()=>{focusPin(undefined);update({...home,door:undefined,replayCuts:undefined})}}><ScanLine/></Button>
 <Button id="map-help" aria-controls="map-guide" aria-label={english?'Map controls':'地图操作'} title={english?'Map controls  ?':'地图操作  ?'} aria-expanded={helpOpen} onClick={()=>togglePanel('help')}>?</Button>
 </div>} keyNames={keyNames} load={pack.load} quests={quests} tools={tools} calibrate={btr.mark} onNavStatus={setNavStatus} replay={replay} locks={replay?[]:locks} btr={replay?undefined:btr.layer} station={id=>{btr.choose(id);if(!btrOpen)togglePanel('btr')}} loot={replay?[]:loot.matches} required={loot.required} lootEntries={loot.entries} taskNotes={loot.taskNotes} {...{bundle,binary,hidden}} {...(replay?{
  routing:false,view:replayView??overview,update:(q:Partial<View>)=>pan(v=>({...v??overview,...q})),goals:archived,actor:samples.at(-1)??null,history:samples
 }:{routing,view,update,goals:visibleGoals,route,pin:taskPins?pin:undefined,actor,history})}/>
 {replay?<ReplayBar raid={replay} tasks={tasks} exit={leave} step={step} seek={seek}/>:<>
 {<OverlayWindow label={english?'Map tools':'地图工具'}>
 <div className="mapRegion"><Region current={key} entries={entries} en={english} open={open}/></div>
 <div className="tool" role="group" aria-label={english?'Map tools':'地图工具'}>
 <Button id="map-tasks" className="toolTasks" title={english?'Map tasks':'本图任务'} aria-expanded={tasksOpen} onClick={()=>togglePanel('tasks')}>
  <Flag/>{english?'Map tasks':'本图任务'}{goalCount>0&&<small>{goalCount} / {goals.length}</small>}
 </Button>
 <Button id="dock" title={uiText("图层筛选")+'  ]'} aria-expanded={layers} onClick={()=>togglePanel('layers')}><Layers3/>{english?'Layers':'图层'}</Button>
 <span className="pinSlot"/>
 <Button id="map-display" aria-expanded={!!display} aria-label={displayTitle} title={displayTitle} onClick={()=>togglePanel('display')}><SlidersHorizontal/>{english?'View':'视图'}</Button>
</div></OverlayWindow>}
 {routeSlot&&createPortal(<Button disabled={noGraph||!!data.raster} title={uiText(noGraph?"此地图暂无路线数据":data.raster?"瓦片底图缺少可通行边界":routing?'收起路线':'规划路线')} id="plan" onClick={()=>plan(!routing)} aria-pressed={routing}><Route/>{routing?(english?'Close route':'收起路线'):(english?'Plan route':'规划路线')}</Button>,routeSlot)}
 <Presence exit={130}>{helpOpen&&<MapHelp hasBtr={!!network} close={()=>togglePanel('help')}/>}</Presence>
 <Presence exit={120}>{pin&&<div className="inspect" data-corner="top"><Button onClick={()=>focusPin(undefined)} aria-label={uiText("关闭目标详情")}>×</Button><small>{uiText(goalLocation({...pin,place:taskPlace(pin,placeLocale()==='en')}))}{uiText(pin.candidate?'　候选':'')}</small><h2>{uiText(pin.name)}</h2>
 {pin.keys.length||pin.nearby.length?<p>{uiText(pin.keys.length?'需要 '+pin.keys.join('、'):'附近锁房 '+pin.nearby.join('、'))}</p>:null}
 <small>X {pin.x.toFixed(1)}　Z {pin.z.toFixed(1)}</small>{<WikiGuide taskId={pin.task} link={tasks.find(t=>t.id===pin.task)?.wikiLink}/>}</div>}</Presence>
 {routing?<div className="navbox" data-corner="bottom">
 <div className="flex items-center gap-2"><Route/> <small>{uiText("下一目标　 /")}　 {goals.length} {uiText("个位置")}</small><strong id="distance">{busy?'…':leg?Math.round(leg.meters)+' m':'—'}</strong></div>
 <h2>{uiText(warning||(!pos?'等待位置':next?.name||(busy?'计算中':goals.length?'暂无可达目标':'未选择任务')))}</h2>
 <p>{uiText(next&&goalLocation({...next,place:taskPlace(next,placeLocale()==='en')}))}{next?.approachFloor?(english?' / Perimeter only':' / 仅引导至楼外'):''}　{uiText(turn?.kind==='bridge'?'经海关大桥':turn?'经楼梯换层':'')}</p>
 {pos&&<div className="metrics">{uiText("全程")} {Math.round(route?.direct.meters||0)} m <small>{uiText(route&&!route.exact?'近似排序 ':'')}{uiText(busy?'更新中':route?.blocked.length?'部分未连通':'')}</small></div>}
 </div>:null}
 <div className="raidButtons" data-secondary="">
 {(tools.count+Number(!!btr.layer?.sight)>0)&&<button className="clearRaid" onClick={()=>tools.clear(english?'Cleared':'已清空',btr.clear())}>{english?'Clear':'清空标记'} ({tools.count+Number(!!btr.layer?.sight)})</button>}
 </div>
 {command&&items&&<LootModal {...{tasks,get,log}} data={items} map={key} levels={levels} names={names} control={loot} close={()=>setCommand(false)} apply={pins=>{
  loot.set(prev=>({...prev,disabled:{},pins,query:'',lookup:undefined}))
  if(!layers)togglePanel('layers')
  setCommand(false)
 }}/>}
 <Presence exit={130}>{display&&<div className="mapDock rail scroll" data-drawer="map-tools" id="display-panel">
 <div className="displayHome">
 <h2>{displayTitle}</h2>
 {capabilities.gameSync&&<>
 {option('local-position',positionLabel,live,toggle,<small id="location-status" data-state={tracking} role="status">{positionState}</small>,tracking==='unavailable')}
 <small className="locationNote">{positionHint}</small>
 </>}
 <label className="cutRadius"><span>{english?'Cutaway radius':'透视圈半径'}</span><input type="range" min="18" max="25" value={view.cutRadius??20} onChange={e=>update({cutRadius:Number(e.target.value)})}/><output>{view.cutRadius??20} m</output></label>
 {option('trail',english?'Trail':'足迹',view.trail,trail=>update({trail}),history.length>0&&<Button id="clear-trail" onClick={()=>trail([])}>{english?'Clear':'清空'} {history.length}</Button>)}
 {native&&<>
 {option('map-coating',english?'Winter':'冬季雪景',winter,setWinter)}
 {!!native.plants.length&&option('vegetation',english?'Vegetation':'植被',view.pois.includes('vegetation'),()=>showPoi('vegetation'),<kbd>V</kbd>)}
 {option('door-frames',english?'Door colors':'门体着色',!view.pois.includes('hide-doors'),()=>showPoi('hide-doors'))}
 {option('wall-reveal',english?'Lower front walls':'前景墙让位',!view.pois.includes('no-peel'),()=>showPoi('no-peel'))}
 <div className="displayAdvanced" title={english?'Estimated player reachability. Some routes require keys or switches.':'玩家可达区域估算，部分路线需要钥匙或开启机关。'}>
 {option('ai-nav',english?'Player navigation':'玩家可达导航',view.pois.includes('ai-nav'),()=>showPoi('ai-nav'),<small>{navStatus==='loading'?(english?'Loading':'加载中'):navStatus==='error'?(english?'Unavailable':'暂不可用'):(english?'Adv':'进阶')}</small>)}
 </div>
 <BoundaryOptions english={english} winter={winter}/>
 </>}
 </div>
 </div>}</Presence>
 <Presence exit={130}>{btrOpen&&network&&<div className="mapDock scroll" data-drawer="map-tools" id="btr-panel" data-paired={layers}><BtrPanel data={network} control={btr} close={()=>togglePanel('btr')}/></div>}</Presence>
 <Presence exit={150}>{layers&&<div className="mapDock rail scroll" data-drawer="map-tools" id="filter-panel">
 <LootBar control={loot} open={()=>setCommand(true)}/>
 <section className="layerFilters" aria-labelledby="layers-heading">
 <h2 id="layers-heading"><Layers3/>{english?"Tactical":"战术点位"}</h2>
 {(!!sides.length||!!bundle.transits?.length)&&<div className="layerGroup">
 <h3>{uiText("撤离点")} {native&&<button type="button" id="exit-zones" aria-pressed={view.pois.includes('exit-zones')} onClick={()=>showPoi('exit-zones')}>{english?'Always show zones':'常显撤离区'}</button>} <small id="exit-count">{exits.filter(p=>p.exits?.some(e=>view.pois.includes(e.faction||'unknown'))).length} / {exits.length}</small></h3>
 <div className="row exitOptions" role="group" aria-label={uiText("按阵营显示撤离点")}>{sides.map(({key:k,count})=>
  <Button key={k} id={'exit-'+k} aria-pressed={view.pois.includes(k)} onClick={()=>showPoi(k)}>
   <LegendIcon name={k}/>{uiText(k==='shared'?'公共/合作':k==='unknown'?'未标注':k.toUpperCase())} <small>{count}</small>
  </Button>)}
 {!!bundle.transits?.length&&<Button id="exit-transit" aria-pressed={view.pois.includes('transit')} onClick={()=>showPoi('transit')}><LegendIcon name="transit"/>{english?'Transit':'转移'} <small>{bundle.transits?.length??0}</small></Button>}</div>
 </div>}
 <div className="tacticalKeys"> <Button id="task-pins" aria-pressed={taskPins} onClick={()=>showPoi('hide-task-pins')}>{english?'Task pins':'任务标点'}</Button> {network&&<Button id="map-btr" aria-label={english?'BTR routes':'BTR 线路'} title={english?'BTR routes  [':'BTR 线路  ['} data-active={!!btr.layer?.roads.length} aria-expanded={btrOpen} onClick={()=>togglePanel('btr')}><Truck/>BTR</Button>}
 </div>
 {!!documents.s2.length&&<DocumentFilters points={documents.s2} pois={view.pois} toggle={showPoi} reference={documents.reference}
  selectAll={(ids,on)=>setView(v=>({...v,pois:setDocumentSelection(v.pois,ids,on)}))}/>}
 <DoorFilter key={key+(target?.door??'')} groups={groups} keys={doorKeys} en={english} on={view.pois.includes('lock')} toggle={()=>showPoi('lock')}
  expanded={filter.expanded} expand={()=>setFilter({...filter,expanded:!filter.expanded})} select={selectKeys}/>
 {native&&<>
 {!!native.play.spawns.length&&<div className="layerGroup v3Controls"><h3>{english?"Player Spawns":"玩家出生"}</h3>
 <div className="row poi spawnOptions">{(["spawn-pmc","spawn-scav"] as const).map(id=>{
 const count=native.play.spawns.filter(p=>p.type===id).length
 return count?<Button key={id} id={id} aria-pressed={view.pois.includes(id)} onClick={()=>showPoi(id)}><LegendIcon name={id}/>{id==="spawn-pmc"?"PMC":english?"Player Scav":"玩家 Scav"} <small>{count}</small></Button>:null
 })}</div></div>}
 {forceKeys.some(k=>forces[k])&&<div className="layerGroup v3Controls"><h3>{english?"Hostile Forces":"敌对势力"}</h3>
 <div className="row poi spawnOptions">{forceKeys.filter(k=>forces[k]).map(k=>{
 const id="spawn-"+k
 return <Button key={id} id={id} style={{"--tint":factions[k][2]} as React.CSSProperties} aria-pressed={view.pois.includes(id)} onClick={()=>showPoi(id)}>{factions[k][english?1:0]} <small>{forces[k]}</small></Button>
 })}</div></div>}
 {!!(native.play.mines.length||native.play.hazards.some(h=>h.group==="Minefield"||h.group==="SniperFiringZone"))&&<div className="layerGroup v3Controls">
 <h3>{english?'Danger zones':'危险区'}</h3>
 <div className="row poi">{['mine','sniper'].map(k=>{
  const mine=k==='mine',id='hide-'+k
  const count=native.play.hazards.filter(h=>h.group===(mine?'Minefield':'SniperFiringZone')).length+(mine?native.play.mines.length:0)
  return count?<Button key={k} id={'risk-'+k} disabled={!count} aria-pressed={!!count&&!view.pois.includes(id)} onClick={()=>showPoi(id)}><i className={k}/>{mine?(english?'Mines':'地雷'):(english?'Snipers':'狙击区')} <small>{count}</small></Button>:null
 })}</div></div>}</>}
 <LootFilters control={loot} counts={bundle.lootCounts}/>
 {!!documents.history.length&&<DocumentFilters points={documents.history} pois={view.pois} toggle={showPoi}/>}
 </section>
 </div>}</Presence>
 <Presence exit={150}>{tasksOpen&&<div className="mapDock rail scroll" data-drawer="map-tools" id="task-panel"><section><h2><Flag/>{english?'Map tasks':'本图任务'} <small>{goals.length}</small></h2>
 <LogSync log={log} sync={sync} place="map"/>
 <LocalObjectives tools={tools} marks={marks} en={english} q={quests} sites={native?.sites??[]} jump={(p,highlight)=>{focusPin(highlight?p:undefined);tools.fly({...p})}}/>
 {routing&&!!route?.blocked.length&&<p className="warning">{route.blocked.length} {uiText("个位置未连通，仍保留在清单")}</p>}
 </section>
 </div>}</Presence>
 </>}
 </OverlayLayoutManager></>
}
const root=createRoot(document.getElementById('root')!)
if(shell&&(window as Window&{__NORTHLINE_REFERENCE__?:boolean}).__NORTHLINE_REFERENCE__)root.render(<ReferenceBar core={shell.core}/>)
else if(capabilities.gameSync&&firstVisit(preferencesStore,progressKey))void guide()
else start()

async function guide(){
 const {Welcome}=await import('./Welcome')
 root.render(<Welcome enter={start}/>)
}
window.addEventListener('northline-welcome',guide)
function start(){
 void Promise.all([file<{maps:MapEntry[]}>('manifest'),file<Task[]>('tasks'),capabilities.gameSync?blank:file<Log>('progress'),loadIcons()]).then(([m,t,l])=>root.render(<App entries={m.maps} tasks={t} initial={l}/>)).catch(e=>root.render(<div className="pad">{uiText("地图数据不可用")}　{String(e)}</div>))
}
