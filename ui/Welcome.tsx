import {ArrowRight,Layers3,Route,ShieldCheck,FolderOpen,Import} from 'lucide-react'
import {useLocale} from './Language'
import {setLocale} from './i18n'
import {capabilities,shell,storage} from './platform'
import {GameFolders} from './Paths'
import {ProgressData} from './settings/ProgressData'
import {Button} from './components/ui/button'
import {dismissHelp} from './map-preferences'
import {welcomeKey} from './entry'
import './welcome.css'

function remember(){
 try{storage.setItem(welcomeKey,'1')}catch{/* Session-only mode */}
 dismissHelp()
}

export function Welcome({enter}:{enter:()=>void}){
 const en=useLocale()==='en'
 const text=(zh:string,english:string)=>en?english:zh
 function finish(){remember();enter()}
 return <div className="firstRun">
  <div className="welcomeWrap">
   <div className="welcomeBar">
    <img width="34" height="34" src="./logo.svg" alt=""/>NORTHLINE
    <Button variant="ghost" onClick={()=>setLocale(en?'zh-CN':'en')}>{en?'简体中文':'English'}</Button>
   </div>
   <div className="welcomeBody">
    <div className="welcomeIntro">
     <small>{en?'FIELD GUIDE':'初次使用'}</small>
     <h1>{text('准备进入地图','Ready for the map')}</h1>
     <p><Layers3/>{text('放大 3D 地图，逐栋查看室内楼层。','Zoom in to explore each building floor by floor.')}</p>
     <p><Route/>{text('在地图上找到任务目标，规划行动路线。','Find quest objectives and plan your route.')}</p>
     <p><ShieldCheck/>{text('开源工具。仅在本机只读解析日志和截图文件名，不读取游戏内存，不修改游戏文件。','Open source. Reads logs and screenshot filenames locally. Never reads game memory or modifies game files.')}</p>
    </div>
    <div className="welcomeSetup">
     <h2><FolderOpen/>{text('同步游戏目录','Connect game folders')}</h2>
     {!capabilities.web&&<p>{text('确认下方识别结果后，点击「进入地图」即可使用。也可以手动更换目录。','Check the detected folders and enter the map to use them, or choose different folders.')}</p>}
     <GameFolders en={en} invoke={shell?.core.invoke}/>
     <div className="welcomeImport"><h2><Import/>{text('已有 NL: 进度码？','Have an NL: code?')}</h2>
      <ProgressData en={en} onImported={remember}/>
     </div>
     <p>{text('可选导入任务、藏身处进度和偏好，确认前可预览变化。','Preview changes before importing quests, hideout progress and preferences.')}</p>
    </div>
   </div>
   <div className="welcomeBottom">
    <span>{text('以上设置均可跳过，稍后可在设置中重新打开。','Everything is optional. Reopen this guide in Settings at any time.')}</span>
    <Button variant="ghost" id="skip-guide" onClick={finish}>{text('跳过','Skip')}</Button>
    <Button variant="primary" id="enter-map" onClick={finish}>{text('进入地图','Enter map')}<ArrowRight size={16}/></Button>
   </div>
  </div>
 </div>
}
