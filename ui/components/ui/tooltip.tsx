import type {ReactElement,ReactNode,RefObject} from 'react'
import {Tooltip as Base} from '@base-ui/react/tooltip'
import './controls.css'

export function Tooltip({children,content,container,side='right'}:{side?:'right'|'bottom'|'top';container?:RefObject<HTMLElement|null>;children:ReactElement;content:ReactNode}){
 return <Base.Root>
  <Base.Trigger render={children} delay={240}/>
  <Base.Portal container={container}>
   <Base.Positioner className="nlPosition" side={side} sideOffset={8} collisionPadding={10}>
    <Base.Popup className="nlTip" data-slot="tooltip">{content}</Base.Popup>
   </Base.Positioner>
  </Base.Portal>
 </Base.Root>
}
