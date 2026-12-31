import {useMarket} from './use-market'
import {WindowRows} from './WindowRows'
import {browseLabels} from './loot-taxonomy'
import {LootCommandExplorer} from './LootCommandExplorer'
import {needs} from './loot'
import {LegendIcon} from './LegendIcon'
import {memo,useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState,type ReactNode} from 'react'
import {Flame,Power,Fan,ShieldCheck,ShowerHead,Droplets,HeartPulse,Armchair,Radio,BookOpen,Lightbulb,Trophy,Wind,Sun,Beer,Bitcoin,TreePine,Dumbbell,BrickWall,Shirt,CircleDot} from 'lucide-react'
import {ArrowUpRight,ArrowRight,Box,Boxes,Check,ChevronRight,ClipboardList,Coins,Component,Crosshair,FileText,KeyRound,Layers3,MapPinned,Minus,Plus,Package,PackageOpen,Pill,RotateCcw,Search,ShoppingBasket,Utensils,Wrench,X} from 'lucide-react'
import {useLocale} from './Language'
import {uiText} from './i18n'
import type {Log,Status,Task} from './types'
import {modeName,type Game} from './profile'
import {locations} from './loot-index'
import {detailOptions,recipeGate,recipeIndex,type Recipe,type Ingredient,balance,compactCost,materialFit,itemSubtitle,materialLabel,normalize,perSlot,photo,shopping,terms,type Balance,type Catalog,type Demand,type Entry} from './item-index'
import './items.css'

type Props={ll:Record<string,number>;map:string;home:boolean;tab:(home:boolean)=>void;levels:Record<string,number>;save:(apply:(levels:Record<string,number>)=>Record<string,number>)=>void;game:Game;hidden:boolean;data:Catalog;tasks:Task[];log:Log;get:(id:string)=>Status;names:Record<string,string>;showTask:(id:string)=>void;showMap:(map:string,item:string,door?:boolean)=>void}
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
  <button disabled={loading} onClick={()=>void refresh(true)}><RotateCcw size={12}/>{t('刷新价格','Refresh prices')}</button>
 </div>
}
const stationIcons:Record<string,typeof Layers3>={
 stash:Boxes,heating:Flame,generator:Power,vents:Fan,security:ShieldCheck,lavatory:ShowerHead,
 'water-collector':Droplets,medstation:HeartPulse,'nutrition-unit':Utensils,'rest-space':Armchair,workbench:Wrench,
 'intelligence-center':Radio,'shooting-range':Crosshair,library:BookOpen,'scav-case':PackageOpen,illumination:Lightbulb,
 'hall-of-fame':Trophy,'air-filtering-unit':Wind,'solar-power':Sun,'booze-generator':Beer,'bitcoin-farm':Bitcoin,
 'christmas-tree':TreePine,gym:Dumbbell,'defective-wall':BrickWall,'weapon-rack':Crosshair,'gear-rack':Shirt,'cultist-circle':CircleDot
}
function Art({item}:{item:Pick<Entry,'id'|'icon'> & Partial<Pick<Entry,'category'|'group'>>}){
 const [missing,fail]=useState(false)
 const kind=item.category?item.category[1]+' '+item.group?.[1]:'documents'
 const Icon=/medic|pill|injector|trauma/i.test(kind)?Pill:/key/i.test(kind)?KeyRound:/ammo|weapon|magazine/i.test(kind)?Crosshair:/electronic|energy/i.test(kind)?Component:/food|drink/i.test(kind)?Utensils:/tool|material/i.test(kind)?Wrench:/cash|money|valuable/i.test(kind)?Coins:/documents|notes/i.test(kind)?FileText:Box
 return <span className="itemArt" aria-hidden="true"><Icon/>{!missing&&<img alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" src={photo(item)} onError={()=>fail(true)} onLoad={e=>e.currentTarget.classList.add('loaded')}/>}</span>
}
type Material={item:Entry;count:number;fir:boolean}
const Materials=memo(function Materials({rows,name,lang,inspect}:{rows:Material[];name:string;lang:0|1;inspect:(id:string)=>void}){
 const box=useRef<HTMLDivElement>(null),dialog=useRef<HTMLDialogElement>(null)
 const [fit,setFit]=useState(rows.length)
 const [opened,open]=useState(false)
 useLayoutEffect(()=>{if(opened)dialog.current?.showModal()},[opened])
 const en=lang===1
 useLayoutEffect(()=>{
  const el=box.current!
  const measure=()=>{
   const space=el.getBoundingClientRect().width
   if(!space)return
   const widths=Array.from(el.children,c=>c.getBoundingClientRect().width)
   const more=widths.pop()!
   setFit(materialFit(widths,space,parseFloat(getComputedStyle(el).columnGap),more))
  }
  measure()
  const observer=new ResizeObserver(measure)
  observer.observe(el)
  return ()=>observer.disconnect()
 },[rows,lang])
 const extra=rows.length-fit
 function chip({item,count,fir}:Material,index:number,full=false){
  const cost=compactCost(item.short[1],count)
  const title=item.name[lang]+' ×'+num(count)+(fir?' FIR':'')
  return <button key={item.id} className={!full&&index>=fit?'unplaced':''} title={title} aria-label={title}
   onClick={()=>{dialog.current?.close();inspect(item.id)}}>
   {cost&&!full?<b>{cost}</b>:<><span>{full?item.name[lang]:materialLabel(item,lang)}</span><b>×{num(count)}</b></>}{fir&&<em>FIR</em>}
  </button>
 }
 return <>
  <div className="materials" ref={box}>
   {rows.map((row,i)=>chip(row,i))}
   <button className={'moreMaterials'+(extra>0?'':' unplaced')} aria-haspopup="dialog"
    aria-label={en?'Show all materials for '+name:'查看'+name+'全部物料'}
    title={rows.slice(fit).map(({item,count})=>item.name[lang]+' ×'+num(count)).join('\n')}
    onClick={()=>open(true)}>+{extra}</button>
  </div>
  {opened&&<dialog ref={dialog} onClose={()=>open(false)} className="materialSheet" aria-label={name}>
   <h2>{name}<button aria-label={en?'Close':'关闭'} onClick={()=>dialog.current?.close()}><X/></button></h2>
   <div className="materials">{rows.map((row,i)=>chip(row,i,true))}</div>
  </dialog>}
 </>
})
function Chips({children}:{children:ReactNode}){return <div className="itemSegment">{children}</div>}
function useSearch(hidden:boolean){
 const ref=useRef<HTMLInputElement>(null)
 useEffect(()=>{
  if(hidden)return
  const focus=(e:KeyboardEvent)=>{
   if(e.key!=='/'||e.ctrlKey||e.altKey||e.metaKey||(e.target as HTMLElement)?.closest?.('input,textarea,[role=combobox],[role=listbox],[contenteditable]'))return
   e.preventDefault();ref.current?.focus();ref.current?.select()
  }
  window.addEventListener('keydown',focus)
  return ()=>window.removeEventListener('keydown',focus)
 },[hidden])
 return ref
}
function filterBox(ref:ReturnType<typeof useSearch>,q:string,set:(value:string)=>void,placeholder:string){
 return <label className="itemSearch"><Search/><input type="search" ref={ref} placeholder={placeholder} aria-label={placeholder} value={q} onChange={e=>set(e.target.value)}/><kbd>/</kbd></label>
}
export function Items({ll,map,data,game,home,tab,levels,save,hidden,tasks,log,get,names,showTask,showMap}:Props){
 const lang=useLocale()==='en'?1:0
 const t:Tr=(zh,en)=>lang?en:zh
 const market=useMarket(game,!hidden&&!home)
 const [drawer,expand]=useState(false)
 const [reset,confirm]=useState(false)
 const [hq,search]=useState(''),[state,choose]=useState(0),[station,jump]=useState('')
 const modules=useSearch(hidden||!home||reset)
 const modal=useRef<HTMLDialogElement>(null),detail=useRef<HTMLDivElement>(null)
 const {items,stations}=data
 const spots=useMemo(()=>locations(data.spots),[data.spots])
 const byId=useMemo(()=>new Map(items.map(i=>[i.id,i])),[items])
 const materials=useMemo(()=>{
  const groups=new Map<string,Material[]>()
  for(const [,station,level,id,count,fir] of data.rows){
   const key=station+'/'+level
   if(!groups.has(key))groups.set(key,[])
   groups.get(key)!.push({item:byId.get(id)!,count,fir})
  }
  return groups
 },[data.rows,byId])
 const termsById=useMemo(()=>new Map(items.map(i=>[i.id,terms(i)])),[items])
 const available=useMemo(()=>new Set(tasks.map(i=>i.id)),[tasks])
 const status=tasks.map(i=>get(i.id)).join(',')
 const totals=useMemo(()=>balance(data,levels,get,log.objectives,available),[levels,data,status,log.objectives,available])
 const shoppingList=useMemo(()=>shopping(totals),[totals])
 const [id,select]=useState(()=>items.find(i=>spots[i.id]&&totals.get(i.id)?.homeFir&&totals.get(i.id)?.tasks.length)?.id??items[0].id)
 const current=byId.get(id),special=data.recipes?.questNames[id]
 const index=useMemo(()=>recipeIndex(data.recipes),[data.recipes])
 const [revision,resetList]=useState(0)
 const required=useMemo(()=>needs(tasks,get,log.objectives),[tasks,status,log.objectives])
 const stationList=Object.entries(stations)
 const achieved=stationList.reduce((n,[key,m])=>n+(m.levels.includes(levels[key])?levels[key]:0),0)
 const maximum=stationList.reduce((s,[,m])=>s+m.levels.length,0)
 const full=stationList.filter(([key,m])=>levels[key]===m.levels.at(-1)).length
 useEffect(()=>{if(reset)modal.current?.showModal()},[reset])
 useEffect(()=>{
  if(hidden)return
  function close(e:KeyboardEvent){if(e.key==='Escape'&&!reset)expand(false)}
  window.addEventListener('keydown',close)
  return ()=>window.removeEventListener('keydown',close)
 },[hidden,reset])
 useEffect(()=>{if(detail.current)detail.current.scrollTop=0},[id])
 useEffect(()=>{
  if(home&&station)document.getElementById('station-'+station)?.scrollIntoView({block:'center'})
 },[home,station])
 const inspect=useCallback((item:string)=>{
  tab(false);expand(false);resetList(n=>n+1);select(item)
 },[tab])
 function adjust(key:string){
  search('');choose(0);jump(key);tab(true)
 }
 const options=detailOptions(index,id,spots[id]??[],data.doors?.[id]?.length??0)
 const recipes=<RecipeCard key={id} {...{id,options,data,byId,inspect,levels,ll,get,lang,t,showTask}}/>
 return <main hidden={hidden} className="itemsPage">
  {home&&<div className="itemBar">
   <strong>{t('藏身处进度','Hideout progress')}</strong>
   <span className="itemMetric">{t('已建','Built')} <b>{achieved}</b> / {maximum} {t('级','levels')}</span>
   {home&&<><button className="itemTool" id="shopping" aria-expanded={drawer} onClick={()=>expand(!drawer)}><ShoppingBasket/>{t('待筹总清单','Shopping list')} <b>{shoppingList.length}</b></button>
    <button className="itemTool" id="reset-hideout" onClick={()=>confirm(true)}><RotateCcw/>{t('重置','Reset')}</button></>}
  </div>}
  <div className="itemSplit" hidden={home}>
   <LootCommandExplorer key={revision} mode="items-tab" {...{map,data,spots,required,totals,names,showMap}} hidden={hidden||home} selected={id} select={select}/>
   <div className="itemScroll" ref={detail}>{current?<Decision key={id} {...{market,data,options,item:current,b:totals.get(current.id),lang,t,showTask,showMap,names,adjust,recipes}}/>:special?<div className="decision">
    <article className="summaryCard"><div className="briefItem"><Art key={id} item={{id}}/><div><h1>{special[lang]}</h1><p>{t('任务专属物品','Quest item')}</p></div></div></article>
    <div className="detailBody">{recipes}</div>
   </div>:<div className="itemEmpty"><PackageOpen/>{t('没有符合条件的物品','No matches')}</div>}</div>
  </div>
  {home&&<div className="homeSplit">
   <div className="stations">
    <div className="stationBar"><Chips>{[t('全部','All'),t('未满级','In progress'),t('已满级','Maxed')].map((label,n)=><button key={n} aria-pressed={state===n} onClick={()=>choose(n)}>{label} <b>{[stationList.length,stationList.length-full,full][n]}</b></button>)}</Chips>
     {filterBox(modules,hq,search,t('搜索模块或所需物品','Station or material'))}</div>
    <div className="stationScroll"><div className="stationGrid">
     {stationList.map(([key,m])=>{
      const rows=data.rows.filter(r=>r[1]===key)
      const Icon=stationIcons[m.normalizedName]??Layers3
      const level=levels[key]||0,max=m.levels.at(-1)!,done=level===max
      const step=(delta:number)=>save(prev=>({...prev,[key]:Math.max(0,Math.min(max,(prev[key]||0)+delta))}))
      const term=normalize(hq)
      if((state===1&&done)||(state===2&&!done)||term&&!normalize(m.names.join(' ')).includes(term)&&!rows.some(r=>termsById.get(r[3])!.includes(term)))return null
      const next=materials.get(key+'/'+(level+1))
      return <article id={'station-'+key} key={key} className={'station'+(done?' complete':'')+(key===station?' targeted':'')}>
       <div className="stationHead">
        <h3 title={m.names[lang]}><Icon/><span>{m.names[lang]}</span></h3>
        <div className="levelStepper" role="group" aria-label={m.names[lang]}>
         <button aria-label={t('降低','Decrease ')+m.names[lang]+t('等级',' level')} disabled={level===0} onClick={()=>step(-1)}><Minus/></button>
         <b aria-live="polite" className={level?'built':''}>{level}/{max}</b>
         <button aria-label={t('提升','Increase ')+m.names[lang]+t('等级',' level')} disabled={done} onClick={()=>step(1)}><Plus/></button>
        </div>
       </div>
       {done||!next?<div className="materials"><span>{done?<><Check/>{t('已满级','Max level')}</>:t('下一级无物料需求','No materials required')}</span></div>:
        <Materials name={m.names[lang]} lang={lang} inspect={inspect} rows={next}/>}
      </article>
     })}
    </div></div>
   </div>
   <aside className="buyList" data-open={drawer}><h2><ShoppingBasket/>{t('待筹总清单','Shopping list')}<button aria-label={t('关闭','Close')} onClick={()=>expand(false)}><X/></button></h2>
    <div className="buySummary">{t('全部未建等级','Unbuilt levels')}<b>{shoppingList.length} {t('种','items')}</b></div>
    <WindowRows rows={shoppingList} height={50} empty={<p>{t('已全部建成','All built')}</p>} render={([key,b])=>{
     const i=byId.get(key)!
     const best=spots[key]?.[0]
     return <div key={key} className="buyRow"><button title={i.name[lang]} onClick={()=>inspect(key)}><Art item={i}/><span>{i.name[lang]}</span>{!!b.homeFir&&<em>FIR {num(b.homeFir)}</em>}<b>×{num(b.needed)}</b><ChevronRight/></button>
     {best&&<button className="buyMap" title={uiText(names[best[0]])+' / '+t('散落','Loose')+' '+best[1]+' / '+t('容器','Containers')+' '+best[2]} aria-label={t('前往地图','Show on map')} onClick={()=>showMap(best[0],key)}><MapPinned/></button>}</div>
    }}/>
   </aside>
  </div>}
  <dialog className="resetStation" ref={modal} onCancel={()=>confirm(false)} onClose={()=>confirm(false)}>
   <h2>{t('重置藏身处等级？','Reset hideout levels?')}</h2><p>{modeName(game,!!lang)} / {t('全部模块将回到 0 级，任务进度保留。','All stations return to level 0. Task progress is kept.')}</p>
   <button onClick={()=>modal.current?.close()}>{t('取消','Cancel')}</button><button onClick={()=>{save(()=>({}));modal.current?.close()}}>{t('确认重置','Reset levels')}</button>
  </dialog>
 </main>
}

type Details={recipes:ReactNode;market:ReturnType<typeof useMarket>}&Pick<Props,'data'|'names'|'showTask'|'showMap'>&{options:ReturnType<typeof detailOptions>;item:Entry;b?:Balance;lang:0|1;t:Tr;adjust:(key:string)=>void}
function Decision({market,data,options,item:i,b,lang,t,showTask,showMap,names,adjust,recipes}:Details){
 const {maps:sources,points,total,top}=options
 const [section,setSection]=useState<'places'|'recipes'>(options.initial)
 const [all,expand]=useState(false)
 const doors=new Map<string,number>()
 for(const [map] of data.doors?.[i.id]??[])doors.set(map,(doors.get(map)??0)+1)
 const mapName=(map:string)=>map==='factory'?t('工厂 / 日','Factory / Day'):map==='night-factory'?t('工厂 / 夜','Factory / Night'):uiText(names[map])
 const {avg,low,sell,currency}=market.prices[i.id]??{}

 const subtitle=itemSubtitle(i,lang)
 const need=b?.total??0
 const satisfied=b&&b.tasks.length+b.home.length===b.built
 function row(r:Demand){
  const title=r.level?data.stations[r.owner].names[lang]+'   LV '+r.level:data.taskNames[r.owner][lang]
  return <button key={r.key} className={'useRow'+(r.done?' satisfied':'')} onClick={()=>r.level?adjust(r.owner):showTask(r.owner)}>
   {r.done?<Check/>:<ArrowRight/>}<span title={title}>{title}</span>
   {r.alternatives&&<small title={t('全组共享，未重复计入必留数量','Shared target, excluded from required total')}>{r.alternatives}{t(' 选项',' options')}</small>}
   {r.findOnly&&<small>{t('仅寻找','Find only')}</small>}
   {r.fir&&<em>FIR</em>}<b>×{num(r.count)}</b><ChevronRight/>
  </button>
 }
 return <div className="decision">
  <article className="summaryCard">
   <div className="briefItem"><Art item={i}/>
    <div><h1>{i.name[lang]}</h1>{subtitle&&<p>{subtitle}</p>}<div className="itemMeta">{browseLabels(i).category[lang]}<span>{i.w} × {i.h}</span><span>{t('单格','Per slot')} {cash(perSlot(market.prices,i),currency)}</span></div></div>
    <div className={'keepMark'+(need?' needed':'')}><Package/>{need?t('需留 '+num(need)+' 个','Keep '+num(need)):satisfied?t('进度已满','Complete'):t('可出售','Can sell')}{!!b?.fir&&<em>FIR {num(b.fir)}</em>}</div>
   </div>
   <div className="market">
    <div>{t('跳蚤均价 24H','Flea avg 24h')}<b>{cash(avg,currency)}</b></div>
    <div>{t('最近低价','Last low')}<b>{cash(low,currency)}</b></div>
    <div>{t('商人最高收购','Best trader offer')}<b>{cash(sell)}</b></div>
    <PriceStatus market={market} t={t}/>
   </div>
  </article>
  <article className="requirements">
   <h2><ClipboardList/>{t('留存与缺口','Requirements')}<small>{t('按进度计算，未扣库存','Progress only, before inventory')}</small></h2>
   <div className="uses">
    <div><h4>{t('任务需求','Tasks')}<small>{b?.tasks.length??0}</small></h4>{b?.tasks.length?b.tasks.map(row):<p>{t('无任务需求','No task requirements')}</p>}</div>
    <div><h4>{t('藏身处需求','Hideout')}<small>{b?.home.length??0}</small><button onClick={()=>adjust(b?.home[0]?.owner??'')}>{t('去调整','Adjust')}<ArrowUpRight/></button></h4>
     {b?.home.length?b.home.map(row):<p>{t('无建造需求','No build requirements')}</p>}
    </div>
   </div>
   {!!b?.possible&&<footer>{t('多选任务可用任一候选交付，未计入必留数量。','Alternative items share one target and are excluded from the keep total.')}</footer>}
  </article>
  <article className="itemSections">
   <div className="detailTabs" role="group" aria-label={t('物品详情','Item details')}>
    <button aria-pressed={section==='places'} onClick={()=>setSection('places')}><MapPinned/>{t('点位与门锁','Locations & locks')}<b>{num(points)}</b></button>
    {total>0&&<button aria-pressed={section==='recipes'} onClick={()=>setSection('recipes')}><Wrench/>{t('制作与交换','Crafts & barters')}<b>{total}</b></button>}
   </div>
   <div key={section} className="detailBody">
   {section==='recipes'?recipes:<>
   {doors.size>0&&<>
    <h2><LegendIcon name="lock"/>{t('可开启的锁门','Doors unlocked')}</h2>
    <div className="sourceGrid doorSources">{[...doors].map(([map,n])=><button key={map} data-door-map={map} onClick={()=>showMap(map,i.id,true)}>
     <span>{mapName(map)}</span><b>×{n}</b><small>{t('定位 3D','3D map')}<ArrowUpRight/></small>
    </button>)}</div>
   </>}
   <h3 className="sourceTitle">{t('物资点位','Loot locations')}<small>{t('散落 / 容器','Loose / Containers')}</small></h3>
   {sources.length?<div className="sourceGrid">{(all?sources:top).map(([map,n,c])=><button key={map} data-item-map={map} onClick={()=>showMap(map,i.id)}>
    <span>{mapName(map)}</span><b className="sourceCounts" title={t('散落 / 容器','Loose / Containers')}>{n} <em>/ {c}</em></b><small><ArrowUpRight/></small></button>)}</div>:<p className="noSpots">{t('暂无已知点位','No known locations')}</p>}
   {sources.length>top.length&&<button className="moreMaps" aria-expanded={all} onClick={()=>expand(!all)}>
    {all?t('收起地图','Show fewer maps'):t('展开其余 '+(sources.length-top.length)+' 张地图','Show '+(sources.length-top.length)+' more maps')}<ChevronRight size={14}/>
   </button>}
   <footer><PackageOpen/>{t('容器参考：EFT Wiki','Container ref: EFT Wiki')}</footer>
   </>}
   </div>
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
    {a?.foundInRaid&&<small>FIR</small>}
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
  <div className="recipeGroups">
   {obtain.length&&uses.length?<>
    <button aria-pressed={!usage} onClick={()=>showUsage(false)}>{t('获取途径','Obtain')} <b>{obtain.length}</b></button>
    <button aria-pressed={usage} onClick={()=>showUsage(true)}>{t('材料用途','Uses')} <b>{uses.length}</b></button>
   </>:<strong>{usage?t('材料用途','Uses'):t('获取途径','Obtain')}<b>{options.total}</b></strong>}
  </div>
  <div key={String(usage)} className="recipeList">
   {(usage?uses:obtain).map(row)}
  </div>
 </div>
}
