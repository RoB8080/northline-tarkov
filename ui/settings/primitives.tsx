import {useId,useLayoutEffect,useRef,useState,type ReactNode} from 'react'
import {createPortal} from 'react-dom'
import {AppWindow,Keyboard,FolderOpen,Monitor,Map,Info,Activity,FolderSearch,RotateCcw} from 'lucide-react'
import {uiText} from '../i18n'
import {sections,groups,tipPosition,type Section} from './sections'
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
  <div className="settingsFrame">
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
    <h1 id="settings-title">{sections[active][lang]}</h1>
    <p className="settingsSubtitle">{sections[active][lang+2]}</p>
    {children}
   </div>
  </div>
 </main>
}

function Hint({label,text}:{label:string;text:string}){
 const id=useId(),trigger=useRef<HTMLButtonElement>(null),tip=useRef<HTMLSpanElement>(null)
 const [hover,setHover]=useState(false),[focus,setFocus]=useState(false)
 const open=hover||focus
 useLayoutEffect(()=>{
  if(!open)return
  const place=()=>{
   const node=tip.current!,anchor=trigger.current!.getBoundingClientRect()
   const control=trigger.current!.closest('.settingRow')?.querySelector('.settingControls')
   const {left,top}=tipPosition(anchor,node.offsetWidth,node.offsetHeight,innerWidth,innerHeight,control?.getBoundingClientRect().left)
   Object.assign(node.style,{left:left+'px',top:top+'px'})
  }
  const hide=()=>{setHover(false);setFocus(false)}
  const escape=(e:KeyboardEvent)=>{if(e.key==='Escape')hide()}
  place()
  window.addEventListener('resize',place)
  window.addEventListener('scroll',hide,true)
  window.addEventListener('keydown',escape)
  return ()=>{
   window.removeEventListener('resize',place)
   window.removeEventListener('scroll',hide,true)
   window.removeEventListener('keydown',escape)
  }
 },[open,text])
 return <><button type="button" className="settingInfo" ref={trigger} aria-label={label} aria-describedby={open?id:undefined}
  onMouseEnter={()=>setHover(true)} onMouseLeave={()=>setHover(false)} onFocus={()=>setFocus(true)} onBlur={()=>setFocus(false)}><Info size={15}/></button>
  {open&&createPortal(<span role="tooltip" id={id} className="settingTip" ref={tip}>{text}</span>,document.body)}</>
}

type Row={label:string;description?:string;badge?:ReactNode;value?:ReactNode;children?:ReactNode}
export function SettingRow({label,description,badge,value,children}:Row){
 return <div className="settingRow">
  <div className="settingText">
   <div className="settingLabel">{label}{description&&<Hint label={label} text={description}/>}{badge}</div>
   {value!=null&&<div className="settingValue">{value}</div>}
  </div>
  <div className="settingControls">{children}</div>
 </div>
}
export function SettingToggle({id,on,change,disabled,...row}:Row&{id?:string;on:boolean;change:()=>void;disabled?:boolean}){
 return <SettingRow {...row}><button type="button" id={id} role="switch" className="settingSwitch" aria-label={row.label}
  disabled={disabled} aria-checked={on} onClick={change}><span/></button></SettingRow>
}
export function SettingSegmented<T extends string|number>({options,selected,change,...row}:Row&{
 options:readonly (readonly [T,string])[];selected:T;change:(value:T)=>void
}){
 return <SettingRow {...row}><div role="group" aria-label={row.label} className="settingSegments">
  {options.map(([key,name])=><button type="button" key={key} aria-pressed={selected===key} onClick={()=>change(key)}>{name}</button>)}
 </div></SettingRow>
}
export function SettingSelect({selected,change,children,...row}:Row&{selected:string;change:(v:string)=>void}){
 return <SettingRow {...row}><select aria-label={row.label} value={selected} onChange={e=>change(e.target.value)}>{children}</select></SettingRow>
}
export function SettingActionRow({action,run,id,disabled,children,...row}:Row&{action?:ReactNode;run?:()=>void;id?:string;disabled?:boolean}){
 return <SettingRow {...row}>{action&&<button type="button" id={id} disabled={disabled} onClick={run}>{action}</button>}{children}</SettingRow>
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
