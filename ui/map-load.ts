// Percentages are stage weights. Within a stage count verified bytes or
// completed batches. Elapsed time controls visibility only.
const ranges={read:[0,18],decode:[18,51],assemble:[51,87],upload:[87,99]} as const
export type Stage=keyof typeof ranges
type Step={download?:{bytes:number;total:number};cancel?:()=>void;issue?:string;stage:Stage;percent:number;status:'busy'|'done'|'error'}
export type MapLoad=ReturnType<typeof mapLoad>
export function mapLoad(key:string){
 let value:Step={stage:'read',percent:0,status:'busy'}
 const listeners=new Set<()=>void>()
 function emit(next:Step){
  if(value.status!=='busy')return
  value=next
  for(const fn of listeners)fn()
 }
 return {
  key,started:performance.now(),
  subscribe(fn:()=>void){listeners.add(fn);return ()=>{listeners.delete(fn)}},
  snapshot:()=>value,
  report(stage:Stage,completed=0,total=1){
   const [from,to]=ranges[stage]
   const fraction=total>0?Math.min(1,Math.max(0,completed/total)):0
   const percent=from+Math.floor((to-from)*fraction)
   if(percent>value.percent||percent===value.percent&&from>ranges[value.stage][0])
    emit({...value,stage,percent})
  },
  finish:()=>emit({...value,status:'done',percent:100}),
  transfer:(download?:Step['download'],cancel?:()=>void)=>emit({...value,download,cancel}),
  fail:(issue?:string)=>emit({...value,status:'error',issue}),
 }
}

// Defer completion until the first submitted frame has finished on the GPU.
// A zero-timeout poll never stalls the render thread. A new canvas owns a
// new fence, so stale completions cannot clear another map's progress.
export function afterDraw(gl:WebGL2RenderingContext,load:MapLoad){
 load.report('upload',1)
 const fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0)
 if(!fence){load.fail();return ()=>{}}
 let raf=0
 const poll=()=>{
  if(gl.isContextLost()){raf=0;load.fail();return}
  const result=gl.clientWaitSync(fence,0,0)
  if(result===gl.TIMEOUT_EXPIRED){raf=requestAnimationFrame(poll);return}
  gl.deleteSync(fence)
  raf=0
  if(result===gl.WAIT_FAILED)load.fail()
  else load.finish()
 }
 raf=requestAnimationFrame(poll)
 return ()=>{
  if(raf){cancelAnimationFrame(raf);if(fence&&!gl.isContextLost())gl.deleteSync(fence)}
 }
}
