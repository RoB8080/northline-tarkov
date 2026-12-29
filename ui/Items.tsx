import {LegendIcon} from './LegendIcon'
import {useEffect,useLayoutEffect,useMemo,useRef,useState,type ReactNode} from 'react'
import {Flame,Power,Fan,ShieldCheck,ShowerHead,Droplets,HeartPulse,Armchair,Radio,BookOpen,Lightbulb,Trophy,Wind,Sun,Beer,Bitcoin,TreePine,Dumbbell,BrickWall,Shirt,CircleDot} from 'lucide-react'
import {ArrowUpRight,ArrowRight,Box,Boxes,Check,ChevronRight,ClipboardList,Coins,Component,Crosshair,FileText,KeyRound,Layers3,MapPinned,Minus,Plus,Package,PackageOpen,Pill,RotateCcw,Search,ShoppingBasket,Utensils,Wrench,X} from 'lucide-react'
import {useLocale} from './Language'
import {uiText} from './i18n'
import type {Log,Status,Task} from './types'
import {modeName,type Game} from './profile'
import {locations} from './loot-index'
import {balance,compactCost,materialFit,itemSubtitle,materialLabel,listSlice,normalize,perSlot,photo,reference,shopping,terms,type Balance,type Catalog,type Demand,type Entry} from './item-index'
import './items.css'

type Props={home:boolean;tab:(home:boolean)=>void;levels:Record<string,number>;save:(apply:(levels:Record<string,number>)=>Record<string,number>)=>void;game:Game;hidden:boolean;data:Catalog;tasks:Task[];log:Log;get:(id:string)=>Status;names:Record<string,string>;showTask:(id:string)=>void;showMap:(map:string,item:string,door?:boolean)=>void}
type Tr=(zh:string,en:string)=>string
const num=(n:number)=>n.toLocaleString('en-US')
const cash=(n?:number|null)=>n!=null&&n>0?'₽ '+num(n):'—'
const stationIcons:Record<string,typeof Layers3>={
 stash:Boxes,heating:Flame,generator:Power,vents:Fan,security:ShieldCheck,lavatory:ShowerHead,
 'water-collector':Droplets,medstation:HeartPulse,'nutrition-unit':Utensils,'rest-space':Armchair,workbench:Wrench,
 'intelligence-center':Radio,'shooting-range':Crosshair,library:BookOpen,'scav-case':PackageOpen,illumination:Lightbulb,
 'hall-of-fame':Trophy,'air-filtering-unit':Wind,'solar-power':Sun,'booze-generator':Beer,'bitcoin-farm':Bitcoin,
 'christmas-tree':TreePine,gym:Dumbbell,'defective-wall':BrickWall,'weapon-rack':Crosshair,'gear-rack':Shirt,'cultist-circle':CircleDot
}
const clean={need:false,fir:false,spots:false}
function Art({item}:{item:Entry}){
 const [missing,fail]=useState(false)
 const kind=item.category[1]+' '+item.group[1]
 const Icon=/medic|pill|injector|trauma/i.test(kind)?Pill:/key/i.test(kind)?KeyRound:/ammo|weapon|magazine/i.test(kind)?Crosshair:/electronic|energy/i.test(kind)?Component:/food|drink/i.test(kind)?Utensils:/tool|material/i.test(kind)?Wrench:/cash|money|valuable/i.test(kind)?Coins:/documents|notes/i.test(kind)?FileText:Box
 return <span className="itemArt" aria-hidden="true"><Icon/>{!missing&&<img alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" src={photo(item)} onError={()=>fail(true)} onLoad={e=>e.currentTarget.classList.add('loaded')}/>}</span>
}
type Material={item:Entry;count:number;fir:boolean}
function Materials({rows,name,lang,inspect}:{rows:Material[];name:string;lang:0|1;inspect:(id:string)=>void}){
 const box=useRef<HTMLDivElement>(null),dialog=useRef<HTMLDialogElement>(null)
 const [fit,setFit]=useState(rows.length)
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
    onClick={()=>dialog.current?.showModal()}>+{extra}</button>
  </div>
  <dialog ref={dialog} className="materialSheet" aria-label={name}>
   <h2>{name}<button aria-label={en?'Close':'关闭'} onClick={()=>dialog.current?.close()}><X/></button></h2>
   <div className="materials">{rows.map((row,i)=>chip(row,i,true))}</div>
  </dialog>
 </>
}
function Chips({children}:{children:ReactNode}){return <div className="itemSegment">{children}</div>}
function useList(){
 const ref=useRef<HTMLDivElement>(null)
 const [size,resize]=useState(620),[offset,set]=useState(0)
 useEffect(()=>{
  const el=ref.current!
  const observe=new ResizeObserver(()=>{if(el.clientHeight)resize(el.clientHeight)})
  observe.observe(el)
  return ()=>observe.disconnect()
 },[])
 return {ref,size,offset,set}
}
function useSearch(hidden:boolean){
 const ref=useRef<HTMLInputElement>(null)
 useEffect(()=>{
  if(hidden)return
  const focus=(e:KeyboardEvent)=>{
   if(e.key!=='/'||e.ctrlKey||e.altKey||e.metaKey||(e.target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable]'))return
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
export function Items({data,game,home,tab,levels,save,hidden,tasks,log,get,names,showTask,showMap}:Props){
 const lang=useLocale()==='en'?1:0
 const t:Tr=(zh,en)=>lang?en:zh
 const [drawer,expand]=useState(false)
 const [reset,confirm]=useState(false)
 const [q,query]=useState(''),[sort,order]=useState('rank'),[cat,category]=useState(''),[flags,filter]=useState(clean)
 const [hq,search]=useState(''),[state,choose]=useState(0),[station,jump]=useState('')
 const index=useSearch(hidden||home),modules=useSearch(hidden||!home||reset)
 const modal=useRef<HTMLDialogElement>(null),detail=useRef<HTMLDivElement>(null)
 const list=useList()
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
 const groups=useMemo(()=>[...new Map(items.map(i=>[i.group[1],i.group])).values()].sort((a,b)=>a[lang].localeCompare(b[lang],lang?'en':'zh')),[items,lang])
 const available=useMemo(()=>new Set(tasks.map(i=>i.id)),[tasks])
 const status=tasks.map(i=>get(i.id)).join(',')
 const totals=useMemo(()=>balance(data,levels,get,log.objectives,available),[levels,data,status,log.objectives,available])
 const shoppingList=useMemo(()=>shopping(totals),[totals])
 const [id,select]=useState(()=>items.find(i=>spots[i.id]&&totals.get(i.id)?.homeFir&&totals.get(i.id)?.tasks.length)?.id??items[0].id)
 const results=useMemo(()=>{
  const key=normalize(q)
  const score=(i:Entry)=>{
   const b=totals.get(i.id)
   if(sort==='price')return reference(data,i.id)??-1
   if(sort==='slot')return perSlot(data,i)??-1
   if(sort==='need')return b?.total??0
   if(sort==='name')return 0
   return Number(!!spots[i.id])*8+Number(!!b?.fir)*4+Number(!!b?.needed)*2+Number(!!b?.tasks.length)
  }
  const matches=items.filter(i=>{
   const b=totals.get(i.id)
   return (!cat||i.group[1]===cat)&&(!key||termsById.get(i.id)!.includes(key))&&(!flags.need||!!b?.total)&&(!flags.spots||!!spots[i.id])&&
    (!flags.fir||!!b&&[...b.tasks,...b.home].some(d=>d.fir&&!d.done))
  })
  const collator=new Intl.Collator(lang?'en':'zh',{numeric:true})
  return matches.sort((a,b)=>score(b)-score(a)||collator.compare(a.name[lang],b.name[lang]))
 },[q,sort,cat,flags,items,totals,lang,termsById,spots,data])
 const current=results.find(i=>i.id===id)??results[0]
 const [start,end]=listSlice(list.offset,list.size,results.length)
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
 useEffect(()=>{if(list.ref.current)list.ref.current.scrollTop=0;list.set(0)},[q,sort,flags,cat])
 useEffect(()=>{if(detail.current)detail.current.scrollTop=0},[current?.id])
 useEffect(()=>{
  if(home&&station)document.getElementById('station-'+station)?.scrollIntoView({block:'center'})
 },[home,station])
 function inspect(item:string){
  tab(false);expand(false);query('');category('');filter(clean);select(item)
 }
 useEffect(()=>{
  if(hidden||home||!list.ref.current)return
  const i=results.findIndex(r=>r.id===current?.id)
  if(i<0)return
  const el=list.ref.current
  if(i*56<el.scrollTop||(i+1)*56>el.scrollTop+el.clientHeight)el.scrollTop=Math.max(0,(i-2)*56)
 },[home,hidden,id,results])
 function adjust(key:string){
  search('');choose(0);jump(key);tab(true)
 }
 return <main hidden={hidden} className="itemsPage">
  <div className="itemBar">
   {home?<strong>{t('藏身处进度','Hideout progress')}</strong>:
    <button className="itemTool" id="global-needs" aria-pressed={flags.need} onClick={()=>filter({...flags,need:!flags.need})}><ClipboardList/>{t('全局待筹（任务 + 藏身处）','All needs (tasks + hideout)')}</button>}
   <span className="itemMetric">{home?<>{t('已建','Built')} <b>{achieved}</b> / {maximum} {t('级','levels')}</>:<><b>{num(results.length)}</b> {t('件物品','items')}</>}</span>
   {home&&<><button className="itemTool" id="shopping" aria-expanded={drawer} onClick={()=>expand(!drawer)}><ShoppingBasket/>{t('待筹总清单','Shopping list')} <b>{shoppingList.length}</b></button>
    <button className="itemTool" id="reset-hideout" onClick={()=>confirm(true)}><RotateCcw/>{t('重置','Reset')}</button></>}
  </div>
  <div className="itemSplit" hidden={home}>
   <aside className="stock">
    <div className="indexFilters">
     {filterBox(index,q,query,t('搜索名称 / 简称 / 英文','Search name or short name'))}
     <div className="quickTags">{(['fir','spots'] as const).map((k,n)=><button key={k} data-filter={k} aria-pressed={flags[k]} onClick={()=>filter({...flags,[k]:!flags[k]})}>{[t('需 FIR','FIR only'),t('有点位','On map')][n]}</button>)}</div>
     <div className="stockSort"><select aria-label={t('分类','Category')} value={cat} onChange={e=>category(e.target.value)}><option value="">{t('全部分类','All categories')}</option>{groups.map(g=><option key={g[1]} value={g[1]}>{g[lang]}</option>)}</select>
      <select aria-label={t('排序','Sort')} value={sort} onChange={e=>order(e.target.value)}>
       {['rank','name','need','price','slot'].map((s,i)=><option key={s} value={s}>{[t('推荐排序','Recommended'),t('名称','Name'),t('缺口优先','Most needed'),t('参考价','Reference price'),t('单格价','Per slot')][i]}</option>)}</select></div>
    </div>
    <div className="stockList" ref={list.ref} onScroll={e=>list.set(Math.floor(e.currentTarget.scrollTop/56)*56)}>
     <div style={{height:results.length*56,paddingTop:start*56}}>
      {results.slice(start,end).map(i=>{
       const b=totals.get(i.id)
       return <button key={i.id} data-item={i.id} aria-pressed={current?.id===i.id} onClick={()=>select(i.id)}>
        <Art item={i}/><span title={i.name[lang]}><strong>{i.name[lang]}</strong><small>{i.category[lang]}</small></span>
        <span className="stockPrice" title={data.prices[i.id]?.[0]!=null?t('跳蚤均价','Flea average'):t('商人最高收购','Best trader offer')}>{!!b?.total&&<small>{t('缺 ','Need ')}{num(b.total)} {!!b.fir&&<em>FIR</em>}</small>}{cash(reference(data,i.id))}</span>
       </button>
      })}
     </div>
    </div>
   </aside>
   <div className="itemScroll" ref={detail}>{current?<Decision {...{data,spots,item:current,b:totals.get(current.id),lang,t,showTask,showMap,names,adjust}}/>:<div className="itemEmpty"><PackageOpen/>{t('没有符合条件的物品','No matches')}</div>}</div>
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
    <div>{shoppingList.map(([key,b])=>{
     const i=byId.get(key)!
     const best=spots[key]?.[0]
     return <div key={key} className="buyRow"><button title={i.name[lang]} onClick={()=>inspect(key)}><Art item={i}/><span>{i.name[lang]}</span>{!!b.homeFir&&<em>FIR {num(b.homeFir)}</em>}<b>×{num(b.needed)}</b><ChevronRight/></button>
     {best&&<button className="buyMap" title={uiText(names[best[0]])+' / '+t('散落','Loose')+' '+best[1]+' / '+t('容器','Containers')+' '+best[2]} aria-label={t('前往地图','Show on map')} onClick={()=>showMap(best[0],key)}><MapPinned/></button>}</div>
    })}{!shoppingList.length&&<p>{t('已全部建成','All built')}</p>}</div>
   </aside>
  </div>}
  <dialog className="resetStation" ref={modal} onCancel={()=>confirm(false)} onClose={()=>confirm(false)}>
   <h2>{t('重置藏身处等级？','Reset hideout levels?')}</h2><p>{modeName(game,!!lang)} / {t('全部模块将回到 0 级，任务进度保留。','All stations return to level 0. Task progress is kept.')}</p>
   <button onClick={()=>modal.current?.close()}>{t('取消','Cancel')}</button><button onClick={()=>{save(()=>({}));modal.current?.close()}}>{t('确认重置','Reset levels')}</button>
  </dialog>
 </main>
}

type Details=Pick<Props,'data'|'names'|'showTask'|'showMap'>&{spots:ReturnType<typeof locations>;item:Entry;b?:Balance;lang:0|1;t:Tr;adjust:(key:string)=>void}
function Decision({data,spots,item:i,b,lang,t,showTask,showMap,names,adjust}:Details){
 const sources=spots[i.id]??[]
 const doors=new Map<string,number>()
 for(const [map] of data.doors?.[i.id]??[])doors.set(map,(doors.get(map)??0)+1)
 const mapName=(map:string)=>map==='factory'?t('工厂 / 日','Factory / Day'):map==='night-factory'?t('工厂 / 夜','Factory / Night'):uiText(names[map])
 const [avg,sell]=data.prices[i.id]??[]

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
 return <div className="decision" key={i.id}>
  <article className="summaryCard">
   <div className="briefItem"><Art item={i}/>
    <div><h1>{i.name[lang]}</h1>{subtitle&&<p>{subtitle}</p>}<div className="itemMeta">{i.category[lang]}<span>{i.w} × {i.h}</span><span>{t('单格','Per slot')} {cash(perSlot(data,i))}</span></div></div>
    <div className={'keepMark'+(need?' needed':'')}><Package/>{need?t('需留 '+num(need)+' 个','Keep '+num(need)):satisfied?t('进度已满','Complete'):t('可出售','Can sell')}{!!b?.fir&&<em>FIR {num(b.fir)}</em>}</div>
   </div>
   <div className="market"><Coins/>{t('跳蚤均价','Flea average')} <small>24H</small><b>{cash(avg)}</b><span/>{t('商人最高收购','Best trader offer')}<b>{cash(sell)}</b></div>
  </article>
  <article>
   <h2><ClipboardList/>{t('留存与缺口','Requirements')}<small>{t('按进度计算，未扣库存','Progress only, before inventory')}</small></h2>
   <div className="uses">
    <div><h4>{t('任务需求','Tasks')}<small>{b?.tasks.length??0}</small></h4>{b?.tasks.length?b.tasks.map(row):<p>{t('无任务需求','No task requirements')}</p>}</div>
    <div><h4>{t('藏身处需求','Hideout')}<small>{b?.home.length??0}</small><button onClick={()=>adjust(b?.home[0]?.owner??'')}>{t('去调整','Adjust')}<ArrowUpRight/></button></h4>
     {b?.home.length?b.home.map(row):<p>{t('无建造需求','No build requirements')}</p>}
    </div>
   </div>
   {!!b?.possible&&<footer>{t('多选任务可用任一候选交付，未计入必留数量。','Alternative items share one target and are excluded from the keep total.')}</footer>}
  </article>
  <article>
   {doors.size>0&&<>
    <h2><LegendIcon name="lock"/>{t('可开启的锁门','Doors unlocked')}</h2>
    <div className="sourceGrid doorSources">{[...doors].map(([map,n])=><button key={map} data-door-map={map} onClick={()=>showMap(map,i.id,true)}>
     <span>{mapName(map)}</span><b>×{n}</b><small>{t('定位 3D','3D map')}<ArrowUpRight/></small>
    </button>)}</div>
   </>}
   <h2><MapPinned/>{t('物资点位','Loot locations')}<small>{sources.length} {t('张地图','maps')} / {num(sources.reduce((s,r)=>s+r[1]+r[2],0))} {t('处候选','candidate locations')}</small></h2>
   {sources.length?<div className="sourceGrid">{sources.map(([map,n,c])=><button key={map} data-item-map={map} onClick={()=>showMap(map,i.id)}>
    <span>{mapName(map)}</span><b className="sourceCounts" title={t('散落 / 容器','Loose / Containers')}>{n} <em>/ {c}</em></b><small><ArrowUpRight/></small></button>)}</div>:<p className="noSpots">{t('暂无已知点位','No known locations')}</p>}
   <footer><PackageOpen/>{t('散落 / 容器　容器参考：EFT Wiki','Loose / Containers　Container ref: EFT Wiki')}</footer>
  </article>
 </div>
}
