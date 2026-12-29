import {loadLootPrefs,saveLootPrefs} from './map-preferences'
import {useLocale} from './Language'
import {addContainers} from './loot-index'
import type {Entry} from './item-index'
import {LootArt} from './LootCard'
import {goalDone} from './objectives'
import {taskName,uiText} from './i18n'
import {useState,useEffect,useMemo,useRef} from 'react'
import {floating,useMirror} from './mirror'
import {Search} from 'lucide-react'
import {LegendIcon} from './LegendIcon'
import {Button} from './components/ui/button'
import {ordinaryLoot} from './seasonal'
import {off,looseCatalog,suggestions,categories,groups,filterLoot,needs,questItems,type Counts,type Group,type Filter,type LootPack} from './loot'
import type {Task,Status,Log} from './types'

export function useLoot(key:string,tasks:Task[],log:Log,get:(id:string)=>Status,revision=0,items?:Entry[]){
 const mirrored=useMirror()
 const [local,set]=useState<Filter>(()=>loadLootPrefs()),[loaded,save]=useState<LootPack>(),[error,fail]=useState(false)
 const pack=loaded?.key===key?loaded:undefined
 const [searching,search]=useState(false)
 const filter=mirrored?.filter??local
 useEffect(()=>{
  if(!floating)saveLootPrefs({enabled:local.enabled})
 },[local.enabled])
 useEffect(()=>{save(undefined);fail(false)},[revision,key])
 useEffect(()=>{set(f=>f.lookup||f.pins.length||f.query?{...off,enabled:f.enabled}:f)},[key])
 const active=tasks.filter(t=>get(t.id)==='active').map(t=>t.id).join(',')
 const required=useMemo(()=>needs(tasks,get,log.objectives),[tasks,active,log.objectives])
 const quest=useMemo(()=>questItems(key,tasks,get,log.objectives),[key,tasks,active,log.objectives])
 const enabled=!!filter.lookup||quest.size>0||filter.enabled.length>0||searching||filter.pins.length>0||!!filter.query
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
 const catalog=useMemo(()=>addContainers(looseCatalog(points||[]),points||[],entries,language==='en'),[points,entries,language])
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
 return {entries,firNotes,catalog,searching,search,filter,set,ready:!!pack,error,required,matches}
}

export function LootFilters({control,counts}:{control:ReturnType<typeof useLoot>;counts:Counts}){
 const {filter,set,ready,error,matches}=control
 const {enabled,pins}=filter
 const loose=enabled.includes('loose')
 const pinned=!!filter.lookup||pins.some(id=>control.catalog.has(id))
 const status=pinned?matches.filter(p=>p.pinned.length).length:matches.filter(p=>p.group==='loose').length
 function flip(k:Group){
  set(last=>{
   const was=last.enabled.includes(k)
   const enabled=was?last.enabled.filter(x=>x!==k):[...last.enabled,k]
   return {...last,enabled}
  })
 }
 return <>
  <div className="layerGroup lootFilter" data-loot-ready={ready}>
   <h3>{uiText("物资容器")} <small>{enabled.filter(k=>k!=='loose').length} / {categories.length-1}</small></h3>
   <div className="lootOptions">{categories.filter(k=>k!=='loose').map(k=>{
    return <Button key={k} id={'loot-'+k} aria-pressed={enabled.includes(k)} onClick={()=>flip(k)}>
     <LegendIcon name={k}/>{uiText(groups[k])}<small>{counts[k]}</small></Button>
   })}</div>
  </div>
  <div className="layerGroup lootFilter">
   <h3>{uiText("散落物资")} <small id="loot-status">{uiText((loose||pinned)&&ready?status+' 个位置':loose||pinned?'加载中':'已关闭')}</small></h3>
   <div className="loose"><Button id="loot-loose" aria-pressed={loose} onClick={()=>flip('loose')}><LegendIcon name="loose"/>{uiText("散落物资")} <small>{counts.loose}</small></Button></div>
   <ItemPicker control={control}/>
   {(error||enabled.length>0&&!ready)&&<div className="lootHint">{uiText(error?'加载失败，请重新打开':'读取中…')}</div>}
  </div>
 </>
}

function ItemPicker({control}:{control:ReturnType<typeof useLoot>}){
 const {filter,set,catalog,required,searching,search,ready,error}=control
 const {query,pins}=filter
 const en=useLocale()==='en'
 const placeholder=en?'Search loose & container loot':'搜索散落与容器物资'
 const [index,select]=useState(0)
 const [limit,showMore]=useState(60)
 const [up,above]=useState(false)
 const input=useRef<HTMLInputElement>(null)
 const results=useMemo(()=>suggestions(catalog,query,required,pins),[catalog,query,required,pins])
 const current=Math.min(index,results.length-1)
 const rowId=(i:number)=>'loose-item-'+i
 function open(){
  const rect=input.current!.getBoundingClientRect()
  above(rect.bottom+238>window.innerHeight&&rect.top>238)
  search(true)
 }
 function choose(id:string){
  set(last=>({...last,query:'',disabled:{...last.disabled,[id]:0},pins:[...new Set([...last.pins,id])]}))
  select(0)
  search(false)
  input.current?.blur()
  requestAnimationFrame(()=>input.current?.closest('.lootFilter')?.scrollIntoView({block:'nearest'}))
 }
 function change(value:string){
  set(last=>({...last,query:value}))
  select(0)
  showMore(60)
  if(list.current)list.current.scrollTop=0
  open()
 }
 const list=useRef<HTMLDivElement>(null)
 useEffect(()=>{
  if(current>=limit){showMore(current+60);return}
  if(searching&&current>=0)list.current?.children[current]?.scrollIntoView({block:'nearest'})
 },[current,searching,query,limit>current])
 return <>
  <div className="itemPicker" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))search(false)}}>
   <div className="search"><Search/>
    <input id="loot-search" ref={input} role="combobox" autoComplete="off" aria-label={placeholder}
     aria-expanded={searching} aria-controls="loose-results" aria-autocomplete="list"
     aria-activedescendant={searching&&current>=0?rowId(current):undefined}
     placeholder={placeholder} value={query} onFocus={open} onClick={open}
     onChange={e=>change(e.target.value)} onKeyDown={e=>{
      if(e.nativeEvent.isComposing)return
      if(e.key==='Escape'){search(false);return}
      if(e.key==='ArrowDown'||e.key==='ArrowUp'){
       e.preventDefault()
       if(!searching){open();return}
       select(Math.max(0,Math.min(results.length-1,current+(e.key==='ArrowDown'?1:-1))))
      }
      if(searching&&e.key==='Enter'&&results[current]){
       e.preventDefault()
       choose(results[current].itemId)
      }
     }}/>
    {query&&<Button aria-label={uiText("清空搜索")} onClick={()=>{input.current?.focus();change('')}}>{uiText("清空")}</Button>}
   </div>
   {searching&&<div id="loose-results" ref={list} onScroll={e=>{const el=e.currentTarget;if(el.scrollTop+el.clientHeight>=el.scrollHeight-100&&limit<results.length)showMore(n=>n+60)}} className={up?'above':''} role="listbox" aria-label={uiText("候选刷新物品")}>
    {!results.length&&<div className="emptyItem">{uiText(error?'加载失败，请重新打开':!ready?'读取中…':query?'无匹配物品':'无可钉选物品')}</div>}
    {results.slice(0,limit).map(({itemId,name,count,containers},i)=>
     <div key={itemId} id={rowId(i)} role="option" aria-selected={i===current} title={uiText(name)}
      onMouseDown={e=>e.preventDefault()} onClick={()=>choose(itemId)}>
      <LootArt item={control.entries.get(itemId)}/><span title={name}>{name}</span>
      {!!count&&<small>{en?'Loose':'散落'} {count}</small>}{!!containers&&<small className="boxCount">{en?'Containers':'容器'} {containers}</small>}
     </div>)}
   </div>}
  </div>
  <LootPins control={control}/>
 </>
}

export function LootPins({control,focused=false}:{control:ReturnType<typeof useLoot>;focused?:boolean}){
 const {catalog,filter,set,entries}=control,en=useLocale()==='en'
 const slot=useRef<HTMLDivElement>(null)
 useEffect(()=>{if(focused&&slot.current?.parentElement)slot.current.parentElement.scrollTop=0},[focused,filter.lookup])
 const ids=focused&&filter.lookup?[filter.lookup.id]:filter.pins.filter(id=>id!==filter.lookup?.id&&catalog.has(id))
 if(!ids.length)return null
 return <div ref={slot} className={focused?'lootFocus':'itemPins'}>{ids.map(id=>{
  const row=catalog.get(id),name=row?.name??filter.lookup?.name[en?1:0],mask=filter.disabled?.[id]??0
  return <div className="itemPin" key={id}><section><LootArt item={entries.get(id)}/><span title={name}>{name}</span>
   <button aria-label={(en?'Unpin ':'取消钉选')+name} onClick={()=>set(f=>({...f,query:'',lookup:focused?undefined:f.lookup,pins:f.pins.filter(k=>k!==id)}))}>×</button></section>
   <div>{[row?.count,row?.containers].map((n,i)=><button key={i} disabled={!n} aria-pressed={!!n&&!(mask&(1<<i))}
    onClick={()=>set(f=>({...f,disabled:{...f.disabled,[id]:mask^(1<<i)}}))}>{(en?['Loose','Containers']:['散落','容器'])[i]} {n??0}</button>)}</div>
  </div>
 })}{ids.length>1&&<Button className="clearPins" onClick={()=>set(f=>({...f,query:'',pins:[]}))}>{en?'Clear pins':'清空钉选'}</Button>}</div>
}
