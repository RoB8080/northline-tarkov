import type {MapLoad} from './map-load.ts'

// An explicit click always bypasses this gate. Sweep-throughs shouldn't issue I/O.
export function intent(delay=75){
 let pending:ReturnType<typeof setTimeout>|undefined
 function cancel(){clearTimeout(pending);pending=undefined}
 function hint(action:()=>void){
  cancel()
  pending=setTimeout(()=>{pending=undefined;action()},delay)
 }
 return {hint,cancel}
}

type Work=()=>unknown
export function afterFirstFrame(load:MapLoad,queue:Work[],delay=650){
 let cancelled=false,armed=false,idle=0,timer:ReturnType<typeof setTimeout>
 const schedule=(ms:number)=>{
  if(cancelled||!queue.length)return
  timer=setTimeout(()=>{
   if(cancelled)return
   if(globalThis.document?.hidden){schedule(500);return}
   if(typeof requestIdleCallback==='function'){
    idle=requestIdleCallback(deadline=>{
     if(deadline.timeRemaining()<6){schedule(80);return}
     run()
    })
   }else run()
  },ms)
 }
 function run(){
  if(cancelled)return
  const step=queue.shift()
  Promise.resolve().then(()=>{if(!cancelled)return step?.()}).catch(()=>{}).then(()=>schedule(100))
 }
 function check(){
  if(armed||load.snapshot().status!=='done')return
  armed=true
  schedule(delay)
 }
 const unsubscribe=load.subscribe(check)
 check()
 return ()=>{
  cancelled=true
  unsubscribe()
  clearTimeout(timer)
  if(idle)cancelIdleCallback(idle)
 }
}
