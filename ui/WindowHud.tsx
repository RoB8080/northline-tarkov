import {SettingRow,SettingActionRow,SettingToggle,SettingSelect} from './settings/primitives'
import {keyConflict} from './settings/sections'
import {useLocale} from './Language'
import {uiText} from './i18n'
import {floating} from './mirror'
import {freshness,recordKey,keyLabel,clampRange,type Radar} from './radar'
import {useEffect,useLayoutEffect,useState,type MouseEvent} from 'react'
import {GripHorizontal,LockKeyhole,EyeOff,X} from 'lucide-react'
import {Button} from './components/ui/button'
import './overlay.css'

type Mode='normal'|'mini'|'edit'|'hidden'
type Config=Radar&{enabled:boolean;automatic:boolean;monitor:string;opacity:[number,number];keys:[string,string,string,string];screenshot:string}
type State=Config&{mode:Mode;shown?:boolean;error?:string;captured?:string}
type Core={invoke:<T>(cmd:string,args?:object)=>Promise<T>;Channel?:new()=>{onmessage:(value:State)=>void}}
const keyActions=['显示或隐藏小地图','锁定或解锁小地图','放大小地图','缩小小地图']
const defaults:Config={enabled:false,automatic:true,monitor:'',keys:['Alt+M','Alt+L','Alt+Equal','Alt+Minus'],opacity:[82,94],screenshot:'PrintScreen',camera:'north',dock:'left',zoom:150,cut:'C'}
export function useOverlay(core?:Core){
 const [state,set]=useState<State>(()=>{
  const saved=core?{}:JSON.parse(localStorage.getItem('northline.radar')||'{}')
  if(saved.keys?.length===5)saved.keys=saved.keys.slice(1)
  return {...defaults,...saved,mode:floating?'mini':'normal'}
 })
 const [message,note]=useState('')
 const mini=state.mode==='mini'||state.mode==='edit'
 useEffect(()=>{
  if(!core?.Channel)return
  let alive=true
  const receive=(v:State)=>{if(!alive)return
   if(v.captured){window.dispatchEvent(new CustomEvent('hud-capture',{detail:v.captured}));return}
   set({...defaults,...v,mode:floating?v.mode==='hidden'?'mini':v.mode:'normal'});note('')}
  const channel=new core.Channel()
  channel.onmessage=receive
  void core.invoke<State>('overlay_connect',{channel}).then(receive).catch(e=>note(String(e)))
  return ()=>{alive=false}
 },[core])
 useLayoutEffect(()=>{
  document.body.dataset.hud=state.mode
  if(mini||state.mode==='hidden'){
   document.querySelectorAll('dialog[open]').forEach(el=>(el as HTMLDialogElement).close())
   if(document.activeElement instanceof HTMLElement)document.activeElement.blur()
  }
  return ()=>{delete document.body.dataset.hud}
 },[state.mode,mini])
 function mode(action:string){
  if(state.error&&action!=='normal'){
   document.getElementById('settings-tab')?.click()
   return
  }
  if(!core){
   const next={...state,enabled:action==='mini'}
   localStorage.setItem('northline.radar',JSON.stringify(next));set(next);return
  }
  void core?.invoke('overlay_mode',{action}).catch(e=>note(String(e)))
 }
 function drag(e:MouseEvent,edge='move'){
  if(e.button!==0)return
  e.preventDefault()
  void core?.invoke('overlay_drag',{edge}).catch(e=>note(String(e)))
 }
 function record(active:boolean){void core?.invoke("overlay_record",{active}).catch(e=>note(String(e)))}
 async function save(config:Config,snap=false){
  const chords=config.keys.filter(Boolean)
  const dupe=chords.findIndex((key,i)=>chords.findIndex(k=>k.toLowerCase()===key.toLowerCase())!==i)
  if(dupe!==-1)throw Error(keyLabel(chords[dupe])+' 快捷键重复')
  if(!core){localStorage.setItem('northline.radar',JSON.stringify(config));set({...config,mode:'normal'});return}
  await core.invoke('overlay_config',{...config,screenshot:'',snap})
 }
 return {state,mini,mode,drag,save,record,message,note}
}
export type Hud=ReturnType<typeof useOverlay>

export function FloatingControls({hud,capturedAt}:{hud:Hud;capturedAt?:number}){
 const {state,mode,drag,save,note}=hud
 const [value,change]=useState(state.opacity[0])
 useEffect(()=>change(state.opacity[0]),[state.opacity])
 const commit=()=>void save({...state,opacity:[value,state.opacity[1]]}).catch(e=>note(String(e)))
 return <>
 {hud.mini&&<Freshness capturedAt={capturedAt}/>}
 {state.mode==='edit'&&<div className="miniTools">
  <button className="grip" title={uiText("拖动迷你窗")} onMouseDown={dragMove}><GripHorizontal/></button>
  {[-1,1].map(dir=><button key={dir} title={uiText(dir<0?'放大小地图':'缩小小地图')} onClick={()=>void save({...state,zoom:clampRange(state.zoom*(dir<0?.8:1.25))}).catch(e=>note(String(e)))}>{dir<0?'＋':'−'}</button>)}
  <input aria-label={uiText("迷你窗透明度")} type="range" min="45" max="100" value={value}
   onChange={e=>change(Number(e.target.value))} onPointerUp={commit} onKeyUp={commit}/>
  <small>{uiText(value)}%</small>
  <button title={uiText("锁定穿透")} onClick={()=>mode('lock')}><LockKeyhole/></button>
  <button title={uiText("隐藏小地图")} onClick={()=>mode('normal')}><EyeOff/></button>
 </div>}
 {(state.mode==='edit')&&['n','e','s','w','ne','se','sw','nw'].map(edge=>
  <div key={edge} className={'hudEdge edge-'+edge} onMouseDown={e=>drag(e,edge)}/>)}
 {hud.message&&<button className="hudAlert" role="alert" onClick={()=>note('')}>{uiText(hud.message)}</button>}
 </>
 function dragMove(e:MouseEvent){drag(e)}
}
function Freshness({capturedAt}:{capturedAt?:number}){
 const [now,tick]=useState(Date.now)
 useEffect(()=>{
  if(!capturedAt)return
  tick(Date.now())
  const id=setInterval(()=>tick(Date.now()),1000)
  return ()=>clearInterval(id)
 },[capturedAt])
 const {label,tone}=freshness(capturedAt,now)
 return <span className={'freshness '+tone}>{uiText(label)}</span>
}

export function OverlaySettings({hud,section,monitors=[]}:{hud:Hud;section:'controls'|'keys'|'minimap';monitors?:{id:string;width:number;height:number}[]}){
 const en=useLocale()==='en'

 const {state,save,record}=hud
 const [armed,arm]=useState<number|null>(null)
 const [feedback,show]=useState('')
 const [conflict,mark]=useState<number|null>(null)
 const [draft,set]=useState<Config>(state)
 useEffect(()=>set(state),[state])
 function commit(next:Config,snap=false){
  set(next);mark(null)
  void save(next,snap).then(()=>show('')).catch(e=>{mark(armed);set(state);show(e instanceof Error?e.message:String(e))})
 }
 useEffect(()=>{
  if(armed===null)return
  const index=armed
  let done=false
  const stop=()=>{done=true;arm(null)}
  const take=(value:string)=>{
   if(!value||done)return
   stop()
   if(!value.includes('+')){mark(index);show(en?'Include Ctrl, Alt, Shift or Win.':'请加上 Ctrl、Alt、Shift 或 Win，以免占用单键');return}
   const other=keyConflict(draft.keys,index,value)
   if(other!==-1){mark(index);show(keyLabel(value)+(en?' is assigned to '+uiText(keyActions[other]):' 已绑定「'+keyActions[other]+'」'));return}
   const keys:Config['keys']=[...draft.keys]
   keys[index]=value
   commit({...draft,keys})
  }
  const key=(e:KeyboardEvent)=>{
   e.preventDefault();e.stopImmediatePropagation()
   if(e.code==='Escape'){stop();return}
   if(!e.repeat)take(recordKey(e))
  }
  const up=(e:KeyboardEvent)=>{if(e.code==='PrintScreen'||e.key==='PrintScreen')key(e)}
  const capture=(e:Event)=>take((e as CustomEvent<string>).detail)
  record(true)
  const id=setTimeout(stop,12000)
  window.addEventListener('keydown',key,true)
  window.addEventListener('keyup',up,true)
  window.addEventListener('hud-capture',capture)
  window.addEventListener('blur',stop)
  return ()=>{
   record(false);clearTimeout(id)
   window.removeEventListener('keydown',key,true)
   window.removeEventListener('keyup',up,true)
   window.removeEventListener('hud-capture',capture)
   window.removeEventListener('blur',stop)
  }
 },[armed,state])
 function clear(index:number){
  arm(null);show('')
  const keys:Config['keys']=[...draft.keys]
  keys[index]=''
  commit({...draft,keys})
 }
 if(section==='controls')return <section className="hudOptions radarOptions"><h2>{en?'Enable':'启用'} <Button id="radar-switch" aria-expanded={state.enabled} aria-label={uiText("小地图独立窗")} aria-pressed={state.enabled} onClick={()=>hud.mode(state.enabled?'off':'mini')}>{uiText(state.enabled?'已开启':'已关闭')}<i/></Button></h2>
  <div>{uiText("朝向")}<select aria-label={uiText("小地图朝向")} value={draft.camera} onChange={e=>commit({...draft,camera:e.target.value as Radar['camera']})}>
    <option value="north">{uiText("指北固定")}</option><option value="heading">{uiText("随视角")}</option>
  </select></div>
  <div>{uiText("贴边停靠")}<span>{(['left','center','right'] as const).map((dock,i)=><Button key={dock} aria-pressed={draft.dock===dock} onClick={()=>commit({...draft,dock},true)}>{uiText(['左上','中上','右上'][i])}</Button>)}</span></div>
  <div>{uiText("楼层剖切")}<span>{(['B','C'] as const).map((cut,i)=><Button key={cut} aria-pressed={draft.cut===cut} onClick={()=>commit({...draft,cut})}>{uiText(['透视圈','当前楼栋'][i])}</Button>)}</span></div>
  <label>{en?'Zoom':'缩放'}<input type="range" min="40" max="800" value={840-draft.zoom} onChange={e=>set({...draft,zoom:840-Number(e.target.value)})} onPointerUp={()=>commit(draft)} onKeyUp={()=>commit(draft)}/><b>{draft.zoom} m</b></label>
  <label>{en?'Opacity':'透明度'}
   <input type="range" min="45" max="100" value={draft.opacity[0]} onChange={e=>{
    const opacity:Config['opacity']=[...draft.opacity];opacity[0]=Number(e.target.value);set({...draft,opacity})
   }} onPointerUp={()=>commit(draft)} onKeyUp={()=>commit(draft)}/><b>{draft.opacity[0]}%</b></label>
  {feedback&&<p role="status">{feedback}</p>}</section>
 if(section==='minimap')return <>
  <SettingSelect label={uiText("目标显示器")} selected={state.monitor} change={monitor=>commit({...draft,monitor},true)}>
   <option value="">{uiText("自动探测塔科夫所在屏幕")}</option>
   {state.monitor&&!monitors.some(m=>m.id===state.monitor)&&<option disabled value={state.monitor}>{uiText("显示器离线，自动定位")}</option>}
   {monitors.map((m,i)=><option key={m.id} value={m.id}>{uiText("显示器")} {i+1}　{m.width} × {m.height}</option>)}
  </SettingSelect>
  <SettingToggle label={uiText("战局前台自动显隐")} id="auto-radar" on={state.automatic} change={()=>commit({...draft,automatic:!state.automatic})}/>
  {feedback&&<p role="alert">{feedback}</p>}
 </>
 return <>
  <h3>{uiText("小地图独立窗")}</h3>
  {keyActions.map((label,i)=>{
   const value=draft.keys[i]
   return <SettingRow key={label} label={uiText(label)}>
    <button aria-label={uiText('录制'+label)} data-record={i} aria-invalid={conflict===i} aria-pressed={armed===i} onClick={()=>{mark(null);show('');arm(armed===i?null:i)}}>{uiText(armed===i?'请按键…':keyLabel(value)||'未绑定')}</button>
    <button data-clear={i} disabled={!value} aria-label={uiText('清除'+label)} title={uiText("清除绑定")} onClick={()=>clear(i)}><X size={15}/></button>
   </SettingRow>
  })}
  <SettingActionRow label={en?'Minimap shortcuts':'小地图快捷键'} id="hud-reset" action={uiText("恢复默认键位")} run={()=>{arm(null);commit({...draft,keys:defaults.keys})}}/>
  {(feedback||state.error)&&<p role="alert">{feedback||state.error}</p>}
  <h3>{en?'Built-in shortcuts':'内置快捷键'}</h3>
  {[
   [en?'Show or hide map controls':'显示或隐藏地图工具栏','H'],
   [en?'Search map loot':'搜索地图物资','Ctrl + K'],
   [en?'Performance HUD (Developer Mode)':'性能监视浮层（开发者模式）','Ctrl + Shift + P'],
   [en?'Search the item list':'搜索物品列表','/']
  ].map(([label,key])=><SettingRow key={key} label={label}><kbd>{key}</kbd></SettingRow>)}
 </>
}
