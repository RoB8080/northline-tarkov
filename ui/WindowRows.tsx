import {useLayoutEffect,useRef,type ReactNode} from 'react'
import {useVirtualizer} from '@tanstack/react-virtual'

// One scrolling element per list. Keep the selected record reachable even
// when a filter, deep link or previous page picks an initially offscreen row.
export function WindowRows<T>({rows,height,current=-1,inset=0,revision,className,empty,render}:{
 rows:readonly T[];height:number;current?:number;inset?:number;revision?:number;className?:string
 empty:ReactNode;render:(row:T,index:number)=>ReactNode
}){
 const ref=useRef<HTMLDivElement>(null)
 const virtual=useVirtualizer({count:rows.length,getScrollElement:()=>ref.current,estimateSize:()=>height,overscan:5,
  scrollPaddingStart:inset,scrollPaddingEnd:inset})
 useLayoutEffect(()=>{
  if(current>=0)virtual.scrollToIndex(current,{align:'auto'})
 },[current,revision,rows,virtual])
 const items=virtual.getVirtualItems()
 return <div ref={ref} className={className}>
  {rows.length?<div style={{height:virtual.getTotalSize(),paddingTop:items[0]?.start??0}}>
   {items.map(({index})=>render(rows[index],index))}
  </div>:empty}
 </div>
}
