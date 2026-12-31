import {Switch as Base} from '@base-ui/react/switch'
import './controls.css'

type Props={id?:string;label:string;checked:boolean;disabled?:boolean;onChange:(checked:boolean)=>void}

export function Switch({id,label,checked,disabled,onChange}:Props){
 return <Base.Root className="nlSwitch" data-slot="switch" render={<span id={id}/>}
  aria-label={label} checked={checked} disabled={disabled} onCheckedChange={onChange}>
  <Base.Thumb className="nlThumb"/>
 </Base.Root>
}
