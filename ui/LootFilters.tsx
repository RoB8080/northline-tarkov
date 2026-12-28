import {loadLootPrefs,saveLootPrefs} from './map-preferences'
import {useLocale} from './Language'
import {uiText} from './i18n'
import {useState,useEffect,useMemo,useRef} from 'react'
import {floating,useMirror} from './mirror'
import {Search} from 'lucide-react'
import {LegendIcon} from './LegendIcon'
import {Button} from './components/ui/button'
import {ordinaryLoot} from './seasonal'
import {looseCatalog,suggestions,categories,groups,filterLoot,needs,questItems,type Counts,type Group,type Filter,type LootPack} from './loot'
import type {Task,Status,Log} from './types'

export function useLoot(key:string,tasks:Task[],log:Log,get:(id:string)=>Status,revision=0){
 const mirrored=useMirror()
 const [local,set]=useState<Filter>(()=>loadLootPrefs()),[loaded,save]=useState<LootPack>(),[error,fail]=useState(false)
 const pack=loaded?.key===key?loaded:undefined
 const [searching,search]=useState(false)
 const filter=mirrored?.filter??local
 useEffect(()=>{
  if(!floating)saveLootPrefs({enabled:local.enabled,highlight:local.highlight})
 },[local.enabled,local.highlight])
 useEffect(()=>{save(undefined);fail(false)},[revision,key])
 useEffect(()=>{set(f=>f.lookup?{...f,lookup:undefined}:f)},[key])
 const active=tasks.filter(t=>get(t.id)==='active').map(t=>t.id).join(',')
 const required=useMemo(()=>needs(tasks,get,log.objectives),[tasks,active,log.objectives])
 const quest=useMemo(()=>questItems(key,tasks,get,log.objectives),[key,tasks,active,log.objectives])
 const enabled=!!filter.lookup||quest.size>0||filter.highlight||filter.enabled.length>0||searching||filter.pins.length>0||!!filter.query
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
 const catalog=useMemo(()=>looseCatalog(points||[]),[points])
 // Typing into a closed layer only updates suggestions, not the render cache.
 const {enabled:groups,highlight,pins}=filter
 const query=groups.includes('loose')?filter.query:''
 const matches=useMemo(()=>filterLoot(points||[],{enabled:groups,highlight,pins,query,lookup:filter.lookup},required,quest),[filter.lookup,points,groups,highlight,pins,query,required,quest])
 return {catalog,searching,search,filter,set,ready:!!pack,error,required,matches}
}

export function LootFilters({control,counts}:{control:ReturnType<typeof useLoot>;counts:Counts}){
 const {filter,set,ready,error,matches}=control
 const {enabled,pins,highlight}=filter
 const loose=enabled.includes('loose')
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
   <h3>{uiText("散落物资")} <small id="loot-status">{uiText((loose||pins.length||highlight)&&ready?matches.filter(p=>p.group==='loose').length+' 个位置':loose||pins.length||highlight?'加载中':'已关闭')}</small></h3>
   <div className="loose"><Button id="loot-loose" aria-pressed={loose} onClick={()=>flip('loose')}><LegendIcon name="loose"/>{uiText("散落物资")} <small>{counts.loose}</small></Button>
    <Button id="loot-needs" aria-pressed={highlight} onClick={()=>set({...filter,highlight:!highlight})}><LegendIcon name="needs"/>{uiText("任务需求")} {highlight?matches.filter(p=>p.needed).length:''}</Button></div>
   <ItemPicker control={control}/>
   {(error||(enabled.length>0||highlight)&&!ready)&&<div className="lootHint">{uiText(error?'加载失败，请重新打开':'读取中…')}</div>}
  </div>
 </>
}

function ItemPicker({control}:{control:ReturnType<typeof useLoot>}){
 const {filter,set,catalog,required,searching,search,ready,error}=control
 const {query,pins}=filter
 const [index,select]=useState(0)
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
  set(last=>({...last,query:'',pins:[...new Set([...last.pins,id])]}))
  select(0)
  search(false)
 }
 function change(value:string){
  set(last=>({...last,query:value}))
  select(0)
  open()
 }
 const list=useRef<HTMLDivElement>(null)
 useEffect(()=>{
  if(searching&&current>=0)list.current?.children[current]?.scrollIntoView({block:'nearest'})
 },[current,searching,query])
 return <>
  <div className="itemPicker" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))search(false)}}>
   <div className="search"><Search/>
    <input id="loot-search" ref={input} role="combobox" autoComplete="off" aria-label={uiText("搜索本图散落物品")}
     aria-expanded={searching} aria-controls="loose-results" aria-autocomplete="list"
     aria-activedescendant={searching&&current>=0?rowId(current):undefined}
     placeholder={uiText("搜索并钉选本图散落物品")} value={query} onFocus={open} onClick={open}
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
   {searching&&<div id="loose-results" ref={list} className={up?'above':''} role="listbox" aria-label={uiText("候选刷新物品")}>
    {!results.length&&<div className="emptyItem">{uiText(error?'加载失败，请重新打开':!ready?'读取中…':query?'无匹配物品':'无可钉选物品')}</div>}
    {results.map(({itemId,name,count},i)=>
     <div key={itemId} id={rowId(i)} role="option" aria-selected={i===current} title={uiText(name)}
      onMouseDown={e=>e.preventDefault()} onClick={()=>choose(itemId)}>
      <span>{uiText(name)}</span>{required.has(itemId)&&<em>{uiText(required.get(itemId)?'任务 FIR':'任务')}</em>}<small>{count} {uiText("处")}</small>
     </div>)}
   </div>}
  </div>
  {pins.length>0&&<div className="itemPins">
   {pins.map(id=>{
    const item=catalog.get(id)
    return item&&<div className="itemPin" key={id}><LegendIcon name="pinned"/><span title={uiText(item.name)}>{uiText(item.name)}</span>
     <b>({item.count})</b><Button aria-label={uiText('取消钉选'+item.name)} onClick={()=>set(last=>({...last,pins:last.pins.filter(k=>k!==id)}))}>×</Button></div>
   })}
   <Button className="clearPins" onClick={()=>set(last=>({...last,pins:[]}))}>{uiText("清空钉选")}</Button>
  </div>}
 </>
}
