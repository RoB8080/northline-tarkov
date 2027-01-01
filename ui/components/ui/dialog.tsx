import {Dialog as Base} from '@base-ui/react/dialog'
import type {ReactNode} from 'react'
import {X} from 'lucide-react'
import {Button} from './button'
import {useLayer} from './layers'
import './controls.css'

type Props={title:string;titleExtra?:ReactNode;closeLabel:string;onClose:()=>void;className:string;children:ReactNode}
export function Dialog({title,titleExtra,closeLabel,onClose,className,children}:Props){
 useLayer(true,onClose)
 return <Base.Root open onOpenChange={open=>{if(!open)onClose()}}>
  <Base.Portal>
   <Base.Backdrop className="nlBackdrop"/>
   <Base.Popup className={'nlDialog '+className} aria-label={title}>
    <div className="nlDialogBar"><Base.Title>{title}</Base.Title>{titleExtra}
     <Base.Close render={<Button variant="ghost" size="icon-sm"/>} aria-label={closeLabel}><X size={16}/></Base.Close>
    </div>
    {children}
   </Base.Popup>
  </Base.Portal>
 </Base.Root>
}
