import {createRoot} from 'react-dom/client'
import {DownloadPanel} from './DesktopDownload'

const root=createRoot(document.getElementById('dialog-host')!)
export function openDownload(en:boolean,trigger:HTMLElement){
 root.render(<DownloadPanel en={en} close={()=>{
  root.render(null)
  requestAnimationFrame(()=>trigger.focus({preventScroll:true}))
 }}/>)
}
