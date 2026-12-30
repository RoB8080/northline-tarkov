import {spawnLevel} from './sections'
import {across,levelTag} from './marker-level'
import {openFeedback} from './feedback'
import {names} from './map-names'
import {useLocale} from './Language'
import {panelKey} from './controls'
import {uiText} from './i18n'
import {useState,useLayoutEffect,useRef} from 'react'
import {createRoot} from 'react-dom/client'
import {createPortal} from 'react-dom'
import {MessageSquarePlus,MapPin,Trash2,Pencil,Download,Upload,Copy,X} from 'lucide-react'
import {pick,screenshot,type Board} from './qa-pick'
import {mergePins,tags,imageName,type Pin} from './qa-data'
import type {View} from './MapCanvas'
import {colors,observePins,temporaryPins,setTemporary,type TempPin} from './temp-pins'
import './qa.css'
import {desktop} from './wiki'
const devServer=import.meta.env.DEV&&['127.0.0.1:5179','localhost:5179'].includes(location.host)
type Params={routeSlot:(el:HTMLDivElement|null)=>void;c:HTMLCanvasElement;engine:Board;update:(v:Partial<View>)=>void;tool:HTMLElement}
function photo(a:Pin,op:'get'|'put'|'delete',image?:string){
 return new Promise<string|undefined>((resolve,reject)=>{
  const open=indexedDB.open('northline-pins',1)
  open.onupgradeneeded=()=>open.result.createObjectStore('photos')
  open.onerror=reject
  open.onsuccess=()=>{
   const db=open.result,tx=db.transaction('photos',op==='get'?'readonly':'readwrite')
   const store=tx.objectStore('photos'),key=a.mapId+'/'+a.created
   const req=op==='put'?store.put(image,key):op==='delete'?store.delete(key):store.get(key)
   tx.oncomplete=()=>{db.close();resolve(op==='get'?req.result:undefined)}
   tx.onabort=()=>{db.close();reject()}
  }
 })
}
export function mount(c:HTMLCanvasElement,engine:Board,routeSlot:Params['routeSlot'],update:Params['update']){
 const el=document.createElement('div'),tool=c.parentElement!.querySelector<HTMLElement>('.pinSlot')!
 el.className='qa-host';c.parentElement!.append(el)
 const root=createRoot(el)
 root.render(<Panel {...{c,engine,tool,update,routeSlot}}/>)
 return ()=>{engine.qa.onFrame=()=>{};queueMicrotask(()=>{root.unmount();el.remove()})}
}
function Panel({c,engine,tool,update,routeSlot}:Params){
 const en=useLocale()==='en'
 const core=desktop()
 const [local,enable]=useState(!core&&devServer)
 useLayoutEffect(()=>{
  if(!core)return
  let alive=true
  void core.invoke<boolean>('qa_enabled',{}).then(on=>{if(alive)enable(on)}).catch(()=>{})
  return ()=>{alive=false}
 },[core])
 const pinLabel=en?'Pins':'标记'
 const {qa}=engine,mapId=qa.data.key,key='northline.annotations.'+mapId
 const [temporary,switchTab]=useState(false)
 const [temps,tempRows]=useState(()=>temporaryPins(mapId))
 const [saved,setRows]=useState<Pin[]>(()=>{try{return JSON.parse(localStorage.getItem(key)||'[]')}catch{return []}})
 const rows=temporary?temps:saved
 const [open,toggle]=useState(false),[draft,edit]=useState<Pin>(),[confirm,clear]=useState(false)
 const [color,tint]=useState<TempPin['color']>(colors[0])
 const [msg,notice]=useState(''),[path,setPath]=useState(''),[busy,wait]=useState(false)
 const file=useRef<HTMLInputElement>(null),pins=useRef<HTMLDivElement>(null),image=useRef(''),clock=useRef(0)
 useLayoutEffect(()=>observePins(()=>{tempRows(temporaryPins(mapId));if(temporary)edit(undefined)}),[mapId,temporary])
 useLayoutEffect(()=>{
  const start=(e:Event)=>{
   const a=(e as CustomEvent<TempPin>).detail
   if(a.mapId!==mapId)return
   toggle(true);switchTab(true);tint(a.color);edit(a)
  }
  window.addEventListener('northline:edit-pin',start)
  return ()=>window.removeEventListener('northline:edit-pin',start)
 },[mapId])
 const [focus,select]=useState(0)
 function toast(t:string){notice(t);clearTimeout(clock.current);clock.current=window.setTimeout(()=>notice(''),5000)}
 function store(next:Pin[]){
  if(temporary){
   const pins=next as TempPin[]
   setTemporary(mapId,pins);tempRows(pins);clear(false);return true
  }
  try{localStorage.setItem(key,JSON.stringify(next))}catch{toast('存储空间不足，请先导出');return false}
  setRows(next);setPath('');clear(false);return true
 }
 function close(){toggle(false);edit(undefined);clear(false)}
 // The annotations UI has its own React root. Preserve drafts when another panel takes focus.
 useLayoutEffect(()=>{
  if(!open)return
  window.dispatchEvent(new Event('northline-open-pins'))
  const suspend=()=>toggle(false)
  window.addEventListener('northline-open-dock',suspend)
  return ()=>window.removeEventListener('northline-open-dock',suspend)
 },[open])
 function jump(a:Pin){
  const {x,z,pitch,yaw,range}=a.camera.view
  update({x,z,pitch,yaw,range,mode:a.cut.mode,floor:a.cut.override,follow:false,replayCuts:a.cut.sections?.slice()})
  select(a.id)
 }
 function remove(items:Pin[]){
  if(store(rows.filter(a=>!items.includes(a)))&&!temporary)for(const a of items)void photo(a,'delete').catch(()=>{})
 }
 async function save(){
  if(!draft||busy)return
  const newPin=!rows.some(r=>r.id===draft.id)
  wait(true)
  try{
   if(temporary){
    const pin={...draft,color,tag:['战术点','物资点','钥匙','危险区'][colors.indexOf(color)]}
    store(newPin?[...temps,pin]:temps.map(p=>p.id===pin.id?pin:p))
    edit(undefined);select(pin.id);return
   }
   if(newPin&&local&&image.current)await photo(draft,'put',image.current)
   if(store(newPin?[...rows,draft]:rows.map(a=>a.id===draft.id?draft:a))){
    edit(undefined);select(draft.id);localStorage.setItem('northline.pin.tag',draft.tag)
   }
  }catch{toast('本地保存失败，请检查可用空间')}finally{wait(false)}
 }
 useLayoutEffect(()=>{
  function keys(e:KeyboardEvent){
   if(!c.offsetWidth||busy)return
   if(tool.dataset.reserved!=='true'&&e.altKey&&e.code==='KeyM'&&!e.repeat){
    e.preventDefault();if(open)close();else toggle(true)
   }else if(open&&!c.parentElement?.querySelector('#map-guide:not([inert])')&&panelKey(e,e.target instanceof HTMLElement?e.target:document.activeElement as HTMLElement|null)==='close'){
    e.preventDefault();e.stopPropagation()
    if(draft)edit(undefined);else if(confirm)clear(false);else close()
   }
  }
  const down=(e:PointerEvent)=>{
   if(!open||e.button!==0||!e.shiftKey)return
   e.preventDefault();e.stopImmediatePropagation()
   if(draft||busy)return
   const rect=c.getBoundingClientRect(),u=(e.clientX-rect.left)/rect.width,v=(e.clientY-rect.top)/rect.height
   const hit=pick(engine,u,v)
   if(!hit){toast('未命中地图');return}
   const id=rows.reduce((n,r)=>Math.max(n,r.id),0)+1
   if(local&&!temporary){qa.capture();image.current=screenshot(c,u,v)}
   const tag=localStorage.getItem('northline.pin.tag')||''
   clear(false);notice('');edit({...hit,id,image:imageName(id),note:'',created:new Date().toISOString(),tag:temporary?'战术点':tags.includes(tag)?tag:'地图纠错'})
  }
  const click=(e:MouseEvent)=>{if(open&&(e.shiftKey||draft))e.stopImmediatePropagation()}
  window.addEventListener('keydown',keys,true);c.addEventListener('pointerdown',down,true);c.addEventListener('click',click,true)
  return ()=>{window.removeEventListener('keydown',keys,true);c.removeEventListener('pointerdown',down,true);c.removeEventListener('click',click,true)}
 },[open,rows,draft,confirm,busy,local,temporary])
 const shown:(Pin&{color?:string})[]=[
  ...temps.filter(p=>!temporary||p.id!==draft?.id),
  ...(temporary&&draft?[{...draft,color}]:[]),
  ...(open&&!temporary?(draft?[...saved.filter(p=>p.id!==draft.id),draft]:saved):[])
 ]
 useLayoutEffect(()=>{
  const positions=shown.map(a=>spawnLevel(engine.sites,a.world))
  qa.onFrame=()=>{
   if(!pins.current)return
   shown.forEach(({scene:s},i)=>{
    const el=pins.current!.children[i] as HTMLElement
    const [x,y]=engine.project(-s.x,s.y,s.z)
    const pos=positions[i],f=qa.frame
    const ghost=across(pos,f?.cuts,f?.mode==='A'?f.floor:undefined)
    const tag=ghost?engine.sites.find(b=>b.id===pos.bid)?.levels.find(l=>l.ordinal===pos.floor)?.label??levelTag(pos.floor):''
    if(el.dataset.level!==tag){
     el.dataset.level=tag
     el.title=uiText(shown[i].tag)+' '+shown[i].note+(tag?(en?' / Click to view ':' / 点击切换至 ')+tag:'')
    }
    el.style.transform='translate('+x+'px,'+y+'px) translate(-50%,-100%)'
   })
  }
  qa.onFrame()
  return ()=>{qa.onFrame=()=>{}}
 },[shown,open])
 const payload={version:1,mapId,annotations:rows}
 function failed(){
  toast(en?'Save failed. Check folder permissions and file size.':'保存失败，请检查目录权限与文件大小')
 }
 async function download(){
  wait(true);setPath('')
  try{
   if(core){
    setPath(await core.invoke<string>('export_pins',{agent:false,data:payload}))
    return
   }
   const link=document.createElement('a')
   link.href=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}))
   link.download='northline-qa-'+mapId+'-'+Date.now()+'.json'
   document.body.append(link);link.click();link.remove()
   setTimeout(()=>URL.revokeObjectURL(link.href),30000)
   toast(en?'Download requested':'已发起下载')
  }catch{failed()}finally{wait(false)}
 }
 async function copyPath(){
  try{await navigator.clipboard.writeText(path);toast(en?'Path copied':'路径已复制')}
  catch{
   const text=document.querySelector('.qa-box output code')
   if(text)window.getSelection()?.selectAllChildren(text)
   toast(en?'Press Ctrl+C to copy':'按 Ctrl+C 复制路径')
  }
 }
 // Imported JSON intentionally omits screenshots. Redraw a clean frame at
 // the saved pose when an original is unavailable on this device.
 function recapture(a:Pin){
  const restore=qa.restore
  try{
   engine.draw({view:a.camera.view,mode:a.cut.mode,cuts:new Map(a.cut.sections),floor:a.floor,override:a.cut.override,
    bid:a.cut.bid>0&&(engine.native?engine.sites.some(b=>b.id===a.cut.bid):a.cut.bid<=qa.footprints.length)?a.cut.bid:0,radius:23,player:null,
    nav:null,trail:[],active:new Set()},0)
   const [x,y]=engine.project(-a.scene.x,a.scene.y,a.scene.z)
   if(x<0||y<0||x>engine.size.x||y>engine.size.y)throw Error()
   return screenshot(c,x/engine.size.x,y/engine.size.y)
  }finally{restore()}
 }
 async function send(){
  wait(true);setPath('')
  try{
   const images=await Promise.all(rows.map(a=>photo(a,'get')))
   const annotations=rows.map((a,i)=>{
    const captured=!!images[i]
    if(!captured)images[i]=recapture(a)
    return {...a,screenshotSource:captured?'original':'replayed'}
   })
   const data={...payload,annotations,images}
   if(core){
    setPath(await core.invoke<string>('export_pins',{agent:true,data}))
   }else if(import.meta.env.DEV&&devServer){
    const r=await fetch('/__dev/qa-annotations',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
    if(!r.ok)throw Error()
    setPath((await r.json()).path)
   }
  }catch{failed()}finally{wait(false)}
 }
 return <>
 {createPortal(<button className="qa-toggle" title={pinLabel} aria-label={pinLabel} aria-pressed={open} onClick={()=>open?close():toggle(true)}><MapPin/>{en?'Pins':'标点'}</button>,tool)}
 <div className="qa-pins" ref={pins}>{shown.map(a=><button data-temporary={a.color?a.id:undefined} onContextMenu={e=>e.preventDefault()} onPointerDown={e=>{
   if(e.button!==2||!a.color||draft)return
   // Capture on the original button. Moving capture to another element can
   // send a small-drift pointerup back to the label in Chromium.
   e.currentTarget.setPointerCapture(e.pointerId)
   c.dispatchEvent(new PointerEvent('pointerdown',e.nativeEvent))
  }} onPointerMove={e=>{
   if(a.color&&e.buttons===2&&!draft)c.dispatchEvent(new PointerEvent('pointermove',e.nativeEvent))
  }} onPointerUp={e=>{
   if(a.color&&e.button===2&&!draft)c.dispatchEvent(new PointerEvent('pointerup',e.nativeEvent))
  }} onPointerCancel={e=>{
   if(a.color)c.dispatchEvent(new PointerEvent('pointercancel',e.nativeEvent))
  }} key={(a.color?'t':'p')+a.id} style={a.color?{backgroundColor:a.color,color:'#141618',borderColor:'#141618'}:undefined} title={uiText(a.tag)+' '+a.note} onClick={()=>{if(draft)return
  const pos=spawnLevel(engine.sites,a.world),f=qa.frame
  if(pos.bid&&across(pos,f?.cuts,f?.mode==='A'?f.floor:undefined)){
   update({x:a.world.x,z:a.world.z,range:54,mode:'D',floor:0,follow:false,replayCuts:[[pos.bid,pos.floor]],door:undefined});return
  }
  if(!pos.bid&&[...f?.cuts?.values()??[]].some(n=>n<0))update({mode:'D',floor:0,exterior:performance.now(),replayCuts:undefined,follow:false})
  if(a.color){toggle(true);switchTab(true);tint(a.color as TempPin['color']);edit(a)}else jump(a)}} aria-current={a.id===(draft?.id??focus)}><span>#{a.id}</span></button>)}</div>
 {open&&<>
 <section data-drawer="map-tools" className="qa-box" onKeyDown={e=>e.stopPropagation()}>
 <div className="qa-line"><b>{temporary?(en?'Temporary pins':'临时标点'):uiText("地图标记")}</b><small>{uiText(names[mapId]??mapId)}　/　{rows.length}</small><button aria-label={uiText("关闭标记")} onClick={close}><X/></button></div>
 <div className="routeSlot" ref={routeSlot}/>
 {!draft&&<div className="qa-actions pinModes">{[false,true].map(t=><button key={String(t)} disabled={busy} aria-pressed={temporary===t} onClick={()=>{switchTab(t);clear(false);notice('');setPath('')}}>{t?(en?'Temporary':'临时标点'):(en?'Saved pins':'常驻标记')}</button>)}</div>}
 {draft?<form onSubmit={e=>{e.preventDefault();void save()}}>
 <div className="qa-pos">#{draft.id}　{!temporary&&draft.kind}　{[draft.world.x,draft.world.y,draft.world.z].map(n=>n.toFixed(2)).join(' / ')}</div>
 {temporary?<div className="pinColors">{colors.map((value,i)=><button type="button" key={value} title={(en?['Normal','Loot','Key','Combat']:['常规','舔包','钥匙','交火'])[i]} aria-label={(en?['Normal','Loot','Key','Combat']:['常规','舔包','钥匙','交火'])[i]} style={{backgroundColor:value}} aria-pressed={color===value} onClick={()=>tint(value)}/>)}</div>:<div className="qa-tags">{tags.map(tag=><button key={tag} type="button" aria-pressed={tag===draft.tag} onClick={()=>edit({...draft,tag})}>{uiText(tag)}</button>)}</div>}
 <input autoFocus onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();void save()}}} placeholder={uiText("备注")} maxLength={240} value={draft.note} onChange={e=>edit({...draft,note:e.target.value})}/>
 <div className={temporary?'qa-actions pinReportActions':'qa-actions'}>{temporary&&<button type="button" className="reportSpot" onClick={()=>openFeedback(draft)}>{en?'Report spot':'反馈此点位'}</button>}<button type="button" onClick={()=>edit(undefined)}>{uiText("取消")}</button><button className="qa-gold" disabled={busy}>{temporary?(en?'Save pin':'保存标点'):uiText('保存标记')}</button></div>
 </form>:<>
 <div className="qa-helper"><kbd>Shift</kbd> {uiText("+ 左键添加")}{rows.length>0&&<button disabled={busy} onClick={()=>temporary||confirm?remove(rows):clear(true)}>{uiText(confirm?'确认清空':'清空')}</button>}</div>
 <div className="qa-list">{rows.map(a=><div className="qa-row" style={temporary?{'--pin':(a as TempPin).color} as React.CSSProperties:undefined} key={a.id} aria-current={focus===a.id}>
 <button title={uiText("返回标记机位")} onClick={()=>jump(a)}><b>#{a.id}</b><span>{temporary?(a.note.trim()||uiText(a.tag)):<>{uiText(a.tag)}<small>{a.note||a.layer}</small></>}</span></button>
 {temporary&&<button className="reportPin" aria-label={en?'Report spot':'反馈此点位'} title={en?'Report spot':'反馈此点位'} onClick={()=>openFeedback(a)}><MessageSquarePlus/></button>}
 <button title={uiText("编辑备注")} disabled={busy} onClick={()=>{clear(false);if(temporary)tint((a as TempPin).color);edit(a)}}><Pencil/></button>
 <button title={uiText("删除标记")} disabled={busy} onClick={()=>remove([a])}><Trash2/></button></div>)}</div>
 {!temporary&&<>
 <div className="qa-actions">
 <input ref={file} type="file" hidden accept=".json" onChange={async e=>{
  const f=e.target.files?.[0];e.target.value=''
  if(!f)return
  try{
   if(f.size>3000000)throw Error('标记文件过大')
   const next=mergePins(rows,await f.text(),mapId)
   if(store(next))toast('已导入 '+(next.length-rows.length)+' 条')
  }catch(e){toast(e instanceof SyntaxError?'JSON 格式错误':(e as Error).message)}
 }}/>
 <button disabled={busy} onClick={()=>file.current?.click()}><Upload/>{uiText("导入 JSON")}</button>
 <button disabled={busy||!rows.length} onClick={download}><Download/>{uiText("导出 JSON")}</button>
 </div>
 {(local||path)&&<div className="qa-actions">
 {local&&<button className="qa-gold" disabled={busy||!rows.length} onClick={send}>{en?'Save to Agent':'保存给 Agent'}</button>}
 {path&&<button onClick={copyPath}><Copy/>{en?'Copy path':'复制路径'}</button>}
 </div>}
 {path&&<output>{en?'Saved':'已保存'}<code>{path}</code></output>}</>}
 </>}
 {msg&&<output>{uiText(msg)}</output>}
 </section></>}
 </>
}
