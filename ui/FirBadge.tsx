import type {RefObject} from 'react'
import {CircleCheck} from 'lucide-react'
import {Tooltip} from './components/ui/tooltip'
import {useLocale} from './Language'
export const firLabel=(en:boolean)=>en?'Found in Raid':'战局内找到'
export function FirBadge({count,details,container}:{container?:RefObject<HTMLElement|null>;count?:number;details?:string}){
 const label=firLabel(useLocale()==='en')
 return <Tooltip side="bottom" container={container} content={details?<>{label}<br/>{details}</>:label}>
  <i className="firBadge" aria-label={label} role="img"><CircleCheck size={16} strokeWidth={2.4}/>{count}</i>
 </Tooltip>
}
