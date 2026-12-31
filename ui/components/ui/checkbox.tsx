import {Checkbox as Base} from '@base-ui/react/checkbox'
import {Check} from 'lucide-react'
import './controls.css'

type Props={
 checked:boolean
 disabled?:boolean
 label:string
 className?:string
 onChange:(checked:boolean)=>void
}

export function Checkbox({checked,disabled,label,className='',onChange}:Props){
 return <Base.Root className={'nlCheckbox '+className} data-slot="checkbox" aria-label={label}
  checked={checked} disabled={disabled} onCheckedChange={onChange}>
  <Base.Indicator className="nlCheckMark"><Check size={13} strokeWidth={3} aria-hidden/></Base.Indicator>
 </Base.Root>
}
