import {Field,Textarea} from './components/ui/field'
import {useLayer} from './components/ui/layers'
import {Checkbox} from './components/ui/checkbox'
import {useEffect,useRef,useState} from 'react'
import {Dialog} from '@base-ui/react/dialog'
import {Camera,CheckCircle2,ChevronDown,Copy,ExternalLink,LoaderCircle,MessageSquarePlus,X} from 'lucide-react'
import {capture,scene,position,openFeedback,redact,markdown,textSize,submit,type FeedbackCore,type Category,type Shot,type Context,type Receipt,type Ticket} from './feedback'
import type {Pin} from './qa-data'
import {modeName,type Game} from './profile'
import './feedback.css'
declare const __APP_VERSION__:string,__ISSUES__:string,__FEEDBACK__:string
const categories=['map','bug','feature','other'] as const
type Draft={category:Category;title:string;description:string;contact:string;withInfo:boolean;withShot:boolean;image?:Shot;linked:boolean;ctx:Context;prefix:string}
type Props={core?:FeedbackCore;en:boolean;game:Game;map:string;name:string;visible:boolean;issue?:string}
function source(){
 if(import.meta.env.DEV&&location.hostname==='127.0.0.1'&&sessionStorage.getItem('northline.feedback.mock')==='1')return '/__feedback-test'
 return __FEEDBACK__
}
export function Feedback({core,en,game,map,name,visible,issue}:Props){
 const t=(z:string,e:string)=>en?e:z
 const modal=useRef<HTMLDivElement>(null),opener=useRef<HTMLElement|null>(null)
 const thumb=useRef<HTMLButtonElement>(null),previewClose=useRef<HTMLButtonElement>(null)
 const [zoomed,setZoomed]=useState(false)
 const saved=useRef(new Map<string,Draft>()),key=useRef(''),lock=useRef(false)
 const [draft,set]=useState<Draft>(),[busy,wait]=useState(false),[error,fail]=useState(0),[result,finish]=useState<Receipt>()
 const [expand,toggle]=useState(false),[copied,flash]=useState(''),[alert,warn]=useState(''),[configured,enable]=useState(!core&&!!source())
 const [showing,setShowing]=useState(false)
 // The HUD can dismiss both layers even if a submission is still in flight.
 useLayer(showing,dismiss)
 useLayer(zoomed,()=>setZoomed(false))
 function restoreFocus(){
  if(['mini','edit','hidden'].includes(document.body.dataset.hud??''))return false
  const el=opener.current
  return el?.isConnected&&el.getClientRects().length&&!el.closest('[inert],[hidden]')?el:document.getElementById('feedback-open')
 }
 const last=useRef('')
 useEffect(()=>{
  if(core)void core.invoke<boolean>('feedback_enabled').then(enable).catch(()=>enable(false))
  const runtime=()=>{last.current='runtime'}
  const webgl=()=>{last.current='webgl'}
  window.addEventListener('error',runtime)
  document.addEventListener('webglcontextlost',webgl,true)
  return ()=>{window.removeEventListener('error',runtime);document.removeEventListener('webglcontextlost',webgl,true)}
 },[core])
 useEffect(()=>{
  const open=(event:Event)=>{
   if(showing||lock.current)return
   opener.current=document.activeElement instanceof HTMLElement&&document.activeElement!==document.body?document.activeElement:null
   const pin=(event as CustomEvent<Pin>).detail
   const id=pin?pin.mapId+'/'+pin.created+'/'+pin.id:'general'
   key.current=id
   const board=visible?scene():undefined
   const ctx:Context={version:__APP_VERSION__,system:/Win/.test(navigator.platform)?'Windows':/Mac/.test(navigator.platform)?'macOS':/Linux/.test(navigator.platform)?'Linux':'Web',
    language:en?'en':'zh-CN',mode:game,map,...position(pin,board)}
   const code=['read','decode','assemble','upload','network','hash','disk','offline','version'].includes(issue||'')?issue:last.current
   if(code)ctx.error=code
   const prefix=pin?'['+name+' '+ctx.floor+'] ':''
   const note=redact(pin?.note.trim()||'').replace(/[\r\n]+/g,' ')
   const d:Draft=saved.current.get(id)??{category:pin?'map':'bug',title:(prefix+note).slice(0,140),description:note,contact:'',linked:!!pin,withInfo:true,withShot:false,prefix,ctx}
   if(!pin&&!d.image)d.ctx=ctx
   warn('');fallback('')
   if(pin&&board&&!saved.current.has(id)){
    try{d.image=capture(board);d.withShot=true}catch{warn(t('画面暂不可用，请重拍','View unavailable. Try again.'))}
   }
   if(!core)enable(!!source())
   set(d);finish(undefined);toggle(false);fail(0);flash('')
   setShowing(true)
  }
  window.addEventListener('northline:feedback',open)
  return ()=>window.removeEventListener('northline:feedback',open)
 },[core,en,game,map,name,visible,issue,showing])
 function change(fields:Partial<Draft>){set(d=>d&&{...d,...fields});fail(0);flash('');warn('')}
 function dismiss(){
  if(draft&&!result)saved.current.set(key.current,draft)
  setZoomed(false);setShowing(false)
 }
 function shoot(){
  const board=scene()
  if(!board||draft?.ctx.map!==map)return
  try{change({image:capture(board),withShot:true,...(!draft?.linked&&{ctx:{...draft!.ctx,...position(undefined,board)}})})}
  catch{warn(t('无法截取地图，请重试','Could not capture the map. Retry.'))}
 }
 async function copyImage(){
  try{
   const img=modal.current!.querySelector<HTMLImageElement>('.fbThumb img')!
   const canvas=document.createElement('canvas')
   canvas.width=img.naturalWidth;canvas.height=img.naturalHeight
   canvas.getContext('2d')!.drawImage(img,0,0)
   const png=new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject()))
   await navigator.clipboard.write([new ClipboardItem({'image/png':png})])
   flash('image');setTimeout(()=>flash(''),1800)
  }catch{warn(t('无法复制截图，请重试','Cannot copy screenshot. Retry.'))}
 }
 async function copy(text:string,id:string){
  try{await navigator.clipboard.writeText(text);flash(id);setTimeout(()=>flash(''),1800);return true}
  catch{warn(t('无法访问剪贴板，请手动复制','Clipboard unavailable. Copy manually.'));fallback(text);return false}
 }
 const [manual,fallback]=useState('')
 function external(id:string){
  if(core)void core.invoke('open_credit',{id:'issue:'+id}).catch(()=>warn(t('无法打开浏览器','Could not open browser')))
  else window.open(__ISSUES__+id,'_blank','noopener,noreferrer')
 }
 const d=draft
 const payload:Ticket={category:d?.category??'bug',title:redact(d?.title.trim()??''),description:redact(d?.description.trim()??''),contact:redact(d?.contact.trim()??''),context:d?.withInfo?d.ctx:{},screenshot:d?.withShot?d.image?.url:undefined,website:''}
 const tooLong=textSize(payload)>4096
 const invalid=!payload.title||!payload.description||tooLong
 async function send(){
  if(!configured||lock.current||invalid||!d)return
  lock.current=true;wait(true);fail(0);warn('');fallback('')
  try{
   const value=await submit(payload,core,source(),__ISSUES__)
   saved.current.delete(key.current);finish(value)
   window.nlToast(t('反馈已提交','Feedback submitted')+'  #'+value.number,'success')
  }catch(e){fail(Number(e)||502)}
  finally{lock.current=false;wait(false)}
 }
 const offline=!configured
 const label=t('问题反馈','Feedback'),done=t('已复制','Copied')
 const reason=offline?t('复制后请在 GitHub 粘贴。提交后正文、所填联系方式和所选上下文将公开，截图需手动附加。','Paste on GitHub. Submitting publishes the report, contact and included context. Attach screenshots manually.'):
  error===429?t('提交过于频繁，请稍后重试。','Too many requests. Try again later.'):
  error===422||error===415?t('截图服务不可用，请移除截图后重试。','Remove the screenshot and retry.'):
  error===413?t('内容过长，请精简后重试。','Shorten your report and retry.'):
  t('提交未确认，草稿已保留。','Submission not confirmed. Draft retained.')
 const captureHere=visible&&!!scene()&&d?.ctx.map===map
 const place=d?.ctx.map===map?name:d?.ctx.map
 const cutLabels:Record<string,string>={B:t('范围剖切','Radius'),C:t('建筑剖切','Building'),D:t('动态剖切','Dynamic')}
 const details:Record<string,string>={version:t('版本','Version'),system:t('系统','System'),language:t('语言','Language'),mode:t('模式','Mode'),map:t('地图','Map'),floor:t('楼层','Floor'),cut:t('剖切','Cut'),xyz:d?.linked?t('标点 XYZ','Pin XYZ'):t('焦点 XYZ','Target XYZ'),error:t('错误类别','Error code')}
 return <>
  <button id="feedback-open" title={label} aria-label={label} onClick={()=>openFeedback()}><MessageSquarePlus/></button>
  <Dialog.Root open={showing} disablePointerDismissal onOpenChange={(open,event)=>{
   if(open)return
   if(lock.current||zoomed){event.cancel();return}
   dismiss()
  }}>
  <Dialog.Portal>
   <Dialog.Backdrop className="nlBackdrop fbShade"/>
   <Dialog.Popup className="nlDialog feedback" ref={modal} finalFocus={restoreFocus}
    initialFocus={()=>modal.current?.querySelector<HTMLElement>(d?.linked?'textarea':'input')}
    onKeyDown={e=>{
     if(e.ctrlKey&&e.key==='Enter'){
      e.preventDefault();e.stopPropagation()
      if(!zoomed&&!result)void send()
     }
    }}>
   <div className="fbTop"><Dialog.Title>{t('问题反馈','Send feedback')}</Dialog.Title>
    {d?.linked&&!result&&<button className="fbSpot" disabled={busy} title={t('解绑点位','Unlink spot')} onClick={()=>change({linked:false,category:'bug',title:d.title.startsWith(d.prefix)?d.title.slice(d.prefix.length):d.title,ctx:Object.fromEntries(Object.entries(d.ctx).filter(([k])=>!['point','xyz','cut','floor'].includes(k))),image:undefined,withShot:false})}>
     {place}　{d.ctx.floor}　X {Number(d.ctx.xyz.split(',')[0]).toFixed(1)}　Z {Number(d.ctx.xyz.split(',')[2]).toFixed(1)}<X/></button>}
    <Dialog.Close className="fbClose" disabled={busy} aria-label={t('关闭','Close')}><X/></Dialog.Close></div>
   {result?<div className="fbReceipt">
    <CheckCircle2/><strong>{t('反馈已提交','Feedback submitted')}</strong>
    <code>#{result.number}　{result.url}</code>
    <div><button onClick={()=>void copy(result.url,'url')} data-ok={copied==='url'}><Copy/>{copied==='url'?done:t('复制链接','Copy link')}</button>
    <button className="fbPrimary" onClick={()=>external(String(result.number))}>{t('在浏览器打开','Open in browser')}<ExternalLink/></button>
    <Dialog.Close>{t('完成','Done')}</Dialog.Close></div></div>:d&&<>
    <div className="fbBody" inert={busy}>
     <div className="fbCats">{categories.map((cat,i)=><button key={cat} aria-pressed={cat===d.category} onClick={()=>change({category:cat})}>{(en?['Map issue','Bug','Feature','Other']:['地图问题','程序问题','功能建议','其他'])[i]}</button>)}</div>
     <label>{t('标题','Title')}<Field lang={en?"en":"zh-CN"} required maxLength={140} value={d.title} onChange={e=>change({title:e.target.value})} placeholder={(en?['What looks wrong on the map?','What went wrong?','What would you like to add?','Brief summary']:['地图哪里不准确？','遇到了什么问题？','希望增加什么功能？','简述反馈内容'])[categories.indexOf(d.category)]}/></label>
     <label>{t('详细描述','Description')}<Textarea required rows={3} maxLength={4096} value={d.description} onChange={e=>change({description:e.target.value})} placeholder={t('说明位置、现象或复现步骤','Describe the location, issue or steps to reproduce')}/></label>
     <label>{t('联系方式','Contact')} <small>{t('选填，填写后公开','Optional, public if provided')}</small><Field maxLength={160} autoComplete="off" value={d.contact} onChange={e=>change({contact:e.target.value})}/></label>
     <div className="fbInfo">
      <div><label><Checkbox label={t('附带环境上下文','Include context')} checked={d.withInfo} onChange={withInfo=>change({withInfo})}/>{t('附带环境上下文','Include context')}</label>
      <button className="fbExpand" aria-expanded={expand} onClick={()=>toggle(!expand)}>v{d.ctx.version}　{place}　{d.ctx.floor}<ChevronDown/></button></div>
      {expand&&<div className="fbGrid">{Object.entries(d.ctx).filter(([k])=>k!=='point').map(([k,v])=><div key={k} className={'fb-'+k}><small>{details[k]}</small>{k==='mode'?modeName(v as Game,en):k==='map'?place:k==='cut'?cutLabels[v]:k==='xyz'?v.split(', ').map(x=>Number(x).toFixed(2)).join(', '):v}</div>)}
      <small>{t('不含本机路径、用户名或战局日志','Excludes local paths, usernames, and logs')}</small></div>}
     </div>
     {d.image?<div className="fbShot"><button className="fbThumb" ref={thumb} aria-haspopup="dialog" aria-expanded={zoomed} aria-label={t('预览截图','Preview screenshot')} onClick={()=>setZoomed(true)}><img src={d.image.url} alt=""/></button>
     <div><label><Checkbox label={t('附带当前 3D 画面截图','Include 3D screenshot')} checked={d.withShot} onChange={withShot=>change({withShot})}/>{t('附带当前 3D 画面截图','Include 3D screenshot')}</label>
      <small>WebP　{d.image.w}×{d.image.h}　{Math.ceil(d.image.bytes/1000)} KB</small>
      <div>{(offline||error>0)&&<button onClick={()=>void copyImage()} data-ok={copied==='image'}>{copied==='image'?done:t('复制截图','Copy image')}</button>}<button disabled={!captureHere} onClick={shoot}>{t('重拍','Retake')}</button><button onClick={()=>change({image:undefined,withShot:false})}>{t('移除','Remove')}</button></div></div></div>:
      captureHere&&<button className="fbCapture" onClick={shoot}><Camera/>{t('截取当前 3D 画面','Capture 3D view')}</button>}
    </div>
    {(error>0||offline)&&<div className="fbFallback" role="status"><span>{reason}</span><div>{offline&&!manual?<button className="fbPrimary" disabled={!payload.title||!payload.description} onClick={async()=>{if(await copy(markdown(payload),'md'))external('new')}}><Copy/>{t('复制反馈并前往 GitHub','Copy feedback and open GitHub')}<ExternalLink/></button>:<><button onClick={()=>void copy(markdown(payload),'md')} data-ok={copied==='md'}><Copy/>{copied==='md'?done:t('复制 Markdown','Copy Markdown')}</button>
    <button onClick={()=>external('new')}>{t('前往 GitHub 手动提交','Submit on GitHub')}<ExternalLink/></button></>}</div></div>}
    {!offline&&tooLong&&<div role="alert">{t('反馈文字超出 4 KB，请精简。','Report exceeds 4 KB. Shorten the text.')}</div>}
    <div className="fbFoot"><small>{!offline&&t('提交后将公开至 GitHub Issues','Published to GitHub Issues')}</small>
     <Dialog.Close disabled={busy}>{t('取消','Cancel')}</Dialog.Close>
     {!offline&&<button id="feedback-send" className="fbPrimary" onClick={()=>void send()} disabled={busy||invalid}>{busy?<><LoaderCircle className="packSpin"/>{t('提交中','Submitting')}</>:error?t('重试提交','Retry'):t('提交反馈','Submit')}</button>}</div>
   </>}
   {alert&&<div role="alert">{alert}</div>}
   {manual&&<Textarea readOnly value={manual} onFocus={e=>e.currentTarget.select()}/>}
   {d?.image&&<Dialog.Root open={zoomed} onOpenChange={setZoomed}>
    <Dialog.Portal>
     <Dialog.Backdrop forceRender className="nlBackdrop fbZoomShade"/>
     <Dialog.Popup className="nlDialog fbZoom" initialFocus={previewClose} finalFocus={thumb}>
      <div className="fbTop">
       <Dialog.Title>{t('地图预览','Map preview')}</Dialog.Title>
       <Dialog.Close ref={previewClose} className="fbClose" aria-label={t('关闭预览','Close preview')}><X/></Dialog.Close>
      </div>
      <Dialog.Close className="fbFullShot" aria-label={t('返回反馈','Back to feedback')}>
       <img src={d.image.url} alt={t('地图截图','Map screenshot')}/>
      </Dialog.Close>
     </Dialog.Popup>
    </Dialog.Portal>
   </Dialog.Root>}
   </Dialog.Popup>
  </Dialog.Portal>
  </Dialog.Root>
 </>
}
