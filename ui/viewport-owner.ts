import {useEffect,useState} from 'react'

// Both WebViews share the application origin. Queue the incoming renderer
// until React has disposed the outgoing canvas and its WebGL context.
export function useViewportOwner(desktop:boolean,mini:boolean,shown?:boolean){
 const wanted=mini?shown===true:shown!==true
 const [held,setHeld]=useState(false)
 useEffect(()=>{
  if(!desktop||!wanted)return
  const controller=new AbortController()
  let release:()=>void
  const done=new Promise<void>(resolve=>{release=resolve})
  void navigator.locks.request('northline-3d',{signal:controller.signal},async()=>{
   if(controller.signal.aborted)return
   setHeld(true)
   await done
  }).catch(e=>{if(!controller.signal.aborted)console.error(e)})
  return ()=>{
   controller.abort()
   setHeld(false)
   queueMicrotask(release!)
  }
 },[desktop,wanted])
 return wanted&&(!desktop||held)
}
