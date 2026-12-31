import {usePopup} from './layers'
import type {RefObject} from 'react'
import {Select as Base} from '@base-ui/react/select'
import {Check,ChevronDown} from 'lucide-react'
import {cn} from '../../lib/utils'
import './controls.css'

export type SelectOption<T extends string>={value:T;label:string;detail?:string;disabled?:boolean}
type Props<T extends string>={
 id?:string;label:string;value:T;options:readonly SelectOption<T>[]
 onChange:(value:T)=>void
 className?:string;align?:'start'|'end';container?:RefObject<HTMLElement|null>
}

export function Select<T extends string>({id,label,value,options,onChange,className,align='start',container}:Props<T>){
 const current=options.find(o=>o.value===value)
 const details=options.some(o=>o.detail)
 return <Base.Root<T> {...usePopup()} value={value} items={options} modal={false}
  onValueChange={next=>{if(next!==null)onChange(next)}}>
  <Base.Trigger id={id} data-slot="select-trigger" className={cn('nlSelect',className)} aria-label={label} title={current?.label||label}>
   <Base.Value className="nlValue">{current?.label??label}</Base.Value>
   <Base.Icon className="nlChevron"><ChevronDown/></Base.Icon>
  </Base.Trigger>
  <Base.Portal container={container}>
   <Base.Positioner className="nlPosition" align={align} sideOffset={6} collisionPadding={10} alignItemWithTrigger={false}>
    <Base.Popup data-slot="select-popup" className="nlPopup" data-details={details||undefined}>
     <Base.List className="nlList" aria-label={label}>
      {options.map(o=><Base.Item key={o.value} value={o.value} label={o.label} disabled={o.disabled}
       className="nlOption" data-value={o.value}>
       <Base.ItemText className="nlOptionTitle">{o.label}</Base.ItemText>
       {details&&<span className="nlDetail">{o.detail}</span>}
       <span className="nlTick"><Base.ItemIndicator><Check/></Base.ItemIndicator></span>
      </Base.Item>)}
     </Base.List>
    </Base.Popup>
   </Base.Positioner>
  </Base.Portal>
 </Base.Root>
}
