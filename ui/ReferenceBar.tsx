import {useEffect,useRef,useState} from 'react'
import {ArrowLeft,ArrowRight,RefreshCw,Copy,Check,ExternalLink,LockKeyhole} from 'lucide-react'
import {control,referenceUrl,type BrowserAction,type BrowserCore,type BrowserState} from './inapp'
import {useLocale} from './Language'
import './reference.css'

export function ReferenceBar({core}:{core:BrowserCore}){
 const en=useLocale()==='en'
 const [page,setPage]=useState<BrowserState>({url:null,title:'',back:false,forward:false})
 const [notice,setNotice]=useState('')
 const timer=useRef(0)
 const sequence=useRef(0)
 const url=referenceUrl(page.url)
 const message=(s:string)=>{
  clearTimeout(timer.current)
  setNotice(s)
  timer.current=window.setTimeout(()=>setNotice(''),1600)
 }
 const failed=()=>message(en?'Action unavailable':'操作失败')
 async function send(action:BrowserAction){
  const n=++sequence.current
  try{
   const result=await control(core,action)
   if(n===sequence.current)setPage(result)
  }catch{if(action!=='state')failed()}
 }
 useEffect(()=>{
  const refresh=()=>{if(!document.hidden)void send('state')}
  refresh()
  const poll=window.setInterval(refresh,650)
  document.addEventListener('visibilitychange',refresh)
  return ()=>{clearInterval(poll);clearTimeout(timer.current);document.removeEventListener('visibilitychange',refresh)}
 },[core])
 async function copy(){
  try{
   const current=referenceUrl((await control(core,'state')).url)
   if(!current)return failed()
   await navigator.clipboard.writeText(current.href)
   message(en?'Copied':'已复制')
  }catch{failed()}
 }
 const button=(label:string,Icon:typeof Copy,perform:()=>void,disabled=false)=>
  <button aria-label={label} title={label} disabled={disabled} onClick={perform}><Icon/></button>
 return <div role="toolbar" aria-label={en?'Browser':'浏览器'} className="referenceBar">
  {button(en?'Back':'后退',ArrowLeft,()=>send('back'),!page.back)}
  {button(en?'Forward':'前进',ArrowRight,()=>send('forward'),!page.forward)}
  {button(en?'Reload':'刷新',RefreshCw,()=>send('reload'))}
  <div className="referenceAddress" title={url?.href}>
   <strong dir="auto">{page.title||(en?'Loading…':'加载中…')}</strong>
   {url&&<small dir="ltr"><LockKeyhole/>{url.host}<span>{url.pathname+url.search+url.hash}</span></small>}
  </div>
  <span role="status">{notice}</span>
  {button(en?'Copy URL':'复制网址',notice&&notice===(en?'Copied':'已复制')?Check:Copy,copy,!url)}
  {button(en?'Open in browser':'在浏览器中打开',ExternalLink,()=>send('external'),!url)}
 </div>
}
