import {Button} from '../components/ui/button'
import {useLayoutEffect,useRef,type ReactNode} from 'react'
import {Select,type SelectOption} from '../components/ui/select'
import {Switch} from '../components/ui/switch'
import {Tooltip} from '../components/ui/tooltip'
import {AppWindow,Keyboard,FolderOpen,Monitor,Map,Info,Activity,FolderSearch,RotateCcw} from 'lucide-react'
import {uiText} from '../i18n'
import {sections,groups,type Section} from './sections'
import './settings.css'

const icons={window:AppWindow,keys:Keyboard,paths:FolderOpen,minimap:Monitor,maps:Map,about:Info,developer:Activity}
type ShellProps={
 en:boolean;active:Section;select:(section:Section)=>void;updates:Partial<Record<Section,boolean>>;children:ReactNode
}
export function SettingsShell({en,active,select,updates,children}:ShellProps){
 const pane=useRef<HTMLDivElement>(null)
 useLayoutEffect(()=>{pane.current?.scrollTo(0,0)},[active])
 const lang=Number(en)
 return <main id="paths" className="settingsShell">
   <nav aria-label={en?'Settings':'设置'}>{groups.map(group=><div key={group[1]}>
    <h2>{group[lang]}</h2>
    {group[2].map(id=>{
     const Icon=icons[id]
     return <button key={id} data-section={id} aria-current={active===id?'page':undefined} onClick={()=>select(id)}>
      <Icon size={18}/>{sections[id][lang]}
      {updates[id]&&<span className="settingsDot" role="img" aria-label={en?'Update available':'有更新'}/>}
     </button>
    })}
   </div>)}</nav>
   <div className="settingsPane" ref={pane} role="region" aria-labelledby="settings-title" tabIndex={0}>
    <div className="settingsForm">
    <h1 id="settings-title">{sections[active][lang]}</h1>
    <p className="settingsSubtitle">{sections[active][lang+2]}</p>
    {children}
    </div>
   </div>
 </main>
}

type Row={label:string;description?:string;badge?:ReactNode;value?:ReactNode;children?:ReactNode}
export function SettingRow({label,description,badge,value,children}:Row){
 return <div className="settingRow">
  <div className="settingText">
   <div className="settingLabel">{label}{description&&<Tooltip content={description}><button type="button" className="settingInfo" aria-label={label}><Info size={15}/></button></Tooltip>}{badge}</div>
   {value!=null&&<div className="settingValue">{value}</div>}
  </div>
  <div className="settingControls">{children}</div>
 </div>
}
export function SettingToggle({id,on,change,disabled,...row}:Row&{id?:string;on:boolean;change:()=>void;disabled?:boolean}){
 return <SettingRow {...row}><Switch id={id} label={row.label} checked={on} disabled={disabled} onChange={change}/></SettingRow>
}
export function SettingSegmented<T extends string|number>({options,selected,change,...row}:Row&{
 options:readonly (readonly [T,string])[];selected:T;change:(value:T)=>void
}){
 return <SettingRow {...row}><div role="group" aria-label={row.label} className="settingSegments">
  {options.map(([key,name])=><button type="button" key={key} aria-pressed={selected===key} onClick={()=>change(key)}>{name}</button>)}
 </div></SettingRow>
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
  <button id={'pick-'+field} disabled={busy} onClick={()=>change(false)}><FolderSearch/>{uiText("选择文件夹")}</button>
  <button disabled={busy} onClick={()=>change(true)}><RotateCcw/>{uiText(manual?'恢复自动识别':'重新检测')}</button>
 </SettingRow>
}
