import {useEffect,useRef,useState} from 'react'
import {Download,Map as MapIcon,RefreshCw} from 'lucide-react'
import {Button} from './components/ui/button'
import {packs,type DownloadStats} from './platform/packs'
import './web-map-download.css'

type Snapshot={key:string;total:number;state:'ready'|'idle'|'failed'|'downloading';stats?:DownloadStats;issue?:unknown}
export function useWebMap(key:string){
 const [current,set]=useState<Snapshot>()
 const request=useRef<AbortController|undefined>(undefined)
 const web=packs.web
 async function check(id:string,signal:AbortSignal){
  if(!web)return
  try{
   const {total}=await web.plan(id,signal)
   if(!signal.aborted)set({key:id,total,state:total?'idle':'ready'})
  }catch(issue){
   if(!signal.aborted)set({key:id,total:0,state:'failed',issue})
  }
 }
 useEffect(()=>{
  if(!web)return
  const ctrl=request.current=new AbortController()
  set(undefined)
  void check(key,ctrl.signal)
  return ()=>request.current?.abort()
 },[key,web])
 const item=current?.key===key?current:undefined
 if(!web||item?.state==='ready')return
 async function start(){
  if(!web||!item)return
  request.current?.abort()
  const ctrl=request.current=new AbortController()
  if(!item.total){set(undefined);return check(key,ctrl.signal)}
  set({key,total:item.total,state:'downloading'})
  try{
   await web.download(key,ctrl.signal,stats=>{
    if(!ctrl.signal.aborted)set({key,total:stats.total,state:'downloading',stats})
   })
   if(!ctrl.signal.aborted)set({key,total:0,state:'ready'})
  }catch(issue){
   if(!ctrl.signal.aborted)set({key,total:item.total,state:'failed',issue})
  }
 }
 function cancel(){
  request.current?.abort()
  if(item)set({key,total:item.total,state:'idle'})
 }
 return {item,start,cancel}
}

function size(n:number){
 return n<1000000?(n/1000).toFixed(1)+' KB':(n/1000000).toFixed(1)+' MB'
}
export function WebMapDownload({gate,title,en}:{gate:NonNullable<ReturnType<typeof useWebMap>>;title:string;en:boolean}){
 const {item,start,cancel}=gate
 if(!item)return null
 const {total,state,stats,issue}=item
 const busy=state==='downloading',failed=state==='failed'
 const received=stats?.received??0
 const percent=total?Math.floor(received*100/total):0
 const bytes=total.toLocaleString(en?'en-US':'zh-CN')+(en?' bytes':' 字节')
 return <div className="webPack" data-state={state}>
  <section aria-label={title}>
   <div className="webPackTitle"><MapIcon/><strong>{title}</strong>
    {total>0&&<b title={bytes}>{busy?percent+'%':size(total)}</b>}
   </div>
   {busy?<><div className="loadTrack" role="progressbar" aria-label={title} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
     <i style={{transform:'scaleX('+percent/100+')'}}/>
    </div>
    <div className="webPackStats"><span>{size(received)} / {size(total)}</span>
     <b>{percent===100?(en?'Verifying…':'正在校验…'):stats?.speed?size(stats.speed)+'/s':'—'}</b></div>
    <Button variant="secondary" onClick={cancel}>{en?'Cancel':'取消'}</Button>
   </>:<>
    {failed?<p role="alert">{issue==='refresh'?(en?'Map files have changed. Refresh the page and try again.':'地图资源已变更，请刷新页面后重试。'):
      issue==='hash'?(en?'File verification failed. Try again.':'文件校验失败，请重试。'):(en?'Could not load the map pack. Check your connection and try again.':'无法加载地图包，请检查网络后重试。')}</p>:
     <p>{en?'Saved in this browser after download. No need to download again next time.':'下载后缓存在本机浏览器，下次打开无需重复下载。'}</p>}
    <Button variant="primary" onClick={start}>{failed?<RefreshCw/>:<Download/>}{failed?(en?'Retry':'重试'):(en?'Download Map Pack':'下载地图包')}</Button>
   </>}
  </section>
 </div>
}
