import {usePopup} from './layers'
import {AlertDialog as Base} from '@base-ui/react/alert-dialog'
import {useRef, type ReactElement, type ReactNode} from 'react'
import {Button} from './button'

type Props = {
 trigger: ReactElement
 title: string
 description: ReactNode
 cancelLabel: string
 confirmLabel: string
 onConfirm: () => void
 onOpenChange?: (open: boolean) => void
}

export function AlertDialog({trigger,title,description,cancelLabel,confirmLabel,onConfirm,onOpenChange}: Props) {
 const cancel=useRef<HTMLButtonElement>(null)
 return <Base.Root {...usePopup(onOpenChange)}>
  <Base.Trigger render={trigger}/>
  <Base.Portal>
   <Base.Backdrop className="nlBackdrop"/>
   <Base.Popup className="nlAlert" initialFocus={cancel}>
    <Base.Title>{title}</Base.Title>
    <Base.Description>{description}</Base.Description>
    <div className="nlAlertActions">
     <Base.Close ref={cancel} render={<Button variant="secondary"/>}>{cancelLabel}</Base.Close>
     <Base.Close render={<Button variant="danger"/>} onClick={onConfirm}>{confirmLabel}</Base.Close>
    </div>
   </Base.Popup>
  </Base.Portal>
 </Base.Root>
}
