import {capabilities} from '../platform/native'
import {SegmentedControl} from '../components/ui/tabs'
import {Button} from '../components/ui/button'
import {useLayoutEffect,useRef,type ReactNode} from 'react'
import {Select,type SelectOption} from '../components/ui/select'
import {Switch} from '../components/ui/switch'
import {Tooltip} from '../components/ui/tooltip'
import {AppWindow,FolderOpen,Download,Info,Activity,FolderSearch,RotateCcw} from 'lucide-react'
import {uiText} from '../i18n'
import {sections,groups,type Section} from './sections'
import './settings.css'

const icons={window:AppWindow,paths:FolderOpen,maps:Download,about:Info,developer:Activity}
type ShellProps={
 en:boolean;active:Section;select:(section:Section)=>void;hasUpdates:boolean;children:ReactNode
}
export function SettingsShell({en,active,select,hasUpdates,children}:ShellProps){
 const pane=useRef<HTMLDivElement>(null)
 useLayoutEffect(()=>{pane.current?.scrollTo(0,0)},[active])
 const lang=Number(en)
 return <main id="paths" className="settingsShell">
   <nav aria-label={en?'Settings':'设置'}>{groups.map(group=><div key={group[1]}>
    <h2>{group[lang]}</h2>
    {group[2].map(id=>{
     const Icon=icons[id]
     return <Button variant="ghost" key={id} data-section={id} aria-current={active===id?'page':undefined} onClick={()=>select(id)}>
      <Icon size={18}/>{sections[id][lang]}
      {id==='maps'&&hasUpdates&&<span className="settingsDot" role="img" aria-label={en?'Update available':'有更新'}/>}
     </Button>
    })}
   </div>)}</nav>
   <div className="settingsPane" ref={pane} role="region" aria-labelledby="settings-title" tabIndex={0}>
    <div className="settingsForm">
    <h1 id="settings-title">{sections[active][lang]}</h1>
    <p className="settingsSubtitle">{capabilities.web&&active==='maps'
     ?(en?'Back up progress or get the Windows app.':'备份游戏进度或下载 Windows 桌面版。')
     :capabilities.web&&active==='window'?(en?'Choose a language or reset the map toolbar.':'设置语言与地图工具栏布局。')
     :sections[active][lang+2]}</p>
    {children}
    </div>
   </div>
 </main>
}

type Row={label:string;description?:string;badge?:ReactNode;value?:ReactNode;children?:ReactNode}
export function SettingRow({label,description,badge,value,children}:Row){
 return <div className="settingRow">
  <div className="settingText">
   <div className="settingLabel">{label}{description&&<Tooltip content={description}><Button variant="ghost" type="button" className="settingInfo" aria-label={label}><Info size={15}/></Button></Tooltip>}{badge}</div>
   {value!=null&&<div className="settingValue">{value}</div>}
  </div>
  <div className="settingControls">{children}</div>
 </div>
}
export function SettingToggle({id,on,change,disabled,...row}:Row&{id?:string;on:boolean;change:()=>void;disabled?:boolean}){
 return <SettingRow {...row}><Switch id={id} label={row.label} checked={on} disabled={disabled} onChange={change}/></SettingRow>
}
export function SettingSegmented<T extends string|number>({options,selected,change,...row}:Row&{
 options:readonly (readonly [T,ReactNode])[];selected:T;change:(value:T)=>void
}){
 return <SettingRow {...row}><SegmentedControl className="settingSegments" label={row.label} options={options} value={selected} onChange={change}/></SettingRow>
}
export function SettingSelect({selected,change,options,...row}:Row&{selected:string;change:(v:string)=>void;options:SelectOption<string>[]}){
 return <SettingRow {...row}><Select label={row.label} value={selected} onChange={change} options={options}/></SettingRow>
}
export function SettingActionRow({action,run,id,disabled,children,...row}:Row&{action?:ReactNode;run?:()=>void;id?:string;disabled?:boolean}){
 return <SettingRow {...row}>{action&&<Button variant="secondary" type="button" id={id} disabled={disabled} onClick={run}>{action}</Button>}{children}</SettingRow>
}

export function SettingDirectoryRow({field,label,path,manual,ready,busy,change}:{
 field:string;label:string;path:string;manual:boolean;ready?:boolean;busy:boolean;change:(auto:boolean)=>void
}){
 const badge=ready!==undefined&&<span className="settingBadge" data-ready={ready}>{uiText(ready?(manual?'手动指定':'自动识别'):'目录不可用')}</span>
 return <SettingRow label={label} value={<output>{path}</output>} badge={badge}>
  <Button variant="secondary" id={'pick-'+field} disabled={busy} onClick={()=>change(false)}><FolderSearch/>{uiText("选择文件夹")}</Button>
  <Button variant="secondary" disabled={busy} onClick={()=>change(true)}><RotateCcw/>{uiText(manual?'恢复自动识别':'重新检测')}</Button>
 </SettingRow>
}
