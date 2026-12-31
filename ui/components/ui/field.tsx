import {Input} from '@base-ui/react/input'
import type {ComponentProps} from 'react'
import {cn} from '../../lib/utils'
import './controls.css'

export function Field({className,...props}:ComponentProps<'input'>){
 return <Input className={cn('nlField',className)} {...props}/>
}
export function Textarea({className,...props}:ComponentProps<'textarea'>){
 return <textarea className={cn('nlField',className)} {...props}/>
}
