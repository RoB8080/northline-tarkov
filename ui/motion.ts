import {cloneElement,isValidElement,createContext,createElement,useContext,useLayoutEffect,useRef,useState,type ReactElement} from 'react'
import {layerActive} from './components/ui/layers'
import './motion.css'

// React ref cleanup disconnects both observers when switching to the overlay.
export function tabIndicator(nav:HTMLElement|null){
 if(!nav)return
 const update=()=>{
  const active=nav.querySelector<HTMLButtonElement>('button[aria-pressed=true]')
  nav.style.setProperty('--nl-line',active?'1':'0')
  if(active)nav.style.setProperty('--nl-tab',`translateX(${active.offsetLeft}px) scaleX(${active.offsetWidth})`)
 }
 const sizes=new ResizeObserver(update)
 for(const tab of nav.children)sizes.observe(tab)
 const selection=new MutationObserver(update)
 selection.observe(nav,{subtree:true,attributeFilter:['aria-pressed']})
 update()
 return ()=>{sizes.disconnect();selection.disconnect()}
}

const Exiting=createContext(false)
export const useExiting=()=>useContext(Exiting)
type Surface=ReactElement
// Keep the last committed subtree for its exit without adding a wrapper to
// .viewport. MapCanvas reads the direct children for label collision checks.
export function Presence({children,exit}:{children:Surface|boolean|null|undefined;exit:number}){
 const last=useRef<Surface|null>(null)
 const [finished,finish]=useState(false)
 const visible=!!children
 useLayoutEffect(()=>{
  if(children&&typeof children!=='boolean')last.current=children
 })
 useLayoutEffect(()=>{
  if(visible){finish(false);return}
  if(!last.current)return
  const remove=()=>{last.current=null;finish(true)}
  if(matchMedia('(prefers-reduced-motion: reduce)').matches){remove();return}
  const timer=setTimeout(remove,exit)
  return ()=>clearTimeout(timer)
 },[visible,exit])
 const node=children&&typeof children!=='boolean'?children:finished?null:last.current
 if(!node)return null
 return createElement(Exiting.Provider,{value:!visible},
  isValidElement<{inert?:boolean}>(node)&&typeof node.type==='string'?cloneElement(node,{inert:!visible}):node)
}

type Tone='info'|'success'|'warning'|'error'
declare global{interface Window{nlToast:typeof nlToast}}
const queue=new Map<HTMLElement,()=>void>()
export function nlToast(text:string,tone:Tone='info',duration=3200){
 let stack=document.getElementById('nl-toasts')
 if(!stack){
  stack=document.createElement('div')
  stack.id='nl-toasts'
  stack.setAttribute('role','status')
  stack.setAttribute('aria-atomic','false')
  document.body.append(stack)
 }
 if(queue.size>=3)queue.values().next().value?.()
 const toast=document.createElement('div')
 toast.className='nl-toast'
 toast.textContent=text
 toast.dataset.tone=tone
 if(layerActive()&&typeof stack.showPopover==='function'){
  stack.popover='manual'
  if(stack.matches(':popover-open'))stack.hidePopover()
  stack.showPopover()
 }
 stack.append(toast)
 let timer=window.setTimeout(()=>{
  toast.inert=true
  timer=window.setTimeout(remove,matchMedia('(prefers-reduced-motion: reduce)').matches?0:150)
 },duration)
 function remove(){
  clearTimeout(timer)
  queue.delete(toast)
  toast.remove()
  if(!queue.size&&stack?.popover==='manual'){
   stack.hidePopover()
   stack.removeAttribute('popover')
  }
 }
 queue.set(toast,remove)
}
window.nlToast=nlToast
