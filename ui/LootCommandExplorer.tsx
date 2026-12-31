import {Dialog} from '@base-ui/react/dialog'
import {FirBadge} from './FirBadge'
import {layerActive,useLayer} from './components/ui/layers'
import {Checkbox} from './components/ui/checkbox'
import {SearchField} from './components/ui/search-field'
import {Button} from './components/ui/button'
import {Select} from './components/ui/select'
import {useVirtualizer} from '@tanstack/react-virtual'
import {useEffect,useLayoutEffect,useMemo,useRef,useState,type ReactNode,type RefObject} from 'react'
import {ChevronRight,MapPin,X} from 'lucide-react'
import {useLocale} from './Language'
import {uiText} from './i18n'
import {LootArt} from './LootCard'
import {useMarket} from './use-market'
import {normalize,terms,perSlot,reference,compareValues,type Catalog,type Entry,type Balance} from './item-index'
import {browseLabels} from './loot-taxonomy'
import {locations,lootRank,matchesDemand,canSelectResults,toggleResults} from './loot-index'
import './loot-command.css'

type Props={data:Catalog;map:string;names:Record<string,string>;totals:Map<string,Balance>;required:ReadonlyMap<string,boolean>;spots:ReturnType<typeof locations>} & (
 {mode:'map-modal';pins:string[];apply:(ids:string[])=>void;close:()=>void}|
 {mode:'items-tab';selected:string;externalSelection:boolean;select:(id:string)=>void;showMap:(key:string,id:string)=>void;hidden:boolean
  renderRow?:(row:{item:Entry;local:boolean;loose:number;containers:number})=>ReactNode})
const height=46
export function LootCommandExplorer(p:Props){
 const input=useRef<HTMLInputElement>(null),popup=useRef<HTMLDivElement>(null)
 const en=useLocale()==='en'
 useLayer(p.mode==='map-modal',()=>{if(p.mode==='map-modal')p.close()})
 // Mount the virtualizer with its scroll element, after the portal is ready.
 const body=<Explorer {...p} input={input} popup={popup}/>
 if(p.mode==='items-tab')return body
 return <Dialog.Root open onOpenChange={(open,{event})=>{
  if(open||event instanceof KeyboardEvent&&(event.isComposing||event.keyCode===229))return
  p.close()
 }}>
  <Dialog.Portal>
   <Dialog.Backdrop className="nlBackdrop lootBackdrop"/>
   <Dialog.Popup className="nlDialog lootDialog" ref={popup} initialFocus={input} finalFocus
    aria-label={en?'Search loot':'搜索物资'}>
    {body}
   </Dialog.Popup>
  </Dialog.Portal>
 </Dialog.Root>
}

function Explorer(p:Props&{input:RefObject<HTMLInputElement|null>;popup:RefObject<HTMLDivElement|null>}){
 const {input,popup}=p
 const {data,spots,totals,required,names}=p,modal=p.mode==='map-modal',en=useLocale()==='en',lang=en?1:0
 const [q,query]=useState(''),[filter,setFilter]=useState(''),[map,setMap]=useState(p.map),[local,restrict]=useState(modal)
 const [group,category]=useState(''),[sub,child]=useState(''),[expanded,expand]=useState('Barter items'),[sort,order]=useState('rank')
 const [edited,edit]=useState(false)
 const [draft,pick]=useState(modal?p.pins:[]),[cursor,focus]=useState(0)
 const box=useRef<HTMLDivElement>(null)
 const hidden=!modal&&p.hidden
 const valueSort=sort==='price'||sort==='slot'
 const {prices}=useMarket(data.game,!hidden&&modal&&valueSort)
 useEffect(()=>{if(!modal)setMap(p.map)},[p.map])
 useEffect(()=>{
  if(hidden||modal)return
  function key(e:KeyboardEvent){
   if(!e.isComposing&&e.key==='/'&&!layerActive(e)&&!(e.target as HTMLElement)?.closest('input,textarea,[role=combobox],[role=listbox],[contenteditable]')){
    e.preventDefault();input.current?.focus();input.current?.select()
   }
  }
  window.addEventListener('keydown',key)
  return ()=>window.removeEventListener('keydown',key)
 },[hidden,modal])
 const lookup=useMemo(()=>new Map(data.items.map(i=>[i.id,i])),[data])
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
   if(local&&!source||!matchesDemand(filter,required.has(i.id),b))continue
   total++
   const g=i.group[1],s=i.category[1]
   let root=tree.get(g)
   if(!root){root={title:i.group[lang],n:0,children:new Map()};tree.set(g,root)}
   root.n++
   const leaf=root.children.get(s)??{title:i.category[lang],n:0}
   leaf.n++;root.children.set(s,leaf)
   if(group&&(group!==g||sub&&sub!==s))continue
   const score=sort==='price'?reference(prices,i.id)??-1:sort==='slot'?perSlot(prices,i)??-1:sort==='name'?0:sort==='need'?b?.total??0:
    lootRank(modal,source,modal?required.has(i.id):!!required.get(i.id),!!b?.needed,!!spots[i.id]?.length)
   rows.push({i,n:source?.[1]??0,m:source?.[2]??0,score})
  }
  rows.sort((a,b)=>(valueSort?compareValues(prices,a.i.id,b.i.id,a.score,b.score):b.score-a.score)
   ||rank.get(a.i.name[lang])!-rank.get(b.i.name[lang])!)
  return {rows,total,tree:[...tree].sort((a,b)=>compare(a[1].title,b[1].title))}
 },[q,index,compare,rank,lang,local,map,filter,sort,group,sub,totals,spots,required,modal,valueSort,prices])
 const virtual=useVirtualizer({count:rows.length,getScrollElement:()=>box.current,estimateSize:()=>height,overscan:5,enabled:!hidden})
 const visible=virtual.getVirtualItems()
 const selected=modal?'':p.selected
 const externalSelection=!modal&&p.externalSelection
 useLayoutEffect(()=>{
  if(hidden)return
  const idx=rows.findIndex(r=>r.i.id===selected)
  const i=Math.max(0,idx)
  if(idx<0&&!modal&&!externalSelection&&selected!==(rows[0]?.i.id??''))p.select(rows[0]?.i.id??'')
  focus(i)
  const el=box.current!
  if(!i||i*height<el.scrollTop||(i+1)*height>el.scrollTop+el.clientHeight)el.scrollTop=Math.max(0,(i-2)*height)
 },[rows,hidden,selected,externalSelection])
 const selectedIds=useMemo(()=>new Set(draft),[draft])
 const batch=modal&&canSelectResults(rows.length,filter)?rows.map(r=>r.i.id):[]
 const allSelected=batch.every(id=>selectedIds.has(id))
 function toggleMany(ids:string[]){edit(true);pick(last=>toggleResults(last,ids))}
 function toggle(id:string){toggleMany([id])}
 function choose(id:string){if(!modal)p.select(id);else if(edited)toggle(id);else p.apply([id])}
 function resetTree(){category('');child('')}
 return <div className="lootExplorer" data-mode={p.mode} onKeyDown={e=>{
  if((e.target as HTMLElement).closest('[role=listbox],[role=combobox],button,[role=checkbox],input[type=checkbox]')||e.nativeEvent.isComposing||e.keyCode===229)return
  const row=rows[cursor]
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){
   e.preventDefault()
   const i=Math.max(0,Math.min(rows.length-1,cursor+(e.key==='ArrowDown'?1:-1)))
   focus(i)
   if(rows.length)virtual.scrollToIndex(i,{align:'auto'})
  }else if(row&&e.key==='Enter'){e.preventDefault();choose(row.i.id)}
  else if(row&&modal&&e.key===' '&&(!q||rows.length===1||e.ctrlKey||document.activeElement!==input.current||e.currentTarget.dataset.moved==='1')){
   e.preventDefault();toggle(row.i.id)
  }
  if(e.key.startsWith('Arrow'))e.currentTarget.dataset.moved='1'
  else if(e.key!==' ')delete e.currentTarget.dataset.moved
 }}>
  <div className="cmdHead">
   <SearchField className="cmdSearch" ref={input} id={modal?'loot-search':'items-search'} value={q} onChange={value=>{query(value);resetTree()}} placeholder={en?'Search name, short name or category':'搜索名称、简称或分类'}>
    {modal&&<Button variant="ghost" className="cmdEscape" aria-label={en?'Close':'关闭'} onClick={p.close}><kbd>Esc</kbd></Button>}
   </SearchField>
   <div className="cmdQuick">
    {['','need','tasks','home'].map((f,i)=><Button variant="ghost" key={f} data-filter={f} id={!modal&&f==='need'?'global-needs':undefined} aria-pressed={filter===f} onClick={()=>{setFilter(filter===f?'':f);resetTree()}}>
     {(en?['All','Needed','Tasks','Hideout']:['全部','全部缺口','任务需要','藏身处待筹'])[i]}</Button>)}
    {modal?<span className="cmdScope"><Button variant="ghost" aria-pressed={local} data-filter="local" onClick={()=>{restrict(!local);resetTree()}}>{en?'This map':'仅本图产出'}</Button></span>:<Select className="cmdScopeSelect" label={en?'Map':'地图'} value={local?map:''}
     onChange={v=>{setMap(v||p.map);restrict(!!v);resetTree()}}
     options={[{value:'',label:en?'All maps':'全部地图'},...Object.entries(names).map(([value,v])=>({value,label:uiText(v)}))]}/>}
    <Select align="end" className={modal?'cmdScopeSelect':undefined} container={modal?popup:undefined} label={en?'Sort':'排序'} value={sort} onChange={order}
     options={['rank','name','need','price','slot'].map((value,i)=>({value,label:(en?['Relevance','Name','Most needed','Price','Per slot']:['推荐排序','名称','缺口优先','参考价','单格价'])[i]}))}/>
   </div>
  </div>
  <div className="cmdSplit">
   <div className="cmdTree scroll"><Button variant="ghost" aria-pressed={!group} onClick={()=>{resetTree();expand('')}}>{en?'All items':'全部物品'}<small>{total}</small></Button>
    {tree.map(([g,r])=><div key={g}><Button variant="ghost" aria-expanded={r.children.size>1?expanded===g:undefined} aria-pressed={group===g&&!sub} onClick={()=>{category(g);child('');expand(expanded===g?'':g)}}>{r.children.size>1&&<ChevronRight size={13}/>}<span title={r.title}>{r.title}</span><small>{r.n}</small></Button>
     {r.children.size>1&&expanded===g&&[...r.children].map(([s,v])=><Button variant="ghost" className="cmdSub" key={s} aria-pressed={group===g&&sub===s} onClick={()=>{category(g);child(s)}}><span title={v.title}>{v.title}</span><small>{v.n}</small></Button>)}
    </div>)}
   </div>
   <div className="cmdList scroll" tabIndex={0} ref={box}>
    {!rows.length&&<p>{en?'No matching items':'没有符合条件的物品'}</p>}
    <div style={{height:virtual.getTotalSize(),paddingTop:visible[0]?.start??0}}>
     {visible.map(({index:j})=>{
      const {i,n,m}=rows[j]
      const b=totals.get(i.id),best=spots[i.id]?.find(r=>r[0]===map)??spots[i.id]?.[0]
      return <div className="cmdRow" key={i.id} data-focus={cursor===j} data-selected={modal?undefined:selected===i.id}>
       {modal&&<Checkbox label={i.name[lang]} checked={selectedIds.has(i.id)} onChange={()=>{toggle(i.id);focus(j);input.current?.focus()}}/>}
       {!modal&&p.renderRow?p.renderRow({item:i,local,loose:n,containers:m}):
       <Button variant="ghost" data-item={i.id} title={i.name[lang]} onClick={()=>choose(i.id)} aria-pressed={modal?selectedIds.has(i.id):selected===i.id}>
        <LootArt item={i}/><span title={i.name[lang]}>{i.name[lang]}<small>{i.category[lang]}</small></span>
        {required.get(i.id)&&<FirBadge container={modal?popup:undefined}/>}
        {!!b?.needed&&<em title={en?'Hideout':'藏身处待筹'}>⌂{(modal||local)&&' '+b.needed}</em>}
        {modal||local?<>{!!n&&<small className="cmdGold">{en?'Loose':'散落'} {n}</small>}{!!m&&<small className="cmdBlue">{en?'Possible containers':'候选容器'} {m}</small>}</>:<small>{!!b?.total&&(en?'Need ':'缺 ')+b.total+' / '}{spots[i.id]?.length??0} {en?'maps':'图'}</small>}
       </Button>}
       {!modal&&best&&<Button variant="ghost" className="cmdMap" title={uiText(names[best[0]])} onClick={()=>p.showMap(best[0],i.id)}><MapPin size={13}/>{uiText('地图查看')}</Button>}
      </div>
     })}
    </div>
   </div>
  </div>
  {modal&&<div className="cmdFoot">
   {!!batch.length&&<Button variant="ghost" className="cmdBatch" onClick={()=>toggleMany(batch)}>
    {allSelected?(en?'Deselect all':'取消全选'):(en?'Select all':'全选结果')+' ('+batch.length+')'}
   </Button>}
   {!draft.length&&!edited?<span className="cmdHint">{en?'Click to filter　 Space to select multiple　 ↑↓ Navigate':'点击直接筛选　 空格或勾选多选　 ↑↓ 切换'}</span>:<><div>{draft.map(id=><Button variant="secondary" key={id} aria-label={(en?'Remove ':'移除 ')+lookup.get(id)?.name[lang]} onClick={()=>toggle(id)}><span>{lookup.get(id)?.name[lang]}</span><X size={13}/></Button>)}</div>
   <Button variant="ghost" onClick={()=>{edit(true);pick([])}}>{en?'Clear':'清空'}</Button><Button variant="primary" className="cmdApply" onClick={()=>p.apply(draft)}>{en?'Apply '+draft.length:'应用 '+draft.length+' 项'}</Button></>}
  </div>}
 </div>
}
