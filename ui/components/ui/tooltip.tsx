import type {ReactElement,ReactNode} from 'react'
import {Tooltip as Base} from '@base-ui/react/tooltip'
import './controls.css'

export function Tooltip({children,content}:{children:ReactElement;content:ReactNode}){
 return <Base.Root>
  <Base.Trigger render={children} delay={240}/>
  <Base.Portal>
   <Base.Positioner className="nlPosition" side="right" sideOffset={10} collisionPadding={10}>
    <Base.Popup className="nlTip" data-slot="tooltip">{content}</Base.Popup>
   </Base.Positioner>
  </Base.Portal>
 </Base.Root>
}
