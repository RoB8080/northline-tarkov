import {createContext} from 'react'
import {Wrench} from 'lucide-react'
import {Art} from './ItemArt'
import {ItemHoverTrigger,type ItemContext} from './ItemHoverCard'
import {locale} from './i18n'
import type {Entry} from './item-index'
import './item-slot.css'

export const ItemIndex=createContext<ReadonlyMap<string,Entry>>(new Map())

type Props=ItemContext&{
 variant?:'inline'|'output'|'ingredient';output?:boolean;item?:Entry;id:string;name:string;count?:number
 tool?:boolean;functional?:boolean;detail?:boolean;showCount?:boolean;onClick:()=>void
}
export function ItemSlot({variant='inline',output=variant==='output',id,item,name,count=1,tool,functional,material,kind='regular',inMapPickup,location,detail,showCount,sources,onClick}:Props){
 const inline=variant==='inline'
 const en=locale()==='en'
 const badge=kind==='quest'&&detail?(en?'Task item':'任务栏'):''
 const pickup=inMapPickup?(en?'Found on map':'本图获取'):''
 const label=name+' ×'+count+(tool?(locale()==='en'?' Tool kept':' 工具不消耗'):'')
 const source=detail?'':sources&&sources.length>1?sources[0].name+(locale()==='en'?' + '+(sources.length-1)+' more':' 等 '+sources.length+' 项'):sources?.[0]?.name
 const icon=<Art key={id} item={item??{id}}/>
 return <ItemHoverTrigger {...{material,id,count,output,tool,functional,name,sources,kind,inMapPickup,location}}>
  <button type="button" className={inline?'itemSlot inlineSlot':'itemSlot craftSlot'} data-tool={!!tool} data-output={output} data-kind={kind} aria-label={[label,badge,pickup,source].filter(Boolean).join(' / ')} onClick={onClick}>
   {inline?<>{icon}<span>{name}{badge&&<span className="questTag">{badge}</span>}
    {pickup&&<span className="pickupTag">{pickup}</span>}
    {source&&<small>{source}</small>}</span>
    {showCount&&<b aria-hidden="true">×{count}</b>}
   </>:<>
    <span className="craftIcon">{icon}</span>
    <span className="craftQty" aria-hidden="true" data-single={!tool&&count===1}>{tool?<Wrench/>:'×'+Math.round(count).toLocaleString('en-US')}</span>
   </>}
  </button>
 </ItemHoverTrigger>
}
