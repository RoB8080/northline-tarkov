import {useEffect,useRef,useState} from 'react'
import {Database,Download,FolderSync,BookOpen,ArrowUpRight,MonitorDown} from 'lucide-react'
import {Dialog} from './components/ui/dialog'
import {Button} from './components/ui/button'
import {directories} from './platform'
import {downloads,latest,releaseInfo,repository} from './platform/releases'
import './desktop-download.css'

const external={target:'_blank',rel:'noopener noreferrer'}
function DownloadPanel({en,close}:{en:boolean;close:()=>void}){
 const [release,set]=useState<Awaited<ReturnType<typeof releaseInfo>>>()
 useEffect(()=>{
  const controller=new AbortController()
  const timer=setTimeout(()=>controller.abort(),8000)
  void releaseInfo(controller.signal).then(result=>{if(!controller.signal.aborted)set(result)})
  return ()=>{clearTimeout(timer);controller.abort()}
 },[])
 return <Dialog title="Northline for Windows" className="desktopPanel" closeLabel={en?'Close':'关闭'} onClose={close}>
  <div className="desktopSheet">
   <div role="status" className="desktopVersion">Windows x64
    {release&&<><strong>v{release.version}</strong><time dateTime={release.date.toISOString()}>{release.date.toLocaleDateString(en?'en-US':'zh-CN',{dateStyle:'medium'})}</time></>}
    <span>{release?.unsigned?(en?'Unsigned build':'未签名版本'):(en?'Check signature on GitHub':'请在 GitHub 核对签名状态')}</span>
   </div>
   <div className="desktopAssets">{downloads.slice(0,2).map(({name,url},i)=>
    <a key={name} href={url} {...external}><Download size={17}/><span>{i?(en?'Standalone':'便携版'):(en?'Windows installer':'Windows 安装版')}<small>{name}</small></span></a>)}</div>
   <div className="desktopLinks"><a href={downloads[2].url} {...external}>SHA256SUMS.txt</a>
    <a href={latest} {...external}>{en?'Release notes':'发布说明'} <ArrowUpRight size={13}/></a></div>
   <ul>
    <li><FolderSync/>{en?'Watch local logs and screenshot filenames in real time without renewing browser permissions.':'实时监听本机日志和截图文件名，无需重复授权。'}</li>
    <li><Database/>{en?'Keep verified maps and game data on disk for offline use after download.':'地图和游戏数据下载后保存在本机，离线也能查看。'}</li>
    <li><BookOpen/>{en?'Read full Wiki guides and view images in the app.':'在应用内阅读完整 Wiki 攻略并查看配图。'}</li>
   </ul>
   <p>{en?'Run Setup for a per-user install. Remove it in Windows Settings → Apps. For standalone use, save the EXE in a writable folder with WebView2 installed. Exit and delete the EXE to remove it. Back up local progress before removing data.':'运行安装包即可为当前用户安装，在 Windows 设置 → 应用中卸载。便携版需 WebView2，放入可写目录运行，退出后删除程序即可。清理数据前请备份进度。'}</p>
   <div className="desktopLinks"><a {...external} href={repository+'/blob/main/PRIVACY.md'+(en?'#english':'')}>{en?'Privacy policy':'隐私政策'}</a>
    <a {...external} href={repository+'/blob/main/README.en.md#code-signing-policy'}>{en?'Code signing policy':'代码签名政策'}</a></div>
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
