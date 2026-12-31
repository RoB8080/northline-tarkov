import {useRef, type ReactNode, type RefObject} from 'react'
import {Search,X} from 'lucide-react'
import {uiText} from '../../i18n'
import {Button} from './button'

type Props = {
 ref?:RefObject<HTMLInputElement|null>
 id?:string
 label?:string
 placeholder:string
 value:string
 onChange:(value:string)=>void
 className?:string
 children?:ReactNode
}

export function SearchField({ref,id,label,placeholder,value,onChange,className='',children}:Props) {
 const local=useRef<HTMLInputElement>(null)
 const input=ref??local
 return <div className={'nlSearch '+className}>
  <Search aria-hidden size={16}/>
  <input type="search" ref={input} id={id} aria-label={label??placeholder} placeholder={placeholder}
   value={value} onChange={e=>onChange(e.currentTarget.value)}
   onKeyDown={e=>{
    // The composing editor owns Enter, Escape and navigation until IME commit.
    if(e.nativeEvent.isComposing||e.keyCode===229)e.stopPropagation()
   }}/>
  {value&&<Button className="nlClear" variant="ghost" aria-label={uiText('清空搜索')}
   onMouseDown={e=>e.preventDefault()} onClick={()=>{onChange('');input.current?.focus()}}><X size={14}/></Button>}
  {children}
 </div>
}
