import {useEffect,useState,useSyncExternalStore} from 'react'
import {Map as MapIcon,RefreshCw,TriangleAlert} from 'lucide-react'
import {packMessage,transferLabel} from './packs'
import type {MapLoad} from './map-load'
import './map-loading.css'

const copy={
 read:['读取地图包','Reading map data'],
 decode:['解码几何数据','Decoding geometry'],
 assemble:['装配建筑与地形','Building terrain and structures'],
 upload:['渲染首帧','Rendering first frame'],
 ready:['地图就绪','Map ready'],
 error:['地图加载失败','Map failed to load'],
}
const issue={
 read:['无法读取地图包，请检查地图文件后重试。','Could not read the map package. Check the files and retry.'],
 decode:['地图包不完整或校验失败，请更新地图文件。','Map data is incomplete or invalid. Update the map files.'],
 assemble:['场景装配失败，请检查地图版本后重试。','Could not build the scene. Check the map version and retry.'],
 upload:['无法显示地图，请重试或重新启动应用。','Could not draw the map. Retry or restart the app.'],
}
export function MapLoading({load,title,en,retry}:{load:MapLoad;title:string;en:boolean;retry:()=>void}){
 const state=useSyncExternalStore(load.subscribe,load.snapshot)
 const {status,stage,download,cancel}=state
 const percent=download?Math.floor(download.bytes*100/download.total):state.percent
 const [visible,show]=useState(false)
 useEffect(()=>{
  if(status==='error')return
  const timer=window.setTimeout(()=>show(status==='busy'),status==='done'?220:Math.max(0,150-(performance.now()-load.started)))
  return ()=>clearTimeout(timer)
 },[load,status])
 const error=status==='error',done=status==='done'
 if(!error&&!visible)return null
 const lang=Number(en)
 const label=download&&status==='busy'?(en?'Downloading map':'下载地图')+'  '+transferLabel(download):copy[error?'error':done?'ready':stage][lang]
 return <div className="mapLoading" data-state={status} data-stage={stage}>
  <section aria-label={title} role={error?'alert':'status'}>
   <div className="loadHeading">{error?<TriangleAlert/>:<MapIcon/>}<strong>{title}</strong>
    {!error&&<b>{percent}<small>%</small></b>}
   </div>
   {error?<><strong>{label}</strong><p>{state.issue?packMessage(state.issue,en):issue[stage][lang]}</p>
    <button type="button" onClick={retry}><RefreshCw/>{en?'Retry':'重新加载'}</button></>:
    <><div className="loadTrack" role="progressbar" aria-label={title} aria-valuetext={label+' '+percent+'%'} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
     <i style={{transform:'scaleX('+percent/100+')'}}/>
    </div><span>{label}</span>{cancel&&<button style={{pointerEvents:'auto',float:'right'}} onClick={cancel}>{en?'Cancel':'取消'}</button>}</>}
  </section>
 </div>
}
