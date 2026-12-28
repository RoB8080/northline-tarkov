import {Presence} from './motion'
import {useEffect,useState,useRef} from 'react'
import {createPortal} from 'react-dom'
import {BookOpen,ChevronDown,ExternalLink,X} from 'lucide-react'
import {useLocale} from './Language'
import {desktop,guide,pageName} from './wiki'
import './wiki.css'

export function WikiGuide({link}:{link?:string}){
 const slug=pageName(link)
 return slug&&link?<Reader key={slug} slug={slug} link={link}/>:null
}

function Reader({slug,link}:{slug:string;link:string}){
 const en=useLocale()==='en'
 const [open,toggle]=useState(false)
 const [data,set]=useState<Awaited<ReturnType<typeof guide>>|null>(null)
 const [photo,show]=useState<NonNullable<typeof data>['images'][number]>()
 const dialog=useRef<HTMLDialogElement>(null)
 useEffect(()=>{
  if(!open)return
  let active=true
  guide(slug).then(value=>{if(active)set(value)})
  return ()=>{active=false}
 },[slug,open])
 useEffect(()=>{if(photo)dialog.current?.showModal()},[photo])
 const title=en?'Community guide':'社区指引'
 return <section className="wikiGuide">
  {data!==undefined&&<button type="button" aria-expanded={open} onClick={()=>toggle(!open)}><BookOpen/>{title}<ChevronDown/></button>}
  {open&&<>
   {data===null?<div role="status">{en?'Loading…':'加载中…'}</div>:data&&<>
    {data.points.map(line=><div className="wikiPoint" key={line}>{line}</div>)}
    {!!data.images.length&&<div className="wikiStrip">{data.images.map((p,i)=>
     <button key={p.src} type="button" aria-label={p.caption||title+' '+(i+1)} onClick={()=>show(p)}>
      <img loading="lazy" alt="" referrerPolicy="no-referrer" src={p.thumb} onError={e=>e.currentTarget.parentElement!.hidden=true}/>
      {p.caption&&<span>{p.caption}</span>}
     </button>)}</div>}
   </>}
   <div className="wikiSource">Escape from Tarkov Wiki
    <a href={link} target="_blank" rel="noopener noreferrer" onClick={e=>{
     const core=desktop()
     if(core){e.preventDefault();void core.invoke('open_credit',{id:'wiki:'+slug}).catch(()=>{})}
    }}>{en?'Open in browser':'在浏览器打开'} <ExternalLink/></a>
   </div>
  </>}
  <Presence exit={140}>{photo&&createPortal(<dialog className="wikiZoom" aria-label={title} ref={dialog}
   onKeyDown={e=>e.stopPropagation()} onClick={e=>e.currentTarget.close()} onClose={()=>show(undefined)}>
   <button aria-label={en?'Close':'关闭'}><X/></button>
   <img referrerPolicy="no-referrer" src={photo.src} alt={photo.caption} onError={()=>show(undefined)}/>
   {photo.caption&&<div>{photo.caption}</div>}
  </dialog>,document.body)}</Presence>
 </section>
}
