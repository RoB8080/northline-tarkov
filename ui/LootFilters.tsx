import {loadLootPrefs,saveLootPrefs} from './map-preferences'
import {useLocale} from './Language'
import {locations} from './loot-index'
import {balance,type Catalog,type Entry} from './item-index'
import {LootCommandExplorer} from './LootCommandExplorer'
import {LootArt} from './LootCard'
import {goalDone} from './objectives'
import {taskName,uiText} from './i18n'
import {useState,useEffect,useMemo,useRef} from 'react'
import {floating,useMirror} from './mirror'
import {Search,X} from 'lucide-react'
import {LegendIcon} from './LegendIcon'
import {Button} from './components/ui/button'
import {ordinaryLoot} from './seasonal'
import {off,categories,groups,filterLoot,needs,questItems,type Counts,type Group,type Filter,type LootPack} from './loot'
import type {Task,Status,Log} from './types'

export function useLoot(key:string,tasks:Task[],log:Log,get:(id:string)=>Status,revision=0,items?:Entry[]){
 const mirrored=useMirror()
 const [local,set]=useState<Filter>(()=>loadLootPrefs()),[loaded,save]=useState<LootPack>(),[error,fail]=useState(false)
 const pack=loaded?.key===key?loaded:undefined
 const filter=mirrored?.filter??local
 useEffect(()=>{
  if(!floating)saveLootPrefs({enabled:local.enabled})
 },[local.enabled])
 useEffect(()=>{save(undefined);fail(false)},[revision,key])
 useEffect(()=>{set(f=>f.lookup||f.pins.length||f.query?{...off,enabled:f.enabled}:f)},[key])
 const active=tasks.filter(t=>get(t.id)==='active').map(t=>t.id).join(',')
 const required=useMemo(()=>needs(tasks,get,log.objectives),[tasks,active,log.objectives])
 const quest=useMemo(()=>questItems(key,tasks,get,log.objectives),[key,tasks,active,log.objectives])
 const enabled=!!filter.lookup||quest.size>0||filter.enabled.length>0||filter.pins.length>0||!!filter.query
 useEffect(()=>{
  if(!enabled||pack)return
  const ctrl=new AbortController()
  fail(false)
  fetch('./maps/'+key+'.loot.json',{signal:ctrl.signal,cache:'no-store'}).then(async r=>{
   if(!r.ok)throw Error(String(r.status))
   const data:LootPack=await r.json()
   if(data.key!==key)throw Error('Map mismatch')
   if(!ctrl.signal.aborted)save(data)
  }).catch(()=>{if(!ctrl.signal.aborted)fail(true)})
  return ()=>ctrl.abort()
 },[key,enabled,pack,revision])
 const language=useLocale()
 const ordinary=useMemo(()=>pack&&ordinaryLoot(pack.points),[pack])
 const points=useMemo(()=>language==='en'?ordinary?.map(p=>({...p,name:uiText(p.name),items:p.items.map(i=>({...i,name:uiText(i.name)}))})):ordinary,[ordinary,language])
 const entries=useMemo(()=>new Map(items?.map(i=>[i.id,i])),[items])
 const firNotes=useMemo(()=>{
  const notes=new Map<string,string[]>()
  for(const task of tasks)if(get(task.id)==='active')for(const goal of task.goals){
   if(!goal.fir||goalDone(log,task.id,goal.id))continue
   for(const id of goal.itemIds)notes.set(id,[...notes.get(id)??[],taskName(task.id,task.name)+(goal.count?' ×'+goal.count:'')])
  }
  return notes
 },[tasks,active,log.objectives,language])
 // Typing into a closed layer only updates suggestions, not the render cache.
 const {enabled:groups,pins}=filter
 const query=groups.includes('loose')?filter.query:''
 const matches=useMemo(()=>filterLoot(points||[],{enabled:groups,pins,query,disabled:filter.disabled,lookup:filter.lookup},required,quest),[filter.disabled,filter.lookup,points,groups,pins,query,required,quest])
 return {entries,firNotes,points,filter,set,ready:!!pack,error,required,matches}
}

type Control=ReturnType<typeof useLoot>
export function LootFilters({control,counts}:{control:Control;counts:Counts}){
 const en=useLocale()==='en'
 const {filter:{enabled},set}=control
 function option(k:Group){
  if(!counts[k])return null
  return <Button id={'loot-'+k} key={k} aria-pressed={enabled.includes(k)} onClick={()=>set(f=>({...f,enabled:enabled.includes(k)?enabled.filter(g=>g!==k):[...enabled,k]}))}>
   <LegendIcon name={k}/>{uiText(groups[k])}<small>{counts[k]}</small>
  </Button>
 }
 return <div className="layerGroup lootFilter" data-loot-ready={control.ready}>
  <h3>{en?'Loot':'物资'}</h3>
  <div className="lootOptions">{option('loose')}{categories.filter(k=>k!=='loose').map(option)}</div>
 </div>
}

export function LootBar({control,open}:{control:Control;open:()=>void}){
 const en=useLocale()==='en'
 const {filter,set,points,entries}=control
 const {pins,disabled}=filter
 const totals=useMemo(()=>{
  if(!pins.length)return [0,0]
  const hits=filterLoot(points??[],{...off,pins},new Map())
  const n=hits.filter(h=>h.group==='loose').length
  return [n,hits.length-n]
 },[pins,points])
 const mask=disabled?.[pins[0]]??0
 function remove(id?:string){set(f=>({...f,pins:id?pins.filter(k=>k!==id):[],disabled:id?f.disabled:{}}))}
 return <div className="lootBar">
  <button id="search-loot" onClick={open}><Search size={15}/>{en?'Search loot':'搜索物资'}<kbd>{/Mac/.test(navigator.platform)?'⌘K':'Ctrl K'}</kbd></button>
  {!!pins.length&&<>
   <div className="pinTray"><div>{pins.map(id=><button key={id} title={entries.get(id)?.name[en?1:0]} onClick={()=>remove(id)}><LootArt item={entries.get(id)}/><span>{entries.get(id)?.name[en?1:0]}</span><X size={12}/></button>)}</div>
   <button onClick={()=>remove()}>{en?'Clear':'清空'}</button></div>
   <div className="sourceSwitch">{totals.map((n,j)=><button key={j} disabled={!n} aria-pressed={!!n&&!(mask&(1<<j))}
    onClick={()=>set(f=>({...f,disabled:Object.fromEntries(pins.map(id=>[id,mask^(1<<j)]))}))}>
    {(en?['Loose','Containers']:['散落','容器'])[j]} {n}</button>)}</div>
   {control.error&&<small>{en?'Loot unavailable':'物资读取失败'}</small>}
  </>}
 </div>
}

export function LootModal({map,data,names,levels,control,close,apply,tasks,get,log}:{tasks:Task[];get:(id:string)=>Status;log:Log;map:string;data:Catalog;names:Record<string,string>;levels:Record<string,number>;control:Control;close:()=>void;apply:(ids:string[])=>void}){
 const spots=useMemo(()=>locations(data.spots),[data])
 const status=tasks.map(t=>get(t.id)).join(',')
 const totals=useMemo(()=>balance(data,levels,get,log.objectives,new Set(tasks.map(t=>t.id))),[data,levels,status,tasks,log.objectives])
 const fir=useMemo(()=>new Set(control.firNotes.keys()),[control.firNotes])
 return <LootCommandExplorer mode="map-modal" pins={control.filter.pins} {...{map,data,names,totals,spots,fir,close,apply}}/>
}
