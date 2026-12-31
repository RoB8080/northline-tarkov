import type {ComponentPropsWithRef} from 'react'
import './page-shell.css'

type Block = ComponentPropsWithRef<'div'>

export function PageShell({width='contained',className='',hidden,...props}:
 ComponentPropsWithRef<'main'> & {width?:'contained'|'full'}){
 // Inactive tabs stay mounted to preserve list state. Only the visible track owns the width marker.
 return <main {...props} hidden={hidden} data-page-shell={hidden?undefined:width} className={'pageShell '+className}/>
}

export function PageHeader({className='',...props}:Block){
 return <div {...props} className={'pageHeader '+className}/>
}

export function PageBody({className='',...props}:Block){
 return <div {...props} className={'pageBody '+className}/>
}

// Virtual lists and split views own their scroll viewport below fixed controls.
type Pane = Block & {scroll?:'pane'|'nested'}

export function PageSidebar({size='standard',scroll='pane',className='',...props}:Pane & {size?:'standard'|'wide'}){
 return <div {...props} className={'pageSidebar '+className} data-size={size} data-scroll={scroll}/>
}

export function PageMain({scroll='pane',className='',...props}:Pane){
 return <div {...props} className={'pageMain '+className} data-scroll={scroll}/>
}

export function PageFooter({className='',...props}:Block){
 return <div {...props} className={'pageFooter '+className}/>
}
