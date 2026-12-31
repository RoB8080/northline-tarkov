import {createContext} from 'react'
import {Wrench} from 'lucide-react'
import {Art} from './ItemArt'
import {ItemHoverTrigger,type ItemSource} from './ItemHoverCard'
import {locale} from './i18n'
import type {Entry} from './item-index'
import './item-slot.css'

export const ItemIndex=createContext<ReadonlyMap<string,Entry>>(new Map())

type Props={
 variant?:'inline'|'output'|'ingredient';item?:Entry;id:string;name:string;count?:number
 tool?:boolean;functional?:boolean;sources?:ItemSource[];onClick:()=>void
}
export function ItemSlot({variant='inline',id,item,name,count=1,tool,functional,sources,onClick}:Props){
 const output=variant==='output',inline=variant==='inline'
 const label=name+' ×'+count+(tool?(locale()==='en'?' Tool kept':' 工具不消耗'):'')
 const source=sources&&sources.length>1?sources[0].name+(locale()==='en'?' + '+(sources.length-1)+' more':' 等 '+sources.length+' 项'):sources?.[0]?.name
 const icon=<Art key={id} item={item??{id}}/>
 return <ItemHoverTrigger {...{id,count,output,tool,functional,name,sources}}>
  <button type="button" className={inline?'itemSlot inlineSlot':'itemSlot craftSlot'} data-tool={!!tool} data-output={output} aria-label={source?label+' / '+source:label} onClick={onClick}>
   {inline?<>{icon}<span>{name}{source&&<small>{source}</small>}</span></>:<>
    <span className="craftIcon">{icon}</span>
    <span className="craftQty" aria-hidden="true" data-single={!tool&&count===1}>{tool?<Wrench/>:'×'+Math.round(count).toLocaleString('en-US')}</span>
   </>}
  </button>
 </ItemHoverTrigger>
}
