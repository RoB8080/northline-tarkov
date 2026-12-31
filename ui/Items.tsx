import {FirBadge} from './FirBadge'
import {Hideout,type HomePage} from './Hideout'
import {ItemSlot} from './ItemSlot'
import {ItemHoverCard} from './ItemHoverCard'
import {quotes} from './craft-plan'
import {Tabs} from './components/ui/tabs'
import {Button} from './components/ui/button'
import {useMarket} from './use-market'
import {browseLabels} from './loot-taxonomy'
import {layerActive} from './components/ui/layers'
import {Select} from './components/ui/select'
import {SearchField} from './components/ui/search-field'
import {useVirtualizer} from '@tanstack/react-virtual'
import './loot-command.css'
import {needs} from './loot'
import {LegendIcon} from './LegendIcon'
import {useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState,type ReactNode} from 'react'
import {ArrowUpRight,ArrowRight,Check,ChevronRight,ClipboardList,MapPin,MapPinned,Package,PackageOpen,RotateCcw,Wrench} from 'lucide-react'
import {useLocale} from './Language'
import {uiText} from './i18n'
import type {ItemJump,Log,Status,Task} from './types'
import type {Game} from './profile'
import {locations,lootRank,matchesDemand} from './loot-index'
import {normalize,terms,reference,compareValues,detailOptions,recipeGate,recipeIndex,type Recipe,type Ingredient,balance,itemSubtitle,perSlot,type Balance,type Catalog,type Demand,type Entry} from './item-index'
import './items.css'

type Props={itemJump?:ItemJump;ll:Record<string,number>;map:string;home:boolean;tab:(home:boolean)=>void;levels:Record<string,number>;save:(apply:(levels:Record<string,number>)=>Record<string,number>)=>void;game:Game;hidden:boolean;data:Catalog;tasks:Task[];log:Log;get:(id:string)=>Status;names:Record<string,string>;showTask:(id:string)=>void;showMap:(map:string,item:string,door?:boolean)=>void}
type Tr=(zh:string,en:string)=>string
const num=(n:number)=>n.toLocaleString('en-US')
const cash=(n?:number|null,currency='RUB')=>n!=null&&n>0?(currency==='EUR'?'€ ':currency==='USD'?'$ ':'₽ ')+num(n):'—'
function PriceStatus({market,t}:{market:ReturnType<typeof useMarket>;t:Tr}){
 const {loading,offline,fetchedAt,refresh}=market
 const [now,tick]=useState(Date.now)
 useEffect(()=>{
  const timer=setInterval(()=>tick(Date.now()),30000)
  return ()=>clearInterval(timer)
 },[])
 const status=(date:number,busy:boolean,failed:boolean)=>{
  if(busy)return t('刷新中','Refreshing')
  if(!date)return failed?t('离线，无缓存','Offline, no cache'):'—'
  const minutes=Math.floor((now-date)/60000)
  const time=minutes<1?t('刚刚','now'):minutes<60?t(minutes+' 分钟前',minutes+'m ago'):t(Math.floor(minutes/60)+' 小时前',Math.floor(minutes/60)+'h ago')
  return (failed?t('缓存 ','Cached '):'')+time
 }
 return <div className="marketStatus">
  <small role="status">
   <span title={fetchedAt?new Date(fetchedAt).toLocaleString():undefined}>{t('跳蚤 ','Flea ')}{status(fetchedAt,market.fleaLoading,offline)}</span>
   <span title={market.traderTime?new Date(market.traderTime).toLocaleString():undefined}>{t('商人 ','Trader ')}{status(market.traderTime,market.traderLoading,market.traderCached)}</span>
  </small>
  <Button variant="secondary" disabled={loading} onClick={()=>void refresh(true)}><RotateCcw size={12}/>{t('刷新价格','Refresh prices')}</Button>
 </div>
}
function keepSources(b:Balance|undefined,t:Tr){
 if(!b?.total)return []
 const task=b.total-b.needed
 return [task?t('任务 ','Tasks ')+num(task):'',b.needed?t('藏身处 ','Hideout ')+num(b.needed):''].filter(Boolean)
}

export function Items({itemJump,ll,map,data,game,home,tab,levels,save,hidden,tasks,log,get,names,showTask,showMap}:Props){
 const lang=useLocale()==='en'?1:0
 const t:Tr=(zh,en)=>lang?en:zh
 const [page,setPage]=useState<HomePage>('crafts')
 const market=useMarket(game,!hidden)
 const [station,jump]=useState('')
 const [checked,check]=useState(new Set<string>())
 const detail=useRef<HTMLDivElement>(null)
 const {items}=data
 const spots=useMemo(()=>locations(data.spots),[data.spots])
 const byId=useMemo(()=>new Map(items.map(i=>[i.id,i])),[items])
 const available=useMemo(()=>new Set(tasks.map(i=>i.id)),[tasks])
 const status=tasks.map(i=>get(i.id)).join(',')
 const totals=useMemo(()=>balance(data,levels,get,log.objectives,available),[levels,data,status,log.objectives,available])
 const [id,select]=useState(()=>items.find(i=>spots[i.id]&&totals.get(i.id)?.homeFir&&totals.get(i.id)?.tasks.length)?.id??items[0].id)
 const special=data.recipes?.questNames[id]?.[lang]??(itemJump?.kind==='quest'&&itemJump.id===id?itemJump.name:undefined)
 const current=byId.get(id)
 const index=useMemo(()=>recipeIndex(data.recipes),[data.recipes])
 const [revision,resetList]=useState(0)
 useLayoutEffect(()=>{
  if(itemJump){select(itemJump.id);resetList(n=>n+1)}
 },[itemJump])
 const required=useMemo(()=>needs(tasks,get,log.objectives),[tasks,status,log.objectives])
 useEffect(()=>{if(detail.current)detail.current.scrollTop=0},[id])
 const inspect=useCallback((item:string)=>{
  tab(false);resetList(n=>n+1);select(item)
 },[tab])
 function adjust(key:string){
  jump(key);setPage('stations');tab(true)
 }
 const options=detailOptions(index,id,spots[id]??[],data.doors?.[id]?.length??0)
 const recipes=<RecipeCard key={id} {...{id,options,data,byId,inspect,levels,ll,get,lang,t,showTask}}/>
 return <main hidden={hidden} className="itemsPage">
  {home&&<Hideout {...{page,setPage,station,jump,checked,check,market,hidden,data,levels,save,totals,byId,spots,get,game,names,showMap,inspect,lang,t}}/>}
  <ItemHoverCard hidden={hidden||home} details={({id:key,name,kind})=>{
   const item=byId.get(key),need=totals.get(key),places=spots[key]
   const target=places?.find(([m])=>m===map)??places?.[0]
   const prices=quotes(market,Date.now())
   return {item,name:item?.name[lang]??name??key,needs:keepSources(need,t),fir:need?.fir,
    price:prices.reference(key),unit:prices.buy(key),
    inspect:()=>inspect(key),map:target&&kind!=='quest'?()=>showMap(target[0],key):undefined}
  }}>
  <div className="itemSplit" hidden={home}>
   <ItemList key={revision} prices={market.prices} {...{map,data,spots,required,totals,names,showMap}} hidden={hidden||home} selected={id} externalSelection={!!special&&!current} select={select}/>
   <div className="itemScroll" ref={detail}>{current?<Decision key={id} {...{market,data,options,item:current,b:totals.get(current.id),lang,t,showTask,showMap,names,adjust,recipes}}/>:special?<div className="decision">
    <article className="summaryCard"><div className="briefItem"><h1><ItemSlot id={id} name={special} kind="quest" detail onClick={()=>detail.current?.querySelector<HTMLElement>('.recipeItem button')?.focus()}/></h1></div></article>
    <div className="detailBody">{recipes}</div>
   </div>:<div className="itemEmpty"><PackageOpen/>{t('没有符合条件的物品','No matches')}</div>}</div>
  </div>
  </ItemHoverCard>
 </main>
}


type ListProps=Pick<Props,'data'|'map'|'names'|'showMap'|'hidden'>&{
 totals:Map<string,Balance>;required:ReadonlyMap<string,boolean>;spots:ReturnType<typeof locations>
 selected:string;externalSelection:boolean;select:(key:string)=>void;prices:ReturnType<typeof useMarket>['prices']
}
const itemRowHeight=46
const emptyPrices:ListProps['prices']={}
function ItemList(p:ListProps){
 const {data,totals,required,spots,selected,externalSelection,names,hidden}=p
 const en=useLocale()==='en',lang=en?1:0
 const [q,query]=useState(''),[filter,setFilter]=useState(''),[scope,setScope]=useState('')
 const map=scope||p.map
 const [cursor,focus]=useState(0)
 const box=useRef<HTMLDivElement>(null),input=useRef<HTMLInputElement>(null)
 const [group,category]=useState(''),[sub,child]=useState(''),[expanded,expand]=useState('Barter items'),[sort,order]=useState('rank')
 const valueSort=sort==='price'||sort==='slot'
 const prices=valueSort?p.prices:emptyPrices
 useEffect(()=>{
  if(hidden)return
  function key(e:KeyboardEvent){
   if(!e.isComposing&&e.key==='/'&&!layerActive(e)&&!(e.target as HTMLElement)?.closest('input,textarea,[role=combobox],[role=listbox],[contenteditable]')){
    e.preventDefault();input.current?.focus();input.current?.select()
   }
  }
  window.addEventListener('keydown',key)
  return ()=>window.removeEventListener('keydown',key)
 },[hidden])
 const index=useMemo(()=>data.items.map(raw=>{
  const i={...raw,...browseLabels(raw)}
  return {i,text:terms(raw)+' '+normalize([...i.group,...i.category].join(' '))}
 }),[data])
 const {compare,rank}=useMemo(()=>{
  const compare=new Intl.Collator(en?'en':'zh',{numeric:true}).compare
  const rank=new Map<string,number>()
  let previous:string|undefined,n=0
  for(const name of index.map(row=>row.i.name[lang]).sort(compare)){
   if(previous!==undefined&&compare(previous,name))n++
   rank.set(name,n);previous=name
  }
  return {compare,rank}
 },[index,lang])
 const {rows,tree,total}=useMemo(()=>{
  const key=normalize(q),tree=new Map<string,{title:string;n:number;children:Map<string,{title:string;n:number}>}>()
  const rows:{i:Entry;n:number;m:number;score:number}[]=[]
  let total=0
  for(const {i,text} of index){
   if(key&&!text.includes(key))continue
   const b=totals.get(i.id),source=spots[i.id]?.find(r=>r[0]===map)
   if(scope&&!source||!matchesDemand(filter,required.has(i.id),b))continue
   total++
   const g=i.group[1],s=i.category[1]
   let root=tree.get(g)
   if(!root){root={title:i.group[lang],n:0,children:new Map()};tree.set(g,root)}
   root.n++
   const leaf=root.children.get(s)??{title:i.category[lang],n:0}
   leaf.n++;root.children.set(s,leaf)
   if(group&&(group!==g||sub&&sub!==s))continue
   const score=sort==='price'?reference(prices,i.id)??-1:sort==='slot'?perSlot(prices,i)??-1:sort==='name'?0:sort==='need'?b?.total??0:
    lootRank(false,source,!!required.get(i.id),!!b?.needed,!!spots[i.id]?.length)
   rows.push({i,n:source?.[1]??0,m:source?.[2]??0,score})
  }
  rows.sort((a,b)=>(valueSort?compareValues(prices,a.i.id,b.i.id,a.score,b.score):b.score-a.score)
   ||rank.get(a.i.name[lang])!-rank.get(b.i.name[lang])!)
  return {rows,total,tree:[...tree].sort((a,b)=>compare(a[1].title,b[1].title))}
 },[q,index,compare,rank,lang,scope,map,filter,sort,group,sub,totals,spots,required,valueSort,prices])
 const virtual=useVirtualizer({count:rows.length,getScrollElement:()=>box.current,estimateSize:()=>itemRowHeight,overscan:5,enabled:!hidden})
 const visible=virtual.getVirtualItems()
 useLayoutEffect(()=>{
  if(hidden)return
  const idx=rows.findIndex(r=>r.i.id===selected)
  const i=Math.max(0,idx)
  if(idx<0&&!externalSelection&&selected!==(rows[0]?.i.id??''))p.select(rows[0]?.i.id??'')
  focus(i)
  const el=box.current!
  if(!i||i*itemRowHeight<el.scrollTop||(i+1)*itemRowHeight>el.scrollTop+el.clientHeight)el.scrollTop=Math.max(0,(i-2)*itemRowHeight)
 },[rows,hidden,selected,externalSelection])
 function resetTree(){category('');child('')}
 return <div className="lootExplorer" data-mode="items-tab" onKeyDown={e=>{
  if((e.target as HTMLElement).closest('[role=listbox],button,[role=checkbox],input[type=checkbox]')||e.nativeEvent.isComposing||e.keyCode===229)return
  const row=rows[cursor]
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){
   e.preventDefault()
   const i=Math.max(0,Math.min(rows.length-1,cursor+(e.key==='ArrowDown'?1:-1)))
   focus(i)
   virtual.scrollToIndex(i,{align:'auto'})
  }else if(row&&e.key==='Enter'){e.preventDefault();p.select(row.i.id)}
 }}>
  <div className="cmdHead">
   <SearchField className="cmdSearch" ref={input} id="items-search" value={q} onChange={value=>{query(value);resetTree()}} placeholder={en?'Search name, short name or category':'搜索名称、简称或分类'}/>
   <div className="cmdQuick">
    {['','need','tasks','home'].map((f,i)=><button key={f} data-filter={f} id={f==='need'?'global-needs':undefined} aria-pressed={filter===f} onClick={()=>{setFilter(filter===f?'':f);resetTree()}}>
     {(en?['All','Needed','Tasks','Hideout']:['全部','全部缺口','任务需要','藏身处待筹'])[i]}</button>)}
    <Select className="cmdScopeSelect" label={en?'Map':'地图'} value={scope} onChange={v=>{setScope(v);resetTree()}}
     options={[{value:'',label:en?'All maps':'全部地图'},...Object.entries(names).map(([value,v])=>({value,label:uiText(v)}))]}/>
    <Select align="end" label={en?'Sort':'排序'} value={sort} onChange={order}
     options={['rank','name','need','price','slot'].map((value,i)=>({value,label:(en?['Relevance','Name','Most needed','Price','Per slot']:['推荐排序','名称','缺口优先','参考价','单格价'])[i]}))}/>
   </div>
  </div>
  <div className="cmdSplit">
   <div className="cmdTree scroll"><button aria-pressed={!group} onClick={()=>{resetTree();expand('')}}>{en?'All items':'全部物品'}<small>{total}</small></button>
    {tree.map(([g,r])=><div key={g}><button aria-expanded={r.children.size>1?expanded===g:undefined} aria-pressed={group===g&&!sub} onClick={()=>{category(g);child('');expand(expanded===g?'':g)}}>{r.children.size>1&&<ChevronRight size={13}/>}<span title={r.title}>{r.title}</span><small>{r.n}</small></button>
     {r.children.size>1&&expanded===g&&[...r.children].map(([s,v])=><button className="cmdSub" key={s} aria-pressed={group===g&&sub===s} onClick={()=>{category(g);child(s)}}><span title={v.title}>{v.title}</span><small>{v.n}</small></button>)}
    </div>)}
   </div>
   <div className="cmdList scroll" tabIndex={0} ref={box}>
    {!rows.length&&<p>{en?'No matching items':'没有符合条件的物品'}</p>}
    <div style={{height:virtual.getTotalSize(),paddingTop:visible[0]?.start??0}}>
     {visible.map(({index:j})=>{
      const {i,n,m}=rows[j],id=i.id,b=totals.get(id),places=spots[id]
      const best=places?.find(r=>r[0]===map)??places?.[0]
      return <div className="cmdRow" key={id} data-focus={cursor===j} data-selected={selected===id}>
       <div className="catalogSlot" data-item={id} aria-current={selected===id}>
        <ItemSlot id={id} item={i} name={i.name[lang]} onClick={()=>p.select(id)}/>
        <small>{i.category[lang]}</small>
       </div>
       <div className="itemCounts">
        {required.get(id)&&<FirBadge/>}
        {scope?<>{!!n&&<small className="cmdGold">{en?'Loose':'散落'} {n}</small>}{!!m&&<small className="cmdBlue">{en?'Possible containers':'候选容器'} {m}</small>}</>:<>
         {!!b?.total&&<small className="itemDemand">{en?'Need ':'缺 '}{num(b.total)}</small>}
         <small>{places?.length??0} {en?(places?.length===1?'map':'maps'):'图'}</small>
        </>}
       </div>
       {best&&<Button variant="ghost" className="cmdMap" title={uiText(names[best[0]])} onClick={()=>p.showMap(best[0],id)}><MapPin size={13}/>{uiText('地图查看')}</Button>}
      </div>
     })}
    </div>
   </div>
  </div>
 </div>
}

type Details={recipes:ReactNode;market:ReturnType<typeof useMarket>}&Pick<Props,'data'|'names'|'showTask'|'showMap'>&{options:ReturnType<typeof detailOptions>;item:Entry;b?:Balance;lang:0|1;t:Tr;adjust:(key:string)=>void}
function Decision({market,data,options,item:i,b,lang,t,showTask,showMap,names,adjust,recipes}:Details){
 const {maps:sources,total,top}=options
 const [section,setSection]=useState<'places'|'recipes'>(options.initial)
 const [all,expand]=useState(false)
 const doors=new Map<string,number>()
 for(const [map] of data.doors?.[i.id]??[])doors.set(map,(doors.get(map)??0)+1)
 const mapName=(map:string)=>map==='factory'?t('工厂 / 日','Factory / Day'):map==='night-factory'?t('工厂 / 夜','Factory / Night'):uiText(names[map])
 const {avg,low,sell,currency}=market.prices[i.id]??{}

 const subtitle=itemSubtitle(i,lang)
 const need=b?.total??0
 const sections=useRef<HTMLElement>(null)
 function row(r:Demand){
  const title=r.level?data.stations[r.owner].names[lang]+'   LV '+r.level:data.taskNames[r.owner][lang]
  return <button key={r.key} className={'useRow'+(r.done?' satisfied':'')} onClick={()=>r.level?adjust(r.owner):showTask(r.owner)}>
   {r.done?<Check/>:<ArrowRight/>}<span title={title}>{title}</span>
   {r.alternatives&&<small title={t('全组共享，未重复计入必留数量','Shared target, excluded from required total')}>{r.alternatives}{t(' 选项',' options')}</small>}
   {r.optional&&<small>{t('可选','Optional')}</small>}
   {r.findOnly&&<small>{t('仅寻找','Find only')}</small>}
   {r.fir&&<FirBadge/>}<b>×{num(r.count)}</b><ChevronRight/>
  </button>
 }
 return <div className="decision">
  <article className="summaryCard">
   <div className="briefItem">
    <div className="itemIdentity"><h1><ItemSlot id={i.id} item={i} name={i.name[lang]} onClick={()=>sections.current?.querySelector<HTMLElement>('[role=tab][aria-selected=true]')?.focus()}/></h1>{subtitle&&<p>{subtitle}</p>}<div className="itemMeta">{browseLabels(i).category[lang]}<span>{i.w} × {i.h}</span><span>{t('单格','Per slot')} {cash(perSlot(market.prices,i),currency)}</span></div></div>
    <div className={'keepMark'+(need?' needed':'')}>
     <strong><Package size={16}/>{need?t('需留 '+num(need)+' 个','Keep '+num(need)):t('无强制上交','No required hand-in')}</strong>
     {need>0&&<small>{keepSources(b,t).join(' + ')}</small>}
     {!!b?.fir&&<span>{t('其中战局内找到','Of these, found in raid')}<FirBadge count={b.fir}/></span>}
    </div>
   </div>
   <div className="market">
    <div>{t('跳蚤均价 24H','Flea avg 24h')}<b>{cash(avg,currency)}</b></div>
    <div>{t('最近低价','Last low')}<b>{cash(low,currency)}</b></div>
    <div>{t('商人最高收购','Best trader offer')}<b>{cash(sell)}</b></div>
    <PriceStatus market={market} t={t}/>
   </div>
  </article>
  <article className="requirements">
   <h2><ClipboardList/>{t('留存与缺口','Requirements')}</h2>
   <div className="uses">
    <div><h4>{t('任务需求','Tasks')}<small>{b?.tasks.length??0}</small></h4>{b?.tasks.length?b.tasks.map(row):<p>{t('无任务需求','No task requirements')}</p>}</div>
    <div><h4>{t('藏身处需求','Hideout')}<small>{b?.home.length??0}</small><Button variant="ghost" onClick={()=>adjust(b?.home[0]?.owner??'')}>{t('去调整','Adjust')}<ArrowUpRight/></Button></h4>
     {b?.home.length?b.home.map(row):<p>{t('无建造需求','No build requirements')}</p>}
    </div>
   </div>
   {!!b?.possible&&<footer>{t('多选任务可用任一候选交付，未计入必留数量。','Alternative items share one target and are excluded from the keep total.')}</footer>}
  </article>
  <article className="itemSections" ref={sections}>
   <Tabs<'places'|'recipes'> className="detailTabs" panelClassName="detailBody" label={t('物品详情','Item details')} value={section} onChange={setSection}
    options={[
     ['places',<><MapPinned/>{t('点位与门锁','Locations & locks')}<b>{sources.length}</b></>],
     ...total>0?[['recipes',<><Wrench/>{t('制作与交换','Crafts & barters')}<b>{total}</b></>] as const]:[]
    ]}>
   {section==='recipes'?recipes:<>
   {doors.size>0&&<>
    <h2><LegendIcon name="lock"/>{t('可开启的锁门','Doors unlocked')}</h2>
    <div className="sourceGrid doorSources">{[...doors].map(([map,n])=><Button variant="ghost" key={map} data-door-map={map} onClick={()=>showMap(map,i.id,true)}>
     <span>{mapName(map)}</span><b>×{n}</b><small>{t('定位 3D','3D map')}<ArrowUpRight/></small>
    </Button>)}</div>
   </>}
   <h3 className="sourceTitle">{t('物资点位','Loot locations')}</h3>
   {sources.length?<div className="sourceGrid">{(all?sources:top).map(([map,n,c])=><Button variant="ghost" key={map} data-item-map={map} onClick={()=>showMap(map,i.id)}>
    <span>{mapName(map)}</span><b className="sourceCounts">{n>0&&<span>{t('散落','Loose')} {num(n)}</span>}<em>{t('候选容器','Possible containers')} {c}</em></b><small><ArrowUpRight/></small></Button>)}</div>:<p className="noSpots">{t('暂无已知点位','No known locations')}</p>}
   {sources.length>top.length&&<Button variant="ghost" className="moreMaps" aria-expanded={all} onClick={()=>expand(!all)}>
    {all?t('收起地图','Show fewer maps'):t('展开其余 '+(sources.length-top.length)+' 张地图','Show '+(sources.length-top.length)+' more maps')}<ChevronRight size={14}/>
   </Button>}
   <footer><PackageOpen/>{t('容器数为候选点位数，不保证刷新。参考 EFT Wiki','Container counts indicate possible locations, not guaranteed spawns. Source: EFT Wiki')}</footer>
   </>}
   </Tabs>
  </article>
 </div>
}

type RecipeProps=Pick<Props,'data'|'levels'|'ll'|'get'|'showTask'>&{
 id:string;options:ReturnType<typeof detailOptions>;byId:Map<string,Entry>
 inspect:(id:string)=>void;lang:0|1;t:Tr
}
function RecipeCard({id,options,data,byId,inspect,levels,ll,get,showTask,lang,t}:RecipeProps){
 const {obtain,uses}=options
 const [usage,showUsage]=useState(!obtain.length)
 function part([key,count,a]:Ingredient){
  const item=byId.get(key)
  const name=item?.name[lang]??data.recipes?.questNames[key]?.[lang]??key
  return <div className="recipeItem" data-part={key} data-current={key===id}>
   <ItemSlot id={key} item={item} name={name} count={count||1} showCount={count>0}
    kind={item?'regular':'quest'} detail tool={a?.tool} functional={a?.functional} onClick={()=>inspect(key)}/>
   {(a?.tool||a?.functional||a?.foundInRaid||a?.minLevel!=null)&&<div className="partFlags">
    {a.tool&&<small>{t('工具','Tool')}</small>}
    {a.functional&&<small>{t('功能完好','Functional')}</small>}
    {a.foundInRaid&&<FirBadge/>}
    {a.minLevel!=null&&<small>{t('等级','Level')} ≥ {a.minLevel}</small>}
   </div>}
  </div>
 }
 function row(r:Recipe){
  const station=r.duration!=null
  const name=station?data.stations[r.owner]?.names[lang]??t('工作台','Station'):r.owner
  const gate=recipeGate(r,levels,ll,get)
  const time=r.duration
  return <div key={r.id} className="recipeRow">
   <div className="recipeMeta">
    <strong>{name} {station?'Lv':'LL'}{r.level??'?'}</strong>
    {time!=null&&<span>{[Math.floor(time/3600),Math.floor(time/60)%60,time%60].map(n=>String(n).padStart(2,'0')).join(':')}</span>}
    {r.limit!=null&&<span>{t('限购','Limit')} {r.limit}</span>}
    <span data-ready={gate.unlocked??'unknown'}>{gate.unlocked==null?t('待确认','Unverified'):gate.unlocked?t('已解锁','Unlocked'):t('未解锁','Locked')}</span>
   </div>
   {(gate.missingLevel||gate.current==null)&&<small>{gate.current==null?t('等级未设置','Level unknown'):
    t('当前等级 ','Current level ')+gate.current+' / '+r.level}</small>}
   {r.task&&<button className="recipeTask" onClick={()=>showTask(r.task!)}>
    {gate.missingTask?t('需完成','Requires'):t('已完成','Completed')} {data.taskNames[r.task][lang]} <ChevronRight size={13}/>
   </button>}
   {r.editions&&<small>{t('限定版本','Editions')} {r.editions.join(' / ')}</small>}
   <div className="recipeFlow">
    <div className="recipeParts">
     {r.inputs.map((a,i)=><div key={i}>{part(a)}</div>)}
     {r.questItems?.map(q=><div key={q}>{part([q,0])}</div>)}
    </div>
    <ArrowRight size={18} aria-hidden="true"/>
    <div className="recipeOutput">{part(r.output)}</div>
   </div>
  </div>
 }
 return <div className="recipeCard">
  {obtain.length&&uses.length?<Tabs className="recipeGroups" panelClassName="recipeList" label={t('配方方向','Recipe direction')}
   value={usage?'uses':'obtain'} onChange={key=>showUsage(key==='uses')} options={[
    ['obtain',<>{t('获取途径','Obtain')} <b>{obtain.length}</b></>],
    ['uses',<>{t('材料用途','Uses')} <b>{uses.length}</b></>]
   ]}>
   {(usage?uses:obtain).map(row)}
  </Tabs>:<>
   <div className="recipeGroups"><strong>{usage?t('材料用途','Uses'):t('获取途径','Obtain')}<b>{options.total}</b></strong></div>
   <div className="recipeList">{(usage?uses:obtain).map(row)}</div>
  </>}
 </div>
}
