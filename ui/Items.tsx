import {PageShell,PageBody,PageSidebar,PageMain} from './PageShell'
import {FirBadge} from './FirBadge'
import {Hideout,type HomePage} from './Hideout'
import {ItemSlot} from './ItemSlot'
import {ItemHoverCard} from './ItemHoverCard'
import {batchEarnings,craftDuration,earnings,margin,quotes,type Quotes} from './craft-plan'
import {Tooltip} from './components/ui/tooltip'
import {Tabs} from './components/ui/tabs'
import {Button} from './components/ui/button'
import {useMarket} from './use-market'
import {browseLabels} from './loot-taxonomy'
import {LootCommandExplorer} from './LootCommandExplorer'
import {needs} from './loot'
import {LegendIcon} from './LegendIcon'
import {useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState,type ReactNode} from 'react'
import {ArrowUpRight,ArrowRight,Clock3,Info,Check,ChevronRight,ClipboardList,MapPinned,Package,PackageOpen,RotateCcw,Wrench} from 'lucide-react'
import {useLocale} from './Language'
import {uiText} from './i18n'
import type {ItemJump,Log,Status,Task} from './types'
import type {Game} from './profile'
import {locations} from './loot-index'
import {description} from './objectives'
import {Checkbox} from './components/ui/checkbox'
import {demandLabel,detailOptions,recipeGate,recipeIndex,type Recipe,type Ingredient,balance,itemSubtitle,perSlot,type Balance,type Catalog,type Demand,type Entry} from './item-index'
import './items.css'

type Props={togglePlant:(goal:string,task:string)=>void;plantLocked:(goal:string,task:string)=>boolean;itemJump?:ItemJump;ll:Record<string,number>;map:string;home:boolean;tab:(home:boolean)=>void;levels:Record<string,number>;save:(apply:(levels:Record<string,number>)=>Record<string,number>)=>void;game:Game;hidden:boolean;data:Catalog;tasks:Task[];log:Log;get:(id:string)=>Status;names:Record<string,string>;showTask:(id:string)=>void;showMap:(map:string,item:string,door?:boolean)=>void}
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

export function Items({togglePlant,plantLocked,itemJump,ll,map,data,game,home,tab,levels,save,hidden,tasks,log,get,names,showTask,showMap}:Props){
 const lang=useLocale()==='en'?1:0
 const t:Tr=(zh,en)=>lang?en:zh
 const [page,setPage]=useState<HomePage>('crafts')
 const market=useMarket(game,!hidden)
 const [station,jump]=useState('')
 const [checked,check]=useState(new Set<string>())
 const detail=useRef<HTMLDivElement>(null)
 const {items}=data
 const spots=useMemo(()=>locations(data.spots,data.containerCounts,data.containerDelta),[data])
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
 const recipes=<RecipeList market={market} key={id} {...{options,data,byId,inspect,levels,ll,get,lang,t,showTask}}/>
 return <PageShell hidden={hidden} className="itemsPage" width={home&&page==='crafts'?'full':'contained'}>
  {home&&<Hideout {...{page,setPage,station,jump,checked,check,market,hidden,data,levels,save,totals,byId,spots,get,game,names,showMap,inspect,lang,t}}/>}
  <ItemHoverCard hidden={hidden||home} details={({id:key,name,kind,output})=>{
   const item=byId.get(key),need=totals.get(key),places=spots[key]
   const target=places?.find(([m])=>m===map)??places?.[0]
   const prices=quotes(market,Date.now())
   const sale=output?prices.sell(key):null
   return {item,name:item?.name[lang]??name??key,needs:keepSources(need,t),fir:need?.fir,
    price:prices.reference(key),unit:output?sale?.unit:prices.buy(key),vendor:sale?.trader,
    inspect:()=>inspect(key),map:target&&kind!=='quest'?()=>showMap(target[0],key):undefined}
  }}>
  <PageBody className="itemSplit" hidden={home}>
   <PageSidebar size="wide" scroll="nested">
   <LootCommandExplorer key={revision} mode="items-tab" {...{map,data,spots,required,totals,names,showMap}}
    hidden={hidden||home} selected={id} externalSelection={!!special&&!current} select={select}
    renderRow={({item,local,loose,containers})=>{
     const key=item.id,need=totals.get(key)?.total??0,maps=spots[key]?.length??0
     return <>
      <div className="catalogSlot" data-item={key} aria-current={id===key}>
       <ItemSlot id={key} item={item} name={item.name[lang]} onClick={()=>select(key)}/>
       <small>{item.category[lang]}</small>
      </div>
      <div className="itemCounts">
       {required.get(key)&&<FirBadge/>}
       {local?<>{loose>0&&<small className="cmdGold">{t('散落','Loose')} {loose}</small>}
        {containers>0&&<small className="cmdBlue">{t('候选容器','Possible containers')} {containers}</small>}</>:<>
        {need>0&&<small className="itemDemand">{t('缺 ','Need ')}{num(need)}</small>}
        <small>{maps} {t('图',maps===1?'map':'maps')}</small>
       </>}
      </div>
     </>
    }}/>
   </PageSidebar>
   <PageMain className="itemScroll" ref={detail}>{current?<Decision key={id} {...{togglePlant,plantLocked,market,data,options,item:current,b:totals.get(current.id),lang,t,showTask,showMap,names,adjust,recipes}}/>:special?<div className="decision">
    <article className="summaryCard"><div className="briefItem"><h1><ItemSlot id={id} name={special} kind="quest" detail onClick={()=>detail.current?.querySelector<HTMLElement>('.recipeItem button')?.focus()}/></h1></div></article>
    <div className="detailBody">{recipes}</div>
   </div>:<div className="itemEmpty"><PackageOpen/>{t('没有符合条件的物品','No matches')}</div>}</PageMain>
  </PageBody>
  </ItemHoverCard>
 </PageShell>
}

type Details={recipes:ReactNode;market:ReturnType<typeof useMarket>}&Pick<Props,'togglePlant'|'plantLocked'|'data'|'names'|'showTask'|'showMap'>&{options:ReturnType<typeof detailOptions>;item:Entry;b?:Balance;lang:0|1;t:Tr;adjust:(key:string)=>void}
function Decision({togglePlant,plantLocked,market,data,options,item:i,b,lang,t,showTask,showMap,names,adjust,recipes}:Details){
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
  const key=r.owner+':'+r.key
  const position=r.site?' '+r.site:''
  const hint=r.plant?description(r.key,lang===1)??title:title
  const label=demandLabel(r,lang===1)
  const link=<button key={key} className={'useRow'+(r.done?' satisfied':'')} onClick={()=>r.level?adjust(r.owner):showTask(r.owner)}>
   {!r.plant&&(r.done?<Check/>:<ArrowRight/>)}<span title={hint}>{title}{position}</span>
   {r.alternatives&&<small title={t('全组共享，未重复计入必留数量','Shared target, excluded from required total')}>{r.alternatives}{t(' 选项',' options')}</small>}
   {r.optional&&<small>{t('可选','Optional')}</small>}
   {label&&<small>{label}</small>}
   {r.fir&&<FirBadge/>}<b>×{num(r.count)}</b><ChevronRight/>
  </button>
  return r.plant?<div key={key} className="plantRow">
   <Checkbox label={title+position+' '+label+' ×'+num(r.count)} checked={r.done} disabled={plantLocked(r.key,r.owner)} onChange={()=>togglePlant(r.key,r.owner)}/>
   {link}
  </div>:link
 }
 return <div className="decision">
  <article className="summaryCard">
   <div className="briefItem">
    <div className="itemIdentity"><h1><ItemSlot id={i.id} item={i} name={i.name[lang]} onClick={()=>sections.current?.querySelector<HTMLElement>('[role=tab][aria-selected=true]')?.focus()}/></h1>{subtitle&&<p>{subtitle}</p>}<div className="itemMeta">{browseLabels(i).category[lang]}<span>{i.w} × {i.h}</span><span>{t('单格','Per slot')} {cash(perSlot(market.prices,i),currency)}</span></div></div>
    <div className={'keepMark'+(need?' needed':'')}>
     <strong><Package size={16}/>{need?t('需留 '+num(need)+' 个','Keep '+num(need)):t('无需留存','Nothing to keep')}</strong>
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
   {!!b?.possible&&<footer>{t('多选任务可用任一候选物品，未计入必留数量。','Alternative items share one target and are excluded from the keep total.')}</footer>}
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

type RecipeContext=Pick<Props,'data'|'levels'|'ll'|'get'|'showTask'>&{
 byId:Map<string,Entry>
 inspect:(id:string)=>void;lang:0|1;t:Tr
}
function RecipeList({options,market,...context}:RecipeContext&{options:ReturnType<typeof detailOptions>;market:ReturnType<typeof useMarket>}){
 const {obtain,uses}=options
 const {t}=context
 const [usage,showUsage]=useState(!obtain.length)
 const prices=quotes(market,Date.now())
 const row=(r:Recipe)=><RecipeCard key={r.id} recipe={r} prices={prices} {...context}/>
 return <div className="recipePanel">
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

function RecipeCard({recipe:r,prices,data,byId,inspect,levels,ll,get,showTask,lang,t}:RecipeContext&{recipe:Recipe;prices:Quotes}){
 const craft=r.duration!=null
 const owner=craft?data.stations[r.owner]?.names[lang]??t('工作台','Station'):r.owner
 const gate=recipeGate(r,levels,ll,get)
 const production=craft?earnings(r,prices):null
 const estimate=craft?production:batchEarnings(r,prices)
 const task=r.task
 const breakdown=<span className="profitTip">
  {estimate?<><span>{t('消耗材料','Materials')}<b>{cash(estimate.cost)}</b></span>
   <span>{estimate.sale.trader?t('产出估值（商人）','Output (trader)'):t('产出估值（跳蚤）','Output (flea)')}<b>{cash(estimate.sale.unit*r.output[1])}</b></span></>:
   <span>{t('缺少有效报价或材料成本无法确定','Prices unavailable or material cost unknown')}</span>}
  <span>{t('按实时市场估算，未扣手续费与燃料。','Live market estimate before fees and fuel.')}</span>
 </span>
 function part([key,count,a]:Ingredient,output=false){
  const item=byId.get(key)
  const name=item?.name[lang]??data.recipes?.questNames[key]?.[lang]??key
  return <div className="recipeItem" data-part={key}>
   <ItemSlot id={key} item={item} name={name} count={count||1} showCount={count>0} output={output}
    kind={item?'regular':'quest'} detail tool={a?.tool} functional={a?.functional} onClick={()=>inspect(key)}/>
   {(a?.tool||a?.functional||a?.foundInRaid||a?.minLevel!=null)&&<div className="partFlags">
    {a.tool&&<small>{t('工具','Tool')}</small>}
    {a.functional&&<small>{t('功能完好','Functional')}</small>}
    {a.foundInRaid&&<FirBadge/>}
    {a.minLevel!=null&&<small>{t('等级','Level')} ≥ {a.minLevel}</small>}
   </div>}
  </div>
 }
 return <div className="recipeRow" data-kind={craft?'craft':'barter'}>
  <div className="recipeFlow">
   <div className="recipeParts">
    {r.inputs.map((a,i)=><div key={i}>{part(a)}</div>)}
    {r.questItems?.map(q=><div key={q}>{part([q,0])}</div>)}
    {!r.inputs.length&&!r.questItems?.length&&<span>{t('无需原料','No materials')}</span>}
   </div>
   <ArrowRight size={18} aria-hidden="true"/>
   <div className="recipeOutput">{part(r.output,true)}</div>
  </div>
  <div className="recipeFooter">
   <div className="recipeMeta">
    <span className="recipeCondition" data-missing={gate.missingLevel}>
     {owner} {craft?'Lv.':'LL'}{r.level??'?'}
     {gate.missingLevel&&t('（当前 '+gate.current+'）',' (current '+gate.current+')')}
     {gate.current==null&&t('（未设置）',' (not set)')}
    </span>
    {task&&<button type="button" className="recipeCondition recipeTask" data-missing={gate.missingTask} onClick={()=>showTask(task)}>
     {gate.missingTask?t('需完成','Requires'):t('已完成','Completed')} {data.taskNames[task][lang]} <ChevronRight size={13} aria-hidden="true"/>
    </button>}
    {r.editions?.length?<span className="recipeCondition">{t('限定版本 ','Editions ')}{r.editions.join(' / ')}</span>:null}
    {craft&&<span className="recipeParam"><Clock3 size={13}/>{craftDuration(r.duration,lang)}</span>}
    {r.limit!=null&&<span className="recipeParam">{t('限购 ','Limit ')}{r.limit}</span>}
   </div>
   <Tooltip side="bottom" content={breakdown}>
    <button type="button" className="recipeProfit" data-sign={estimate?Math.sign(estimate.batch):undefined}>
     <span>{t('预估收益','Est. profit')}<Info size={12}/></span>
     <strong>{estimate?margin(estimate.batch):'—'}</strong>
     {production&&<small>{margin(production.hour)}{t('/小时','/h')}</small>}
    </button>
   </Tooltip>
  </div>
 </div>
}
