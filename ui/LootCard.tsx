import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {Box,CheckCircle2,X} from 'lucide-react'
import {photo,type Entry} from './item-index'
import {contents,tables} from './loot-index'
import {groups,type Cluster} from './loot'
import {LegendIcon} from './LegendIcon'
import {uiText} from './i18n'
import './loot-card.css'

export function LootArt({item}:{item?:Entry}){
 return <i className="lootArt"><Box size={14}/>{item&&<img loading="lazy" referrerPolicy="no-referrer" alt="" src={photo(item)} onLoad={e=>e.currentTarget.classList.add('loaded')} onError={e=>e.currentTarget.classList.remove('loaded')}/>}</i>
}
export type LootSelection={group:Cluster;x:number;y:number;tag?:string;locked:boolean}
export function LootCard({selection,entries,notes,en,close}:{selection:LootSelection;entries:Map<string,Entry>;notes:Map<string,string[]>;en:boolean;close:()=>void}){
 const {group:g,x,y,tag}=selection
 const card=useRef<HTMLDivElement>(null)
 const loose=g.group==='loose',first=g.points[0]
 const [scroll,setScroll]=useState(0)
 const {rows,missing}=useMemo(()=>{
  const ids=new Map<string,string>(),pinned=new Set<string>(),types=new Set<string>()
  let missing=false
  for(const p of g.points){
   for(const i of p.pinned)pinned.add(i.itemId)
   if(loose)for(const i of p.items)ids.set(i.itemId,i.name)
   else if(!p.templateId||!tables[p.templateId])missing=true
   else if(!types.has(p.templateId)){
    types.add(p.templateId)
    for(const id of contents(p.templateId))if(entries.has(id))ids.set(id,id)
   }
  }
  const rows=Array.from(ids,([id,name])=>({id,name:entries.get(id)?.name[en?1:0]??name,match:pinned.has(id),tasks:notes.get(id)}))
  rows.sort((a,b)=>Number(b.match)-Number(a.match)||Number(!!b.tasks)-Number(!!a.tasks))
  return {rows,missing}
 },[g,entries,notes,en,loose])
 useLayoutEffect(()=>{
  const el=card.current!,parent=el.parentElement!
  const left=parent.querySelector('#task-panel')?.getBoundingClientRect().right??0
  const right=parent.querySelector('#filter-panel,.qa-box')?.getBoundingClientRect().left??parent.clientWidth
  const w=el.offsetWidth
  el.style.left=Math.max(left+8,Math.min(right-w-8,x+w+22<right?x+14:x-w-14))+'px'
  el.style.top=Math.max(8,Math.min(parent.clientHeight-el.offsetHeight-8,y-30))+'px'
 },[x,y,rows])
 useEffect(()=>{
  const esc=(e:KeyboardEvent)=>{if(e.key==='Escape')close()}
  const outside=(e:PointerEvent)=>{if(!card.current?.contains(e.target as Node))close()}
  window.addEventListener('pointerdown',outside,true);window.addEventListener('keydown',esc)
  return ()=>{window.removeEventListener('pointerdown',outside,true);window.removeEventListener('keydown',esc)}
 },[close])
 const start=Math.max(0,Math.floor(scroll/34)-2)
 const title=g.points.length===1?first.name:uiText(groups[g.group])
 return <div className="lootCard" ref={card} data-kind={loose?'loose':'container'} role="dialog" aria-label={title} onPointerLeave={()=>{if(!selection.locked)close()}}>
  <div className="lootHead"><LegendIcon name={g.group}/><strong>{title}{g.count>1?' ×'+g.count:''}</strong>{tag&&<small>{tag}</small>}<button onClick={close} aria-label={en?'Close':'关闭'}><X size={15}/></button></div>
  <small>{en?rows.length+' items':'共 '+rows.length+' 项'}{missing&&(en?' / Missing table':' / 缺少掉落表')}</small>
  <div className="lootRows scroll" onScroll={e=>setScroll(e.currentTarget.scrollTop)}>
   <div style={{height:rows.length*34,paddingTop:start*34}}>
    {rows.slice(start,start+15).map(r=><div className="lootRow" key={r.id} data-match={r.match}>
     <LootArt item={entries.get(r.id)}/><span title={r.name}>{r.name}</span>
     {r.tasks&&<b title={[en?'Tasks':'任务需要',...r.tasks].join('\n')}><CheckCircle2 size={16}/></b>}
    </div>)}
   </div>
  </div>
  {!loose&&rows.length>0&&<footer>{en?'Container ref: EFT Wiki':'容器参考：EFT Wiki'}</footer>}
 </div>
}