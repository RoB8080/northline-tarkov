import {useEffect,useState,useRef} from 'react'
import {createPortal} from 'react-dom'
import {BookOpen,ChevronDown,ExternalLink,RefreshCw,X} from 'lucide-react'
import {useLocale} from './Language'
import {desktop,guide,pageName,picture} from './wiki'
import type {Photo} from './wikiParser'
import './wiki.css'

type Props={taskId:string;link?:string;expanded?:boolean}
export function WikiGuide(props:Props){
 const slug=pageName(props.link)
 const en=useLocale()==='en'
 if(!slug)return props.expanded?<div className="wikiEmpty">{en?'No community guide linked.':'暂无社区指引链接。'}</div>:null
 return <Reader key={props.taskId+slug} {...props} slug={slug}/>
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

function Reader({taskId,slug,link,expanded=false}:Props&{slug:string}){
 const en=useLocale()==='en'
 const [open,toggle]=useState(expanded)
 const [attempt,reload]=useState(0)
 const [revision,revised]=useState(0)
 const [result,set]=useState<Awaited<ReturnType<typeof guide>>>()
 const [status,update]=useState<'busy'|'error'|'ready'>('busy')
 const [photo,show]=useState<Photo>()
 const dialog=useRef<HTMLDialogElement>(null)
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
 useEffect(()=>{if(photo)dialog.current?.showModal()},[photo])
 const title=en?'Community guide':'社区指引'
 const stale=result?.source==='stale'||(result&&status==='error')
 const retry=stale||status==='error'
 const message=status==='busy'?(en?'Loading…':'加载中…'):stale?(en?'Offline copy':'上次缓存'):
  result?.source==='cache'?(en?'Cached':'已缓存'):''
 const blocks=result?.data.blocks??[]
 return <section className="wikiGuide">
  <div className="wikiBar">
   <button type="button" aria-expanded={open} onClick={()=>toggle(!open)}><BookOpen/>{title}<ChevronDown/></button>
   {open&&<><small role="status">{message}</small>
    <button type="button" disabled={status==='busy'} onClick={()=>{refresh.current=true;reload(n=>n+1)}}>
     <RefreshCw/>{retry?(en?'Retry':'重试'):(en?'Refresh':'刷新')}
    </button></>}
  </div>
  {open&&<>
   <div className="wikiSource">
    <a href={link} target="_blank" rel="noopener noreferrer" onClick={e=>{
     const core=desktop()
     if(core){e.preventDefault();void core.invoke('open_credit',{id:'wiki:'+slug}).catch(()=>{})}
    }}>{en?'Source':'来源'}　Escape from Tarkov Wiki <ExternalLink/></a>
   </div>
   {!blocks.length&&status!=='busy'&&<div className="wikiEmpty">{status==='error'?
    (en?'Guide unavailable. Check your connection and retry.':'暂时无法加载指引，请检查网络后重试。'):
    (en?'This page has no guide section.':'此页面暂未提供攻略章节。')}</div>}
   <div className="wikiBody" lang="en">
    {blocks.map((b,i)=>b.type==='photo'?
     <button className="wikiPhoto" key={i+':'+b.image.thumb+':'+revision} type="button" aria-label={b.image.caption||title+' '+(i+1)} onClick={()=>show(b.image)}>
      <Illustration photo={b.image} refresh={revision>0&&result?.source==='online'}/>
      {b.image.caption&&<span>{b.image.caption}</span>}
     </button>:b.type==='heading'?<h3 key={i}>{b.text}</h3>:<div key={i} className={'wikiLine '+b.type}>{b.text}</div>)}
   </div>
  </>}
  {photo&&createPortal(<dialog className="wikiZoom" aria-label={title} ref={dialog}
   onKeyDown={e=>e.stopPropagation()} onClick={e=>e.currentTarget.close()} onClose={()=>show(undefined)}>
   <button type="button" aria-label={en?'Close':'关闭'}><X/></button>
   <Illustration photo={photo} large/>
   {photo.caption&&<div>{photo.caption}</div>}
  </dialog>,document.body)}
 </section>
}
