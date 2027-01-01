import {useEffect,useRef,useState} from 'react'
import {Download,MonitorDown} from 'lucide-react'
import {Tooltip} from '@base-ui/react/tooltip'
import {Dialog} from './components/ui/dialog'
import {Button} from './components/ui/button'
import {directories} from './platform'
import {downloads,latest,releaseInfo,repository} from './platform/releases'
import './desktop-download.css'

const external={target:'_blank',rel:'noopener noreferrer'}
function Help({label,children,tag,side='top'}:{label:string;children:React.ReactNode;tag?:string|null;side?:'top'|'bottom'}){
 const ref=useRef<HTMLButtonElement>(null)
 const touch=useRef(false)
 const badge=tag!==undefined
 const [open,setOpen]=useState(false)
 return <Tooltip.Root open={open} onOpenChange={(next,details)=>{
  // A tap generates a synthetic mouseleave immediately after the click.
  if(touch.current&&details.reason==='trigger-hover')return
  setOpen(next)
 }}>
  <Tooltip.Trigger ref={ref} className={badge?'desktopVersion':'desktopHelp'} aria-label={tag?tag+' '+label:label}
   onPointerEnter={e=>{touch.current=e.pointerType==='touch'}}
   delay={180} closeOnClick={false} onClick={()=>setOpen(true)}>
   {badge&&<>{tag&&<span>{tag}</span>}<span>{label}</span></>}
  </Tooltip.Trigger>
  <Tooltip.Portal>
   <Tooltip.Positioner className="desktopTipPosition" side={side} collisionPadding={12}
    sideOffset={({side})=>{
     const button=ref.current?.getBoundingClientRect(),panel=ref.current?.closest('.desktopPanel')?.getBoundingClientRect()
     if(!button||!panel)return 10
     return 10+(side==='top'?button.top-panel.top:panel.bottom-button.bottom)
    }}>
    <Tooltip.Popup className="nlTip desktopTip">{children}</Tooltip.Popup>
   </Tooltip.Positioner>
  </Tooltip.Portal>
 </Tooltip.Root>
}
export function DownloadPanel({en,close}:{en:boolean;close:()=>void}){
 const [release,set]=useState<Awaited<ReturnType<typeof releaseInfo>>>()
 useEffect(()=>{
  const controller=new AbortController()
  const timer=setTimeout(()=>controller.abort(),8000)
  void releaseInfo(controller.signal).then(result=>{if(!controller.signal.aborted)set(result)})
  return ()=>{clearTimeout(timer);controller.abort()}
 },[])
 const status=release?.unsigned?(en?'Unsigned':'未签名'):(en?'Check signature':'核对签名')
 const assets=[
  {label:en?'Download Installer (Recommended)':'下载安装版（推荐）',sub:en?'Standard setup, recommended':'双击安装，省心首选',
   help:en?'Standard installer with no admin rights required. Automatically installs missing Windows runtime components and uninstalls cleanly from Windows Settings.':'常规安装包，无需管理员权限，会自动补齐 Windows 所需的系统组件；可在 Windows「已安装的应用」中正常卸载。'},
  {label:en?'Download Portable':'下载便携版',sub:en?'Single file, no setup':'单文件免安装，直接打开',
   help:en?'Single executable with no setup. Data is stored in the local NorthlineData folder (delete to remove). Works out of the box on Windows 11 and up-to-date Windows 10; use the installer if your system is missing runtime components.':'单个 exe 直接运行，数据保存在同目录 NorthlineData，删除文件夹即卸载。Win11 及常规 Win10 可直接运行；如老旧或精简版系统打不开，改用安装版即可。'}
 ]
 return <Dialog title={en?'Windows Desktop App':'Windows 桌面版'} className={en?"desktopPanel english":"desktopPanel"} closeLabel={en?'Close':'关闭'} onClose={close}
  titleExtra={<Help label={status} tag={release?.tag??null}>
   {release&&<time dateTime={release.date.toISOString()}>{en?'Published ':'发布于 '}{release.date.toLocaleDateString(en?'en-US':'zh-CN',{dateStyle:'medium'})}</time>}
   {release?.unsigned?(en?'This release is not yet signed by SignPath Foundation. Windows SmartScreen may warn on first launch.':'此版本尚未获 SignPath Foundation 签名，首次运行可能出现 Windows SmartScreen 提示。'):(en?'Check the signature status on GitHub Releases.':'请在 GitHub Releases 核对签名状态。')}
   {en?' Verify the download against SHA256SUMS.txt. The source and GitHub Actions build logs are public.':'可对照 SHA256SUMS.txt 核验下载文件。源码与 GitHub Actions 构建记录均公开。'}
  </Help>}>
  <div className="desktopSheet">
   <div className="desktopSummary">
    {en?'Real-time local log & screenshot sync, offline map storage, and full inline Wiki images.':'自动监听本机日志与截图、地图本地离线保存、内置完整 Wiki 图文。'}
    <Help label={en?'Compare with the web app':'与网页版的区别'}>
     <ul>
      <li>{en?'Watch logs and screenshot filenames without renewing browser permissions.':'原生监听日志和截图文件名，无需反复授权。'}</li>
      <li>{en?'Clearing browser data leaves local maps and progress intact.':'地图与进度保存在本机，清理浏览器缓存不会丢失。'}</li>
      <li>{en?'Load Wiki images directly without browser cross-origin restrictions.':'直接读取 Wiki 图片，不受浏览器跨域限制。'}</li>
     </ul>
    </Help>
   </div>
   <div className="desktopAssets">{assets.map(({label,sub,help},i)=>
    <div className="desktopAsset" key={downloads[i].name}>
     <a href={downloads[i].url} {...external}><Download/><span>{label}<small>{sub}</small></span></a>
     <Help side="bottom" label={label+(en?' details':'说明')}>{help}</Help>
    </div>)}</div>
   <div className="desktopLinks">
    <a href={downloads[2].url} {...external}>{en?'SHA256 checksums':'SHA256 校验'}</a>
    <a href={latest} {...external}>GitHub Releases</a>
    <a {...external} href={repository+'/blob/main/PRIVACY.md'+(en?'#english':'')}>{en?'Privacy policy':'隐私政策'}</a>
    <a {...external} href={repository+'/blob/main/README.en.md#code-signing-policy'}>{en?'Code signing policy':'代码签名政策'}</a>
   </div>
  </div>
 </Dialog>
}
export function DesktopDownload({en,header=false}:{en:boolean;header?:boolean}){
 const [open,show]=useState(false)
 const ref=useRef<HTMLButtonElement>(null)
 const label=en?'Desktop App':'桌面版'
 return <>
  <Button ref={ref} variant="ghost" size="sm" className="desktopButton" id={header?'desktop-app':undefined} aria-label={label} title={label} aria-haspopup="dialog" onClick={()=>show(true)}>
   <MonitorDown size={16}/><span>{label}</span>
  </Button>
  {open&&<DownloadPanel en={en} close={()=>{show(false);requestAnimationFrame(()=>ref.current?.focus({preventScroll:true}))}}/>}
 </>
}
export function FolderHint({en}:{en:boolean}){
 if(directories.kind!=='browser')return null
 return directories.supportsPicker()?<small className="folderHelp">{en?'Read-only checks every 2.5 s. Resume access after reloading or reopening this page.':'每 2.5 秒只读检查一次。刷新或重开页面后请恢复授权。'}</small>:
  <div className="folderHelp">{en?'This browser can only read a folder once per selection. For automatic log and screenshot updates, use Chrome, Edge or the Windows app.':'当前浏览器不支持持续监听，只能手动选目录单次读取。自动同步日志与截图请用 Chrome、Edge 或 Windows 桌面版。'}<DesktopDownload en={en}/></div>
}
