import {FirBadge} from './FirBadge'
import {usePopup,layerActive} from './components/ui/layers'
import {useEffect,useLayoutEffect,useMemo,useRef,useState,type ReactNode} from 'react'
import {Menu} from '@base-ui/react/menu'
import {AlertDialog} from '@base-ui/react/alert-dialog'
import {Boxes,Layers3,Utensils,Wrench,Crosshair,PackageOpen,ChevronDown,Clock3,Ellipsis,Info,MapPinned,Minus,Plus,RotateCcw,ShoppingBasket,X} from 'lucide-react'
import {Button} from './components/ui/button'
import {Checkbox} from './components/ui/checkbox'
import {SearchField} from './components/ui/search-field'
import {Switch} from './components/ui/switch'
import {Tabs,SegmentedControl} from './components/ui/tabs'
import {Tooltip} from './components/ui/tooltip'
import {Art} from './ItemArt'
import {normalize,terms,type Balance,type Catalog,type Entry,type Ingredient,type Levels} from './item-index'
import {currentNeeds,groupCrafts,quotes,upgrades,type Craft,type Quotes,type Sort,type Upgrade} from './craft-plan'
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
 data:Catalog;levels:Levels;save:(fn:(v:Levels)=>Levels)=>void
 market:ReturnType<typeof useMarket>;hidden:boolean;game:Game
 get:(id:string)=>Status;totals:Map<string,Balance>;byId:Map<string,Entry>
 spots:Record<string,[string,number,number][]>;names:Record<string,string>
 inspect:(id:string)=>void;showMap:(map:string,item:string)=>void;showTask:(task:string)=>void
 page:HomePage;setPage:(page:HomePage)=>void;station:string;jump:(id:string)=>void
 checked:Set<string>;check:(keys:Set<string>)=>void
 lang:0|1;t:(zh:string,en:string)=>string
}
type Plan=ReturnType<typeof upgrades>
type Context=Pick<Props,'data'|'byId'|'lang'|'t'|'inspect'|'showTask'|'spots'|'names'|'showMap'>
const num=(n:number)=>Math.round(n).toLocaleString('en-US')
const rub=(n?:number|null)=>n==null?'—':num(n)+' ₽'
function duration(n:number){
 return [Math.floor(n/3600),Math.floor(n/60)%60,n%60].map(x=>String(x).padStart(2,'0')).join(':')
}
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

export function Hideout(p:Props){
 const {page,setPage,t,levels,data,checked}=p
 const plan=useMemo(()=>upgrades(data,levels,checked),[data,levels,checked])
 return <div className="hideoutPage">
  <div className="hoTop"><More p={p}/></div>
  <Tabs<HomePage> value={page} onChange={setPage} className="stationBar" panelClassName="hoBody" label={t('藏身处','Hideout')}
   options={[[ 'crafts',<><Wrench/>{t('制作','Crafts')}</>],['stations',<><Layers3/>{t('设施升级','Stations')}</>]]}>
   {page==='crafts'?<Board p={p} plan={plan}/>:<Stations p={p} plan={plan}/>}
  </Tabs>
 </div>
}

function Material({p,id,count,fir=0,children,extra}:{p:Context;id:string;count?:number;fir?:number;children?:ReactNode;extra?:ReactNode}){
 const {byId,data,t,lang}=p
 const item=byId.get(id),name=item?.name[lang]??data.recipes?.questNames[id]?.[lang]??id
 const best=p.spots[id]?.[0],map=best&&uiText(p.names[best[0]]??best[0])
 const locate=map&&t('去地图查看 ','Show on map ')+map+' / '+name
 return <div className="hoMaterial">
  {children}
  <Button className="hoProduct" variant="ghost" onClick={()=>p.inspect(id)} title={name}>
   <Art key={id} item={item??{id}}/><span>{name}</span>
  </Button>
  {fir>0&&<FirBadge count={fir!==count?fir:undefined}/>}
  {count!=null&&<b>×{num(count)}</b>}
  {extra}
  {best?<Button variant="ghost" className="hoMap" title={locate} aria-label={locate} onClick={()=>p.showMap(best[0],id)}><MapPinned/></Button>:<span className="hoMap"/>}
 </div>
}

function Board({p,plan}:{p:Props;plan:Plan}){
 const {data,lang,t,levels,market,hidden,totals,get}=p
 const [filter,search]=useState(''),[needed,only]=useState(false),[sort,order]=useState<Sort>('need')
 const [guide,hint]=useState(true),[preview,expand]=useState(false)
 const [,tick]=useState(Date.now)
 const input=useRef<HTMLInputElement>(null)
 useEffect(()=>{
  if(hidden)return
  const timer=setInterval(()=>tick(Date.now()),15000)
  function focus(e:KeyboardEvent){
   if(layerActive(e)||e.key!=='/'||e.isComposing||e.ctrlKey||e.metaKey||e.altKey||(e.target as Element)?.closest('input,textarea,[role=menu],[role=alertdialog],[contenteditable]'))return
   e.preventDefault();input.current?.focus();input.current?.select()
  }
  window.addEventListener('keydown',focus)
  return ()=>{clearInterval(timer);window.removeEventListener('keydown',focus)}
 },[hidden])
 const prices=quotes(market,Date.now())
 const needs=currentNeeds(totals,plan.materials,get)
 const groups=groupCrafts(data.recipes?.crafts??[],levels,get,needs,prices,sort)
 const active=[...groups.keys()].filter(id=>levels[id]>0).sort((a,b)=>groups.get(b)!.length-groups.get(a)!.length)
 const inactive=[...groups.keys()].filter(id=>!levels[id])
 function edit(id=''){p.jump(id);p.setPage('stations')}
 const term=normalize(filter)
 const matches=(id:string)=>{
  const item=p.byId.get(id)
  return (item?terms(item):normalize(data.recipes?.questNames[id]?.join(' ')??'')).includes(term)
 }
 function cards(ids:string[]){
  return ids.flatMap(id=>{
   const station=data.stations[id]
   const all=groups.get(id)!
   const rows=all.filter(({recipe:r,need})=>(!needed||need)&&(!term||normalize(station.names.join(' ')).includes(term)
    ||matches(r.output[0])||r.inputs.some(a=>matches(a[0]))||r.questItems?.some(matches)))
   if(!rows.length&&(needed||term))return []
   return [<StationCard key={id} {...{p,id,sort,prices,rows}} level={levels[id]??0} edit={()=>edit(id)}/>]
  })
 }
 const board=cards(active),locked=cards(inactive)
 const explanation=t('按当前跳蚤/商人实时价估算，未含燃料与手续费。耗材按跳蚤低价或均价，工具不计。缺价时显示 —。','Estimated from flea and trader prices, excluding fuel and fees. Inputs use flea lows or averages. Tools are kept. Missing prices show —.')
 const needsLabel=t('仅看刚需','Essentials only')
 return <>
  <div className="hoTools">
   <SearchField ref={input} value={filter} onChange={search} placeholder={t('搜索产物、材料或设施','Search products, materials or stations')}><kbd>/</kbd></SearchField>
   <label><Switch label={needsLabel} checked={needed} onChange={only}/>{needsLabel}</label>
   <div className="hoSort">
    <SegmentedControl<Sort> label={t('配方排序','Sort crafts')} value={sort} onChange={order}
     options={[[ 'need',t('刚需优先','Essentials first')],['hour',t('按小时利润','Profit / hour')],['batch',t('按单次利润','Profit / craft')]]}/>
    <Tooltip content={explanation}><Button variant="ghost" aria-label={explanation}><Info/></Button></Tooltip>
   </div>
  </div>
  <div className="hoScroll">
   {!active.length&&guide&&!!inactive.length&&<div className="hoNotice"><Info/>{t('先填写已建设施等级，即可查看解锁的制作配方。','Set your station levels to see unlocked crafts.')}
    <Button variant="secondary" onClick={()=>edit(inactive[0])}>{t('填写等级','Set levels')}</Button>
    <Button variant="ghost" aria-label={t('关闭','Dismiss')} onClick={()=>hint(false)}><X/></Button></div>}
   {active.length>0&&!prices.flea&&!market.loading&&<div className="hoNotice"><Info/>{t('暂无有效报价，仍可查看配方和刚需。','No current prices. Recipes and essentials are still available.')}<Button variant="secondary" onClick={()=>void market.refresh(true)}>{t('刷新价格','Refresh prices')}</Button></div>}
   {!!board.length&&<div className="hoGrid">{board}</div>}
   {!board.length&&(active.length>0||!locked.length)&&<p className="hoEmpty">{groups.size?t('没有符合条件的已解锁配方','No matching unlocked recipes'):t('当前数据包没有制作配方','No crafting recipes in this catalog')}</p>}
   {!!inactive.length&&<div className="hoLocked">
    <Button variant="ghost" aria-expanded={preview} onClick={()=>expand(!preview)}><ChevronDown/>{t('未建设施','Unbuilt stations')} ({inactive.length})<span>{t('预览配方','Preview recipes')}</span></Button>
    <Button variant="secondary" onClick={()=>edit(inactive[0])}>{t('去设施升级','Set station levels')}</Button>
   </div>}
   {preview&&(locked.length?<div className="hoGrid hoPreview">{locked}</div>:<p className="hoEmpty">{t('没有符合条件的配方','No matching recipes')}</p>)}
  </div>
 </>
}

type CardProps={p:Context;id:string;level:number;rows:Craft[];sort:Sort;prices:Quotes;edit:()=>void}
function StationCard({p,id,level,rows,sort,prices,edit}:CardProps){
 const {t,data,lang}=p
 const [all,expand]=useState(false),[selected,open]=useState('')
 // Reserve grid tracks for the measured card, including its expanding recipe.
 // A short station need not leave a hole next to a long one.
 const card=useRef<HTMLElement>(null)
 useLayoutEffect(()=>{
  const el=card.current!
  const observer=new ResizeObserver(([{contentRect:{height}}])=>{
   if(height)el.style.gridRowEnd='span '+Math.ceil((height+16)/4)
  })
  observer.observe(el)
  return ()=>observer.disconnect()
 },[])
 const s=data.stations[id],Icon=stationIcons[s.normalizedName]??Layers3
 const label=sort==='batch'?t('单次利润','Profit / craft'):t('小时利润','Profit / hour')
 return <article ref={card} className="hoCard" data-owner={id}>
  <div className="hoHead"><Icon/><h3>{s.names[lang]}</h3>
   {level?<b>Lv.{level}</b>:<Button variant="secondary" onClick={edit}>{t('填写等级','Set level')}</Button>}
   <span>{label}</span>
  </div>
  {(all?rows:rows.slice(0,5)).map(c=>{
   const {recipe:r,need,profit}=c
   const item=p.byId.get(r.output[0])!,name=item.name[lang]
   const show=selected===r.id
   const amount=sort==='batch'?profit?.batch:profit?.hour
   const reason=need?.tasks.length?t('任务','Task'):t('升级','Upgrade')
   return <div className="hoEntry" data-expanded={show} key={r.id}>
    <Button variant="ghost" className="hoRow" aria-expanded={show} onClick={()=>open(show?'':r.id)}>
     <Art item={item}/>
     <span className="hoName" title={name}>{name}</span><b>×{num(r.output[1])}</b>
     {!level&&<span>Lv.{r.level}</span>}
     {need&&<span className="hoNeed">{!!need.fir&&<FirBadge/>}{reason}</span>}
     <small><Clock3/>{duration(r.duration!)}</small>
     <b className="hoGain" data-sign={Math.sign(amount??0)}>{rub(amount)}</b><ChevronDown/>
    </Button>
    <div className="hoExpand" inert={!show}>
     <div>{show&&<RecipeDetails {...{c,prices,p}}/>}</div>
    </div>
   </div>
  })}
  {!rows.length&&<p className="hoEmpty">{t('当前等级或任务进度尚未解锁配方','No recipes unlocked at your current progress')}</p>}
  {rows.length>5&&<Button variant="ghost" className="hoMore" aria-expanded={all} onClick={()=>expand(!all)}>
   {all?t('收起','Show fewer'):t('展开全部 '+rows.length+' 条','Show all '+rows.length+' recipes')}<ChevronDown/>
  </Button>}
 </article>
}

function RecipeDetails({c,p,prices}:{c:Craft;p:Context;prices:Quotes}){
 const {recipe:r,need,profit}=c
 const {t,lang,data}=p
 function parts(rows:Ingredient[],label:string){
  return rows.length>0&&<>
   <h4>{label}<span>{t('单价','Unit price')}</span></h4>
   {rows.map(([id,count,a],i)=><Material key={i} {...{id,count,p}} extra={<>
    {a?.functional&&<span>{t('需完好','Functional')}</span>}
    <small>{rub(prices.buy(id))}</small></>}/>)}
  </>
 }
 return <div className="hoDetails">
  <Button variant="ghost" className="hoLink" onClick={()=>p.inspect(r.output[0])}>{p.byId.get(r.output[0])!.name[lang]} ×{r.output[1]}</Button>
  {need&&<div className="hoReasons">
   <span>{t('待筹 ','Needed ')}×{num(need.count)}</span>
   {!!need.fir&&<FirBadge count={need.fir}/>}
   {need.tasks.map(task=><Button variant="ghost" key={task} onClick={()=>p.showTask(task)}>{data.taskNames[task]?.[lang]}</Button>)}
   {need.stations.map(id=><span key={id}>{data.stations[id].names[lang]}</span>)}
  </div>}
  {c.gate.missingTask&&r.task&&<Button variant="ghost" onClick={()=>p.showTask(r.task!)}>{t('需完成 ','Requires ')}{data.taskNames[r.task]?.[lang]}</Button>}
  {r.editions&&<p>{t('限定版本 ','Editions ')}{r.editions.join(', ')}</p>}
  {parts(r.inputs.filter(i=>!i[2]?.tool),t('消耗材料','Consumed materials'))}
  {parts(r.inputs.filter(i=>i[2]?.tool),t('保留工具（不消耗）','Tools kept (not consumed)'))}
  {r.questItems&&<><h4>{t('需任务物品','Quest items required')}</h4>{r.questItems.map(id=><Material key={id} p={p} id={id}/>)}</>}
  {profit?<div className="hoCost">
   <span>{t('耗材 ','Inputs ')}{rub(profit.cost)}</span>
   <span>{profit.sale.trader?t('卖给商人 ','Trader '):t('跳蚤出售 ','Flea ')}{rub(profit.sale.unit*r.output[1])}</span>
   <span data-sign={Math.sign(profit.batch)}>{t('单次利润 ','Profit / craft ')}{rub(profit.batch)}</span>
  </div>:<p className="hoCost">{t('价格或成本信息不足，暂不估算利润。','Not enough price or cost data to estimate profit.')}</p>}
 </div>
}

function Stations({p,plan}:{p:Props;plan:Plan}){
 const {t,lang,data,station,jump,checked,check}=p
 const {stations,materials}=plan
 const current=stations.find(s=>s.id===station)
 const complete=stations.filter(s=>s.level===s.max)
 const [show,expand]=useState(()=>complete.some(s=>s.id===station))
 const [query,search]=useState('')
 const term=normalize(query)
 const list=useRef<HTMLDivElement>(null)
 const name=(id:string)=>data.stations[id].names[lang]
 const ready=t('本级材料已齐，请核对其他升级条件','Materials ready. Check other requirements.')
 const matches=(s:Upgrade)=>!term||normalize(data.stations[s.id].names.join(' ')).includes(term)||s.rows.some(r=>terms(p.byId.get(r[3])!).includes(term))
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
 const counts=[...materials].sort((a,b)=>Number(!!b[1].fir)-Number(!!a[1].fir)||b[1].stations.length-a[1].stations.length||b[1].count-a[1].count)
 return <div className="hoStations">
  <aside>
   <SearchField value={query} onChange={search} placeholder={t('搜索设施或升级材料','Search stations or materials')}/>
   <Button className="hoSummary" variant="ghost" aria-pressed={!current} onClick={()=>jump('')}><ShoppingBasket/>{title} ({materials.size})</Button>
   <div className="hoStationList" ref={list}>
    {stations.filter(s=>s.level<s.max&&matches(s)).map(row)}
    {!term&&!!complete.length&&<Button className="hoMore" variant="ghost" aria-expanded={show} onClick={()=>expand(!show)}>{t('已满级','Max level')} ({complete.length})<ChevronDown/></Button>}
    {(show||term)&&complete.filter(matches).map(row)}
    {term&&!stations.some(matches)&&<p className="hoEmpty">{t('未找到设施','No matching stations')}</p>}
   </div>
  </aside>
  <section className="hoShopping" key={station}>
   <h2>{current?name(current.id):title}
    {current&&<b>Lv.{current.level}{current.level<current.max?' → Lv.'+(current.level+1):''}</b>}
   </h2>
   {current?<>{current.level===current.max?<p>{t('已满级','Max level')}</p>:<>
    <p>{current.missing?t('勾选已备齐的材料，自动从待筹汇总中扣除。本次使用期间有效。','Check materials you have for this upgrade to remove them from this session’s list.'):ready}</p>
    <div className="hoNeeds">{current.rows.map(([key,,,id,count,fir])=>
     <Material key={key} p={p} id={id} count={count} fir={fir?count:0}>
      <Checkbox label={t('已备齐 ','Have enough ')+p.byId.get(id)!.name[lang]} checked={checked.has(key)} onChange={on=>{
       const keys=new Set(checked)
       if(on)keys.add(key);else keys.delete(key)
       check(keys)
      }}/>
     </Material>)}</div>
   </>}</>:<>
    <p>{materials.size?t('按各设施的下一等级合并。点击物品查看来源，点击地图图标查看点位。','Combined for each station’s next upgrade. Select an item for sources or the map icon for locations.'):t('当前没有待筹材料','No outstanding materials')}
     {!!materials.size&&<span className="hoFir"><FirBadge/>{t('需在战局中找到','Found in raid required')}</span>}
    </p>
    <div className="hoNeeds">{counts.map(([id,n])=><Material key={id} p={p} id={id} count={n.count} fir={n.fir}
     extra={<small title={n.stations.map(name).join(', ')}>{n.stations.length>1?t(n.stations.length+' 处设施',n.stations.length+' stations'):name(n.stations[0])}</small>}/>)}</div>
   </>}
  </section>
 </div>
}
