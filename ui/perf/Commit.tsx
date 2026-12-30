import {useLayoutEffect} from 'react'
import {active} from './monitor'

// Mounted only during a capture. Measures wall time to the layout commit,
// including scheduling gaps, also in the non-profiling production React build.
export function Commit({start}:{start:number}){
 useLayoutEffect(()=>{active?.mark(4,start)})
 return null
}
