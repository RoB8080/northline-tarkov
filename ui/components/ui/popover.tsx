import {Popover as Base} from '@base-ui/react/popover'
import type {ReactElement,ReactNode} from 'react'
import './controls.css'

type Props={
 trigger:ReactElement
 label:string
 children:ReactNode
 className?:string
}

export function Popover({trigger,label,children,className=''}:Props){
 return <Base.Root>
  <Base.Trigger render={trigger}/>
  <Base.Portal>
   <Base.Positioner className="nlPopoverPositioner" sideOffset={6} align="start" collisionPadding={12}>
    <Base.Popup className={'nlPopover '+className} data-slot="popover" aria-label={label}>
     {children}
    </Base.Popup>
   </Base.Positioner>
  </Base.Portal>
 </Base.Root>
}
