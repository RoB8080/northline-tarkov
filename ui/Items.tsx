import {FirBadge} from './FirBadge'
import {Hideout,type HomePage} from './Hideout'
import {Art} from './ItemArt'
import {Tabs} from './components/ui/tabs'
import {Button} from './components/ui/button'
import {useMarket} from './use-market'
import {browseLabels} from './loot-taxonomy'
import {LootCommandExplorer} from './LootCommandExplorer'
import {needs} from './loot'
import {LegendIcon} from './LegendIcon'
import {useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState,type ReactNode} from 'react'
import {ArrowUpRight,ArrowRight,Check,ChevronRight,ClipboardList,MapPinned,Package,PackageOpen,RotateCcw,Wrench} from 'lucide-react'
import {useLocale} from './Language'
import {uiText} from './i18n'
import type {ItemJump,Log,Status,Task} from './types'
import type {Game} from './profile'
import {locations} from './loot-index'
import {detailOptions,recipeGate,recipeIndex,type Recipe,type Ingredient,balance,itemSubtitle,perSlot,type Balance,type Catalog,type Demand,type Entry} from './item-index'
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
  <div className="itemSplit" hidden={home}>
   <LootCommandExplorer key={revision} mode="items-tab" {...{map,data,spots,required,totals,names,showMap}} hidden={hidden||home} selected={id} externalSelection={!!special&&!current} select={select}/>
   <div className="itemScroll" ref={detail}>{current?<Decision key={id} {...{market,data,options,item:current,b:totals.get(current.id),lang,t,showTask,showMap,names,adjust,recipes}}/>:special?<div className="decision">
    <article className="summaryCard"><div className="briefItem"><Art key={id} item={{id}}/><div><h1>{special}</h1><p>{t('任务专属物品','Quest item')}</p></div></div></article>
    <div className="detailBody">{recipes}</div>
   </div>:<div className="itemEmpty"><PackageOpen/>{t('没有符合条件的物品','No matches')}</div>}</div>
  </div>
 </main>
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
   <div className="briefItem"><Art item={i}/>
    <div><h1>{i.name[lang]}</h1>{subtitle&&<p>{subtitle}</p>}<div className="itemMeta">{browseLabels(i).category[lang]}<span>{i.w} × {i.h}</span><span>{t('单格','Per slot')} {cash(perSlot(market.prices,i),currency)}</span></div></div>
    <div className={'keepMark'+(need?' needed':'')}><Package/>{need?t('需留 '+num(need)+' 个','Keep '+num(need)):t('无强制上交','No required hand-in')}{!!b?.fir&&<FirBadge count={b.fir}/>}</div>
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
  <article className="itemSections">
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
    <span>{mapName(map)}</span><b className="sourceCounts" >{t('散落','Loose')} {n}　<em>{t('候选容器','Possible containers')} {c}</em></b><small><ArrowUpRight/></small></Button>)}</div>:<p className="noSpots">{t('暂无已知点位','No known locations')}</p>}
   {sources.length>top.length&&<Button variant="ghost" className="moreMaps" aria-expanded={all} onClick={()=>expand(!all)}>
    {all?t('收起地图','Show fewer maps'):t('展开其余 '+(sources.length-top.length)+' 张地图','Show '+(sources.length-top.length)+' more maps')}<ChevronRight size={14}/>
   </Button>}
   <footer><PackageOpen/>{t('容器参考：EFT Wiki','Container ref: EFT Wiki')}</footer>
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
  return <button className="recipeItem" data-part={key} aria-current={key===id?'true':undefined} title={name} onClick={()=>inspect(key)}>
   <Art item={item??{id:key}}/>
   <span>{name}
    {a?.tool&&<small>{t('工具','Tool')}</small>}
    {a?.functional&&<small>{t('功能完好','Functional')}</small>}
    {a?.foundInRaid&&<FirBadge/>}
    {a?.minLevel!=null&&<small>Lv ≥ {a.minLevel}</small>}
    {!item&&<small>{t('任务专属','Quest item')}</small>}
   </span>
   {count>0&&<b>×{num(count)}</b>}
  </button>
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
