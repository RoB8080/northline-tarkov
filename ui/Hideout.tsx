import {PageHeader,PageBody,PageFooter,PageSidebar,PageMain} from './PageShell'
import {ItemSlot} from './ItemSlot'
import {ItemHoverCard} from './ItemHoverCard'
import {FirBadge} from './FirBadge'
import {usePopup,layerActive} from './components/ui/layers'
import {useEffect,useMemo,useRef,useState,type ReactNode} from 'react'
import {Menu} from '@base-ui/react/menu'
import {ScrollArea} from '@base-ui/react/scroll-area'
import {AlertDialog} from '@base-ui/react/alert-dialog'
import {Boxes,Layers3,Utensils,Wrench,Crosshair,PackageOpen,ChevronDown,CircleCheck,House,ArrowRight,Clock3,Ellipsis,Info,MapPinned,Minus,Plus,RotateCcw,ShoppingBasket,X} from 'lucide-react'
import {Button} from './components/ui/button'
import {Checkbox} from './components/ui/checkbox'
import {SearchField} from './components/ui/search-field'
import {Switch} from './components/ui/switch'
import {Tabs,SegmentedControl} from './components/ui/tabs'
import {RecipeProfitTip} from './RecipeProfitTip'
import {Tooltip} from './components/ui/tooltip'
import {normalize,terms,type Balance,type Catalog,type Entry,type Ingredient,type Levels} from './item-index'
import {craftDuration,currentNeeds,groupCrafts,lanes,craftProfit,orderedInputs,quotes,upgrades,type Need,type Craft,type Quotes,type Sort,type Upgrade} from './craft-plan'
import {modeName,type Game} from './profile'
import {uiText} from './i18n'
import type {Status} from './types'
import type {useMarket} from './use-market'
import {Flame,Power,Fan,ShieldCheck,ShowerHead,Droplets,HeartPulse,Armchair,Radio,BookOpen,Lightbulb,Trophy,Wind,Sun,Beer,Bitcoin,TreePine,Dumbbell,BrickWall,Shirt,CircleDot} from 'lucide-react'
import './hideout.css'

const stationIcons:Record<string,typeof Layers3>={
 stash:Boxes,heating:Flame,generator:Power,vents:Fan,security:ShieldCheck,lavatory:ShowerHead,
 'water-collector':Droplets,medstation:HeartPulse,'nutrition-unit':Utensils,'rest-space':Armchair,workbench:Wrench,
 'intelligence-center':Radio,'shooting-range':Crosshair,library:BookOpen,'scav-case':PackageOpen,illumination:Lightbulb,
 'hall-of-fame':Trophy,'air-filtering-unit':Wind,'solar-power':Sun,'booze-generator':Beer,'bitcoin-farm':Bitcoin,
 'christmas-tree':TreePine,gym:Dumbbell,'defective-wall':BrickWall,'weapon-rack':Crosshair,'gear-rack':Shirt,'cultist-circle':CircleDot
}


export type HomePage='crafts'|'stations'
type Props={
 data:Catalog;levels:Levels;ll:Levels;save:(fn:(v:Levels)=>Levels)=>void
 market:ReturnType<typeof useMarket>;hidden:boolean;game:Game
 get:(id:string)=>Status;totals:Map<string,Balance>;byId:Map<string,Entry>
 spots:Record<string,[string,number,number][]>;names:Record<string,string>
 inspect:(id:string)=>void;showMap:(map:string,item:string)=>void
 page:HomePage;setPage:(page:HomePage)=>void;station:string;jump:(id:string)=>void
 checked:Set<string>;check:(keys:Set<string>)=>void
 lang:0|1;t:(zh:string,en:string)=>string
}
type Plan=ReturnType<typeof upgrades>
type Context=Pick<Props,'data'|'byId'|'lang'|'t'|'inspect'|'spots'|'names'|'showMap'>
const num=(n:number)=>Math.round(n).toLocaleString('en-US')
function More({p}:{p:Props}){
 const {game,lang,t}=p
 const trigger=useRef<HTMLButtonElement>(null),cancel=useRef<HTMLButtonElement>(null)
 const {open,onOpenChange:confirm}=usePopup()
 useEffect(()=>{if(p.hidden)confirm(false)},[p.hidden])
 return <>
  <Menu.Root {...usePopup()}>
   <Menu.Trigger ref={trigger} render={<Button variant="ghost" id="hideout-more" aria-label={t('更多操作','More actions')}/>}><Ellipsis/></Menu.Trigger>
   <Menu.Portal><Menu.Positioner className="nlPosition" align="end" sideOffset={6}>
    <Menu.Popup className="hoMenu">
     <Menu.Item id="reset-hideout" onClick={()=>confirm(true)}><RotateCcw/>{t('重置藏身处进度','Reset hideout progress')}</Menu.Item>
    </Menu.Popup>
   </Menu.Positioner></Menu.Portal>
  </Menu.Root>
  <AlertDialog.Root open={open} onOpenChange={confirm}>
   <AlertDialog.Portal>
    <AlertDialog.Backdrop className="nlBackdrop"/>
    <AlertDialog.Popup className="nlAlert" initialFocus={cancel} finalFocus={trigger}>
     <AlertDialog.Title>{t('重置藏身处进度？','Reset hideout progress?')}</AlertDialog.Title>
     <AlertDialog.Description>{modeName(game,!!lang)} / {t('清空设施等级与材料勾选，保留任务进度。','Clears station levels and checked materials. Task progress is kept.')}</AlertDialog.Description>
     <div className="nlAlertActions">
      <AlertDialog.Close ref={cancel} render={<Button variant="secondary"/>}>{t('取消','Cancel')}</AlertDialog.Close>
      <AlertDialog.Close render={<Button variant="danger"/>} onClick={()=>{p.save(()=>({}));p.check(new Set());p.jump('')}}>{t('确认重置','Reset levels')}</AlertDialog.Close>
     </div>
    </AlertDialog.Popup>
   </AlertDialog.Portal>
  </AlertDialog.Root>
 </>
}

function reasons(p:Props,need?:Need){
 const {data,levels,lang}=p
 return {
  tasks:need?[...need.tasks].map(([id,n])=>(data.taskNames[id]?.[lang]??id)+' ×'+num(n)):[],
  stations:need?[...need.stations].map(([id,n])=>data.stations[id].names[lang]+' Lv.'+((levels[id]??0)+1)+' ×'+num(n)):[]
 }
}

export function Hideout(p:Props){
 const {page,setPage,t,levels,data,checked,market,hidden,totals,get,lang}=p
 const plan=useMemo(()=>upgrades(data,levels,checked),[data,levels,checked])
 const [,tick]=useState(Date.now)
 useEffect(()=>{
  if(hidden)return
  const timer=setInterval(()=>tick(Date.now()),15000)
  return ()=>clearInterval(timer)
 },[hidden])
 const prices=quotes(market,Date.now(),p)
 const needs=useMemo(()=>currentNeeds(totals,plan.materials,get),[totals,plan,get])
 return <div className={'hideoutPage '+(page==='crafts'?'crafting':'')}>
  <div className="hoTop"><More p={p}/></div>
  <Tabs<HomePage> listElement={<PageHeader/>} value={page} onChange={setPage} className="stationBar" panelClassName="hoBody" label={t('藏身处','Hideout')}
    options={[[ 'crafts',<><Wrench/>{t('制作','Crafts')}</>],['stations',<><Layers3/>{t('设施升级','Stations')}</>]]}>
   <ItemHoverCard hidden={hidden} details={({id,output,material,count})=>{
    const item=p.byId.get(id),map=p.spots[id]?.[0]?.[0],need=needs.get(id)
    const why=reasons(p,need),sale=output?prices.sell(id,count):material?prices.material(id):null
    return {item,name:item?.name[lang]??data.recipes?.questNames[id]?.[lang]??id,
     price:prices.reference(id),unit:output||material?sale?.unit:prices.buy(id),vendor:sale?.trader,direct:sale&&'direct' in sale?sale.direct:undefined,
     needs:[...why.tasks,...why.stations],fir:need?.fir,
     inspect:()=>p.inspect(id),map:map?()=>p.showMap(map,id):undefined}
   }}>
    {page==='crafts'?<Board p={p} prices={prices} needs={needs}/>:<Stations p={p} plan={plan}/>}
   </ItemHoverCard>
  </Tabs>
 </div>
}

function Material({p,id,count,fir=0,children,extra}:{p:Context;id:string;count:number;fir?:number;children?:ReactNode;extra?:ReactNode}){
 const {byId,data,t,lang}=p
 const item=byId.get(id),name=item?.name[lang]??data.recipes?.questNames[id]?.[lang]??id
 const best=p.spots[id]?.[0],map=best&&uiText(p.names[best[0]]??best[0])
 const locate=map&&t('去地图查看 ','Show on map ')+map+' / '+name
 return <div className="hoMaterial">
  {children}
  <ItemSlot id={id} item={item} name={name} count={count} onClick={()=>p.inspect(id)}/>
  {extra}
  <span className="hoQty">
   <b>{fir===count&&<FirBadge/>}×{num(count)}</b>
   {fir>0&&fir<count&&<span>{t('含','incl.')}<FirBadge/>{num(fir)}</span>}
  </span>
  {best?<Button variant="ghost" className="hoMap" title={locate} aria-label={locate} onClick={()=>p.showMap(best[0],id)}><MapPinned/></Button>:<span className="hoMap"/>}
 </div>
}

function Board({p,prices,needs}:{p:Props;prices:Quotes;needs:Map<string,Need>}){
 const {data,t,levels,hidden,get}=p
 const [filter,search]=useState(''),[needed,only]=useState(false),[sort,order]=useState<Sort>('need')
 const [guide,hint]=useState(true),[preview,toggle]=useState<boolean>()
 const input=useRef<HTMLInputElement>(null),rail=useRef<HTMLDivElement>(null)
 useEffect(()=>{
  if(hidden)return
  function focus(e:KeyboardEvent){
   if(layerActive(e)||e.key!=='/'||e.isComposing||e.ctrlKey||e.metaKey||e.altKey||(e.target as Element)?.closest('input,textarea,[role=menu],[role=alertdialog],[contenteditable]'))return
   e.preventDefault();input.current?.focus();input.current?.select()
  }
  const el=rail.current!
  function wheel(e:WheelEvent){
   if(!e.deltaY||e.ctrlKey||e.deltaX||el.scrollWidth<=el.clientWidth)return
   const list=(e.target as Element).closest('.craftList')
   if(!e.shiftKey&&list&&(e.deltaY<0?list.scrollTop>0:list.scrollTop+list.clientHeight<list.scrollHeight-1))return
   e.preventDefault()
   el.scrollLeft+=e.deltaY*(e.deltaMode===1?20:e.deltaMode===2?el.clientWidth:1)
  }
  el.addEventListener('wheel',wheel,{passive:false})
  window.addEventListener('keydown',focus)
  return ()=>{el.removeEventListener('wheel',wheel);window.removeEventListener('keydown',focus)}
 },[hidden])
 const groups=groupCrafts(data.recipes?.crafts??[],levels,get,needs,prices,sort)
 const term=normalize(filter)
 const matches=(id:string)=>{
  const item=p.byId.get(id)
  return (item?terms(item):normalize(data.recipes?.questNames[id]?.join(' ')??'')).includes(term)
 }
 const {visible,inactive,first,showUnbuilt}=lanes(groups,levels,preview,needed,term?matches:undefined)
 const needText=t('仅看所需','Needed only'),unbuilt=t('未建设施','Unbuilt')+' ('+inactive.length+')'
 return <>
  <div className="hoTools">
   <SearchField ref={input} value={filter} onChange={search} placeholder={t('搜索产物或材料…','Search products or materials…')}><kbd>/</kbd></SearchField>
   <label><Switch label={needText} checked={needed} onChange={only}/>{needText}</label>
   {!!inactive.length&&<label><Switch label={unbuilt} checked={showUnbuilt} onChange={toggle}/>{unbuilt}</label>}
   <SegmentedControl<Sort> label={t('配方排序','Sort crafts')} value={sort} onChange={order}
    options={[[ 'need',t('需求优先','Needed')],['hour',t('小时利润','Profit/hr')],['batch',t('单次利润','Profit')]]}/>
  </div>
  <PageBody className="craftBoard">
   {first&&guide&&<div className="hoNotice"><Info/>{t('当前为配方预览，填写已建设施等级后显示可制作的配方。','Previewing recipes. Set station levels to see unlocked crafts.')}
    <Button variant="secondary" onClick={()=>{p.jump('');p.setPage('stations')}}>{t('去设施升级填写等级','Set station levels')}</Button>
    <Button variant="ghost" aria-label={t('关闭','Dismiss')} onClick={()=>hint(false)}><X/></Button>
   </div>}
   <div className="hoLanes" ref={rail}>
    {visible.map(l=><StationLane prices={prices} key={l.id} {...l} sort={sort} p={p}/>)}
    {!visible.length&&<p className="hoEmpty">{t('没有符合条件的配方','No matching recipes')}</p>}
   </div>
  </PageBody>
  <PageFooter className="craftLegend">
   <span><CircleCheck/>{t('任务所需','Quest needs')}</span>
   <span><House/>{t('藏身处升级所需','Hideout upgrades')}</span>
   <span><Wrench/>{t('工具不消耗','Tools kept')}</span>
   {(!prices.flea||!prices.trader)&&!p.market.loading&&<Button variant="ghost" size="xs" onClick={()=>void p.market.refresh(true)}>{t('刷新价格','Refresh prices')}</Button>}
   <span>{t('跳蚤收益已扣预估税，未计燃料与技能加成','Flea tax estimated. Fuel and skill bonuses excluded.')}</span>
  </PageFooter>
 </>
}

function StationLane({p,id,level,rows,sort,prices}:{p:Props;prices:Quotes;id:string;level:number;rows:Craft[];sort:Sort}){
 const s=p.data.stations[id],Icon=stationIcons[s.normalizedName]??Layers3
 const name=s.names[p.lang]
 return <article className="craftLane" data-unbuilt={!level}>
  <div className="hoHead"><Icon/><h3>{name}</h3><b>Lv.{level}</b><span>{rows.length}</span></div>
  <ScrollArea.Root className="craftScroll">
   <ScrollArea.Viewport className="craftList" aria-label={name}>
    <ScrollArea.Content>
     {rows.map(c=><CraftCard prices={prices} key={c.recipe.id} c={c} p={p} sort={sort} preview={!level}/>)}
     {!rows.length&&<p className="hoEmpty">{p.t('当前进度尚未解锁配方','No unlocked recipes yet')}</p>}
    </ScrollArea.Content>
   </ScrollArea.Viewport>
   <ScrollArea.Scrollbar className="craftBar"><ScrollArea.Thumb/></ScrollArea.Scrollbar>
  </ScrollArea.Root>
 </article>
}

function CraftCard({p,c,sort,preview,prices}:{p:Props;prices:Quotes;c:Craft;sort:Sort;preview:boolean}){
 const {recipe:r,need,profit}=c
 const {data,t,lang}=p
 const why=reasons(p,need)
 const task=why.tasks.length>0,upgrade=why.stations.length>0
 const inputs=orderedInputs(r)
 function slot([id,count,a]:Ingredient,index:number,output=false){
  const item=p.byId.get(id),name=item?.name[lang]??data.recipes?.questNames[id]?.[lang]??id
  const tool=a?.tool
  return <ItemSlot material={!output} key={id+':'+index} variant={output?'output':'ingredient'} {...{id,item,name,count,tool,functional:a?.functional}} onClick={()=>p.inspect(id)}/>
 }
 const title=p.byId.get(r.output[0])!.name[lang]
 const gain=craftProfit(profit,lang)
 return <div className="craftCard" data-priority={task?'quest':upgrade?'station':undefined}>
  <div className="craftTitle"><strong title={title}>{title}</strong>
   {preview&&<small>Lv.{r.level}</small>}
   {task&&<Tooltip side="bottom" content={why.tasks.join(' / ')}><span className="questMark" tabIndex={0} aria-label={why.tasks.join(' / ')}><CircleCheck/></span></Tooltip>}
   {upgrade&&<Tooltip side="bottom" content={why.stations.join(' / ')}><span className="stationMark" tabIndex={0} aria-label={why.stations.join(' / ')}><House/></span></Tooltip>}
  </div>
  <div className="craftFormula">
   <div>{inputs.map((i,n)=>slot(i,n))}</div>
   <ArrowRight/>{slot(r.output,0,true)}
  </div>
  <div className="craftStats">
   <Clock3/>{craftDuration(r.duration,lang)}
   <Tooltip side="bottom" content={<RecipeProfitTip recipe={r} byId={p.byId} {...{data,prices,lang}}/>}>
    <span className="craftProfit" tabIndex={0} data-sign={gain?.sign} data-hour={sort==='hour'}>
     <Info/>{gain?<><span>{gain.batch}</span>{' '}<span>{gain.hour}</span></>:'—'}
    </span>
   </Tooltip>
  </div>
 </div>
}

type MaterialFilter='all'|'fir'|'shared'
function Stations({p,plan}:{p:Props;plan:Plan}){
 const {t,lang,data,station,jump,checked,check}=p
 const {stations,materials}=plan
 const current=stations.find(s=>s.id===station)
 const complete=stations.filter(s=>s.level===s.max)
 const [show,expand]=useState(()=>complete.some(s=>s.id===station))
 const [query,search]=useState('')
 const [filter,setFilter]=useState<MaterialFilter>('all')
 const term=normalize(query)
 const list=useRef<HTMLDivElement>(null)
 const name=(id:string)=>data.stations[id].names[lang]
 const ready=t('本级材料已齐，请核对其他升级条件','Materials ready. Check other requirements.')
 const stationMatch=(id:string)=>normalize(data.stations[id].names.join(' ')).includes(term)
 const itemMatch=(id:string)=>{
  const item=p.byId.get(id)
  return item&&terms(item).includes(term)
 }
 const matches=(s:Upgrade)=>!term||stationMatch(s.id)||s.rows.some(r=>itemMatch(r[3]))
 function find(value:string){
  search(value)
  if(current&&normalize(value))jump('')
 }
 useEffect(()=>{
  if(!station)return
  const row=list.current?.querySelector<HTMLElement>('[data-selected=true]')
  row?.scrollIntoView({block:'nearest'})
 },[station,show])
 function step(s:Upgrade,delta:number){
  const keys=new Set(checked)
  for(const [key,owner] of data.rows)if(owner===s.id)keys.delete(key)
  check(keys)
  p.save(v=>({...v,[s.id]:Math.min(s.max,Math.max(0,(v[s.id]??0)+delta))}))
  jump(s.id)
  if(s.level+delta===s.max)expand(true)
 }
 function row(s:Upgrade){
  const full=s.level===s.max
  const text=full?t('已满级','Max level'):!s.missing?ready:t('待筹 '+s.missing+' 种材料',s.missing+' materials remaining')
  return <div key={s.id} className="hoStation" data-selected={s.id===station} data-station={s.id}>
   <Button variant="ghost" title={text} aria-pressed={s.id===station} onClick={()=>jump(s.id)}>
    <i data-state={full?'full':!s.missing?'ready':s.missing<=2?'near':'later'}/><span>{name(s.id)}</span>
   </Button>
   <Button variant="ghost" disabled={!s.level} aria-label={t('降低等级 ','Decrease level ')+name(s.id)} onClick={()=>step(s,-1)}><Minus/></Button>
   <b>Lv.{s.level}</b>
   <Button variant="ghost" disabled={full} aria-label={t('提升等级 ','Increase level ')+name(s.id)} onClick={()=>step(s,1)}><Plus/></Button>
  </div>
 }
 const title=t('下一级待筹汇总','Next upgrade materials')
 const Icon=current?stationIcons[data.stations[current.id].normalizedName]??Layers3:ShoppingBasket
 const counts=[...materials].filter(([id,n])=>
  (!term||itemMatch(id)||[...n.stations.keys()].some(stationMatch))&&
  (filter==='all'||(filter==='fir'?n.fir>0:n.stations.size>1))
 ).sort((a,b)=>Number(!!b[1].fir)-Number(!!a[1].fir)||b[1].stations.size-a[1].stations.size||b[1].count-a[1].count)
 return <PageBody className="hoStations">
  <PageSidebar scroll="nested">
   <SearchField value={query} onChange={find} placeholder={t('搜索设施或升级材料','Search stations or materials')}/>
   <Button className="hoSummary" variant="ghost" aria-pressed={!current} onClick={()=>jump('')}><ShoppingBasket/>{title} ({counts.length})</Button>
   <div className="hoStationList" ref={list}>
    {stations.filter(s=>s.level<s.max&&matches(s)).map(row)}
    {!term&&!!complete.length&&<Button className="hoMore" variant="ghost" aria-expanded={show} onClick={()=>expand(!show)}>{t('已满级','Max level')} ({complete.length})<ChevronDown/></Button>}
    {(show||term)&&complete.filter(matches).map(row)}
    {term&&!stations.some(matches)&&<p className="hoEmpty">{t('未找到设施','No matching stations')}</p>}
   </div>
  </PageSidebar>
  <PageMain scroll="nested" className="hoShopping" key={station} data-detail={!!current}>
   <div className="hoShoppingHead">
    <h2><Icon/>{current?name(current.id):title}
     {current?<b>Lv.{current.level}{current.level<current.max?' → Lv.'+(current.level+1):''}</b>
      :<b aria-live="polite">{t(counts.length+' 项',counts.length===1?'1 item':counts.length+' items')}</b>}
    </h2>
    {current?!!current.rows.length&&<span className="hoProgress" aria-live="polite">
     {t('已备齐 ','Ready ')}<b>{current.rows.length-current.missing} / {current.rows.length}</b>{t(' 项','')}
    </span>:<SegmentedControl<MaterialFilter> label={t('待筹筛选','Filter materials')} value={filter} onChange={setFilter}
     options={[['all',t('全部','All')],['fir',t('仅需战局内找到','Found in Raid')],['shared',t('多设施共用','Shared')]]}/>}
   </div>
   {current?<>{current.level===current.max?<p>{t('已满级','Max level')}</p>:<>
    <p>{current.missing?t('勾选已备齐的材料，本次使用期间从待筹汇总中扣除。','Checked materials are removed from the list for this session.'):ready}</p>
    <div className="hoNeeds">{current.rows.map(([key,,,id,count,fir])=>
     <Material key={key} p={p} id={id} count={count} fir={fir?count:0}>
      <Checkbox label={t('已备齐 ','Have enough ')+(p.byId.get(id)?.name[lang]??id)} checked={checked.has(key)} onChange={on=>{
       const keys=new Set(checked)
       if(on)keys.add(key);else keys.delete(key)
       check(keys)
      }}/>
     </Material>)}</div>
   </>}</>:counts.length?<div className="hoNeeds" key={term+':'+filter}>{counts.map(([id,n])=>
    <Material key={id} p={p} id={id} count={n.count} fir={n.fir}
     extra={<small>{n.stations.size>1?t(n.stations.size+' 处设施',n.stations.size+' stations'):name([...n.stations.keys()][0])}</small>}/>
   )}</div>:<div className="hoEmpty">
    {materials.size?<>{t('没有匹配的待筹材料','No matching materials')}
     <Button variant="ghost" onClick={()=>{search('');setFilter('all')}}>{t('清除筛选','Clear filters')}</Button>
    </>:t('当前没有待筹材料','No outstanding materials')}
   </div>}
  </PageMain>
 </PageBody>
}
