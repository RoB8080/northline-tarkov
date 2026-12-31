import {usePopup} from './layers'
import {Popover as Base} from '@base-ui/react/popover'
import type {ReactElement,ReactNode} from 'react'
import './controls.css'

type Props={
 trigger:ReactElement
 label:string
 children:ReactNode
 className?:string
 align?:'start'|'end'
}

export function Popover({trigger,label,children,className='',align='start'}:Props){
 return <Base.Root {...usePopup()}>
  <Base.Trigger render={trigger}/>
  <Base.Portal>
   <Base.Positioner className="nlPopoverPositioner" sideOffset={6} align={align} collisionPadding={12}>
    <Base.Popup className={'nlPopover '+className} data-slot="popover" aria-label={label}>
     {children}
    </Base.Popup>
   </Base.Positioner>
  </Base.Portal>
 </Base.Root>
}
