import {useState} from 'react'
import {ShortcutChoices,changeShortcut} from './settings/Shortcuts'
import {ArrowRight,Github,Languages,Layers3,Route,ShieldCheck,FolderOpen,Import} from 'lucide-react'
import {useLocale} from './Language'
import {setLocale} from './i18n'
import {languageOptions} from './locale'
import {capabilities,external,shell,storage} from './platform'
import {repository} from './platform/releases'
import {nlToast} from './motion'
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
 const language=useLocale(),en=language==='en'
 const text=(zh:string,english:string)=>en?english:zh
 const [selected,toggle]=useState<Parameters<typeof changeShortcut>[0][]>([])
 const [busy,wait]=useState(false)
 const [error,fail]=useState(false)
 function finish(){remember();enter()}
 async function complete(){
  if(!capabilities.desktop||!selected.length)return finish()
  wait(true)
  const results=await Promise.allSettled(selected.map(key=>changeShortcut(key,'save')))
  const retry=selected.filter((_,i)=>results[i].status==='rejected')
  if(!retry.length)return finish()
  toggle(retry);wait(false);fail(true)
 }
 return <div className="firstRun">
  <div className="welcomeWrap">
   <div className="welcomeBar">
    <img width="34" height="34" src="./logo.svg" alt=""/>NORTHLINE
    <a className="repoLink" href={repository} target="_blank" rel="noopener noreferrer" aria-label="GitHub" title="GitHub"
     onClick={event=>{
      if(external.follow(repository,()=>nlToast(text('无法打开 GitHub','Could not open GitHub'),'warning')))event.preventDefault()
     }}><Github aria-hidden="true"/></a>
   </div>
   <div className="welcomeBody">
    <div className="welcomeIntro">
     <small>{en?'FIELD GUIDE':'初次使用'}</small>
     <h1>{text('准备进入地图','Ready for the map')}</h1>
     <p><Layers3/>{text('放大 3D 地图，逐栋查看室内楼层。','Zoom in to explore each building floor by floor.')}</p>
     <p><Route/>{text('在地图上找到任务目标，规划行动路线。','Find quest objectives and plan your route.')}</p>
     <p><ShieldCheck/>{text('开源工具。仅在本机只读解析日志和截图文件名，不读取游戏内存，不修改游戏文件。','Open source. Reads logs and screenshot filenames locally. Never reads game memory or modifies game files.')}</p>
     {capabilities.desktop&&<ShortcutChoices {...{en,selected,toggle,busy}}/>}
     {error&&<div role="alert">{text('未能创建勾选的快捷方式，请重试或跳过。','Could not create selected shortcuts. Retry or skip.')}</div>}
    </div>
    <div className="welcomeSetup">
     <div className="welcomeLanguage">
      <h2 id="language-title"><Languages/>{text('选择语言','Choose your language')}</h2>
      <div className="localeChoice" translate="no" role="group" aria-labelledby="language-title">
       {languageOptions.map(([value,label])=><button key={value} type="button" lang={value}
        aria-pressed={language===value} onClick={()=>setLocale(value)}>{label}</button>)}
      </div>
     </div>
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
    <Button variant="ghost" id="skip-guide" disabled={busy} onClick={finish}>{text('跳过','Skip')}</Button>
    <Button variant="primary" id="enter-map" disabled={busy} onClick={complete}>{text('进入地图','Enter map')}<ArrowRight size={16}/></Button>
   </div>
  </div>
 </div>
}
