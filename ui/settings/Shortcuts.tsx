import {useEffect,useRef,useState} from 'react'
import {shell} from '../platform'
import {Button} from '../components/ui/button'
import {Checkbox} from '../components/ui/checkbox'
import {SettingRow} from './primitives'
import './shortcuts.css'

const locations=['desktop','programs'] as const
type Location=typeof locations[number]
type State='created'|'missing'|'moved'|'occupied'|'unavailable'
const labels={
 desktop:['桌面快捷方式','Desktop shortcut'],
 programs:['开始菜单（支持 Windows 搜索）','Start menu (Windows Search)'],
 missing:['未创建','Not created'],created:['已创建','Created'],moved:['路径已变更','Path changed'],
 occupied:['同名文件已占用','Name in use'],unavailable:['无法读取','Unavailable']
}
export function changeShortcut(location:Location,change:'save'|'remove'){
 return shell!.core.invoke<State>('shortcut_change',{location,change})
}

export function ShortcutSettings({en}:{en:boolean}){
 const [states,set]=useState<State[]>([])
 const [busy,wait]=useState<Location>()
 const [error,fail]=useState(false)
 const request=useRef(0)
 const lang=Number(en)
 useEffect(()=>{
  async function refresh(){
   const n=++request.current
   const values=await shell!.core.invoke<State[]>('shortcut_status').catch(()=>['unavailable','unavailable'] as State[])
   if(n===request.current)set(values)
  }
  void refresh()
  window.addEventListener('focus',refresh)
  return ()=>{request.current++; window.removeEventListener('focus',refresh)}
 },[])
 async function update(where:Location,action:'save'|'remove'){
  wait(where);fail(false)
  request.current++
  try{
   const result=await changeShortcut(where,action)
   request.current++
   set(old=>old.map((v,i)=>locations[i]===where?result:v))
  }catch{fail(true)}
  finally{wait(undefined)}
 }
 return <div className="shortcutPanel" role="group" aria-labelledby="shortcuts-title">
  <h3 id="shortcuts-title">{en?'Shortcuts':'快捷方式'}</h3>
  {locations.map((key,i)=>{
   const state=states[i]
   return <SettingRow key={key} label={labels[key][lang]} badge={<span role="status" className="settingBadge" data-state={state} data-ready={state==='created'||undefined}>
    {busy===key?'…':state?labels[state][lang]:'…'}
   </span>}>
    {(state==='missing'||state==='moved')&&<Button variant="secondary" disabled={!!busy} onClick={()=>update(key,'save')}>
     {state==='missing'?(en?'Create':'创建'):(en?'Update':'更新')}
    </Button>}
    {(state==='created'||state==='moved')&&<Button variant="ghost" disabled={!!busy} onClick={()=>update(key,'remove')}>{en?'Remove':'移除'}</Button>}
   </SettingRow>
  })}
  {error&&<p role="alert">{en?'Shortcut change failed. Check folder permissions.':'快捷方式操作失败，请检查目录权限。'}</p>}
 </div>
}

export function ShortcutChoices({en,selected,toggle,busy}:{en:boolean;selected:Location[];toggle:(value:Location[])=>void;busy:boolean}){
 return <fieldset className="shortcutChoices">
  <legend>{en?'Create shortcuts (optional)':'创建快捷方式（可选）'}</legend>
  {locations.map(key=><label key={key}>
   <Checkbox label={labels[key][Number(en)]} checked={selected.includes(key)} disabled={busy}
    onChange={on=>toggle(on?[...selected,key]:selected.filter(k=>k!==key))}/>
   {labels[key][Number(en)]}
  </label>)}
 </fieldset>
}
