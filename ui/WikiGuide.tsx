import {useEffect,useState,useRef} from 'react'
import {Dialog} from './components/ui/dialog'
import {BookOpen,ChevronDown,ExternalLink,RefreshCw} from 'lucide-react'
import {useLocale} from './Language'
import {guide,pageName,picture} from './wiki'
import type {Photo,TableBlock} from './wikiParser'
import {capabilities} from './platform/native'
import {imageUrl} from './wikiParser'
import {external} from './platform/external.ts'
import {taskReference} from './inapp'
import './wiki.css'

function Sources({id,name,link}:{id?:string;name?:string;link?:string}){
 const en=useLocale()==='en'
 const [failed,warn]=useState(false)
 const cn=id!==undefined&&taskReference(id,name)
 function source(url:string,label:string){
  return <a href={url} target="_blank" rel="noopener noreferrer" onClick={event=>{
   warn(false)
   if(external.follow(url,()=>warn(true)))event.preventDefault()
  }}>{label}<ExternalLink/></a>
 }
 return <div className="wikiSource">
  {link&&source(link,(en?'Source: ':'来源：')+'Escape from Tarkov Wiki')}
  {cn&&source(cn,en?'EFTarkov (Chinese)':'EFTarkov 中文站')}
  {failed&&<small role="alert">{en?'Cannot open page':'无法打开网页'}</small>}
 </div>
}

type Props={taskId:string;taskName?:string;link?:string;expanded?:boolean}
export function WikiGuide(props:Props){
 const slug=pageName(props.link)
 const en=useLocale()==='en'
 if(!slug)return props.expanded?<><Sources id={props.taskId} name={props.taskName}/><div className="wikiEmpty">{en?'No community guide linked.':'暂无社区指引链接。'}</div></>:null
 return <Reader key={props.taskId+slug} {...props} slug={slug}/>
}

function WebImage({photo,large=false,show,label,caption}:{photo:Photo;large?:boolean;show?:()=>void;label?:string;caption?:string}){
 const [error,fail]=useState(false)
 const en=useLocale()==='en'
 const original=imageUrl(photo.src)
 const src=large?original:imageUrl(photo.thumb)
 // Wiki images need not grant fetch CORS. Render them directly without a referrer.
 if(error||!src)return original?<a className="wikiPhoto" href={original} referrerPolicy="no-referrer" rel="noopener noreferrer" target="_blank">
  {caption||label||photo.caption||(en?'Open original':'打开原图')} ↗
 </a>:null
 const img=<img loading="lazy" alt={photo.caption} referrerPolicy="no-referrer" src={src} onError={()=>fail(true)}/>
 return large?img:<button className="wikiPhoto" type="button" aria-label={label} onClick={show}>{img}{caption&&<span>{caption}</span>}</button>
}

function Illustration({photo,large=false,refresh=false}:{photo:Photo;large?:boolean;refresh?:boolean}){
 const url=large?photo.src:photo.thumb
 const [src,set]=useState<string>()
 const [error,failed]=useState(false)
 const en=useLocale()==='en'
 useEffect(()=>{
  let active=true,object:string|undefined
  picture(url,refresh).catch(async()=>{
   // Original not available offline? Enlarge the cached inline version.
   if(large&&url!==photo.thumb)return picture(photo.thumb)
  }).then(blob=>{
   if(!active)return
   set(blob?(object=URL.createObjectURL(blob)):url)
  }).catch(()=>{if(active)set(url)})
  return ()=>{active=false;if(object)URL.revokeObjectURL(object)}
 },[url,large,photo.thumb,refresh])
 return error?<span>{en?'Image unavailable':'配图暂不可用'}</span>:src?
  <img alt={photo.caption} referrerPolicy="no-referrer" src={src} onError={()=>failed(true)}/>:<span>…</span>
}

function GuideTable({block,show}:{block:TableBlock;show:(photo:Photo)=>void}){
 return <div className="wikiTable" tabIndex={0}>
  <table>
   {block.caption&&<caption>{block.caption}</caption>}
   <tbody>{block.rows.map((row,i)=><tr key={i}>
    {row.map((cell,j)=>{
     const Tag=cell.header?'th':'td'
     return <Tag key={j} colSpan={cell.colSpan} rowSpan={cell.rowSpan}>
      {cell.images?.map((photo,k)=>capabilities.web?<WebImage key={photo.thumb+k} photo={photo} label={cell.text||photo.caption} show={()=>show(photo)}/>:<button key={k} type="button" className="wikiPhoto" aria-label={cell.text||'Zoom'} onClick={()=>show(photo)}><Illustration photo={photo}/></button>)}
      {cell.text}
     </Tag>
    })}
   </tr>)}</tbody>
  </table>
 </div>
}

function Reader({taskId,taskName,slug,link,expanded=false}:Props&{slug:string}){
 const en=useLocale()==='en'
 const [open,toggle]=useState(expanded)
 const [attempt,reload]=useState(0)
 const [revision,revised]=useState(0)
 const [result,set]=useState<Awaited<ReturnType<typeof guide>>>()
 const [status,update]=useState<'busy'|'error'|'ready'>('busy')
 const [photo,show]=useState<Photo>()
 const refresh=useRef(false)
 useEffect(()=>{
  if(!open)return
  let active=true
  update('busy')
  guide(taskId,slug,refresh.current).then(value=>{
   if(active){set(value);revised(attempt);update('ready')}
  }).catch(()=>{if(active)update('error')})
  refresh.current=false
  return ()=>{active=false}
 },[taskId,slug,open,attempt])
 const title=en?'Community guide':'社区指引'
 const stale=result?.source==='stale'||(result&&status==='error')
 const retry=stale||status==='error'
 const message=status==='busy'?(en?'Loading…':'加载中…'):stale?(en?'Offline copy':'上次缓存'):
  result?.source==='cache'?(en?'Cached':'已缓存'):''
 const blocks=result?.data.blocks??[]
 return <section className="wikiGuide">
  {!expanded&&<button type="button" aria-expanded={open} onClick={()=>toggle(!open)}><BookOpen/>{title}<ChevronDown/></button>}
  {open&&<>
   <div className="wikiBar">
    <Sources id={expanded?taskId:undefined} name={taskName} link={link}/>
    <small role="status">{message}</small>
    <button type="button" disabled={status==='busy'} aria-label={retry?(en?'Retry':'重试'):(en?'Refresh':'刷新')} title={retry?(en?'Retry':'重试'):(en?'Refresh':'刷新')} onClick={()=>{refresh.current=true;reload(n=>n+1)}}><RefreshCw/></button>
   </div>
   {!blocks.length&&status!=='busy'&&<div className="wikiEmpty">{status==='error'?
    (en?'Guide unavailable. Check your connection and retry.':'暂时无法加载指引，请检查网络后重试。'):
    (en?'This page has no guide section.':'此页面暂未提供攻略章节。')}</div>}
   <div className="wikiBody" lang="en">
    {blocks.map((b,i)=>b.type==='table'?<GuideTable key={i} block={b} show={show}/>:b.type==='photo'?
     capabilities.web?<WebImage key={i+':'+b.image.thumb+':'+revision} photo={b.image} label={b.image.caption||title+' '+(i+1)} caption={b.image.caption} show={()=>show(b.image)}/>:
     <button className="wikiPhoto" key={i+':'+b.image.thumb+':'+revision} type="button" aria-label={b.image.caption||title+' '+(i+1)} onClick={()=>show(b.image)}>
      <Illustration photo={b.image} refresh={revision>0&&result?.source==='online'}/>
      {b.image.caption&&<span>{b.image.caption}</span>}
     </button>:b.type==='heading'?<h3 key={i}>{b.text}</h3>:<div key={i} className={'wikiLine '+b.type}>{b.text}</div>)}
   </div>
  </>}
  {photo&&<Dialog className="wikiZoom" title={photo.caption||title} closeLabel={en?'Close':'关闭'} onClose={()=>show(undefined)}>
   {capabilities.web?<WebImage photo={photo} large/>:<Illustration photo={photo} large/>}
  </Dialog>}
 </section>
}
