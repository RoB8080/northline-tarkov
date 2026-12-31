import {Tabs as Base} from '@base-ui/react/tabs'
import type {ReactElement,ReactNode} from 'react'

type Choice<T> = readonly [value: T, label: ReactNode, props?: {id?:string; disabled?:boolean; className?:string}]
type Props<T extends string|number> = {
 label: string
 value: T|null
 options: readonly Choice<T>[]
 onChange: (value:T)=>void
 className?: string
 vertical?: boolean
}

function Group<T extends string|number>({label,value,options,onChange,className='',vertical,children,panelClassName,listElement}: Props<T>&{
 children?:ReactNode; panelClassName?:string; listElement?:ReactElement
}) {
 const panels=children!==undefined
 return <Base.Root className="nlTabRoot" orientation={vertical?'vertical':'horizontal'} value={value}
  onValueChange={next=>{
   const choice=options.find(([key])=>key===next)
   if(choice&&!choice[2]?.disabled)onChange(choice[0])
  }}>
  {/* A nullable selection (e.g. automatic faction) must not change just by tabbing into it. */}
  <Base.List render={listElement} aria-label={label} activateOnFocus={value!==null} className={(panels?'nlTabs ':'nlSegments ')+className}>
   {options.map(([key,text,props])=><Base.Tab key={key} value={key} {...props}>{text}</Base.Tab>)}
  </Base.List>
  {panels&&options.map(([key])=><Base.Panel key={key} value={key} className={panelClassName}>
   {value===key?children:null}
  </Base.Panel>)}
 </Base.Root>
}

export function Tabs<T extends string|number>(props:Props<T>&{children:ReactNode;panelClassName:string;listElement?:ReactElement}){
 return <Group {...props}/>
}

export function SegmentedControl<T extends string|number>(props:Props<T>){
 return <Group {...props}/>
}
