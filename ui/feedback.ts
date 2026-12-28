import type {Pin} from './qa-data'
import type {Board} from './qa-pick'
export type Category='map'|'bug'|'feature'|'other'
export type Context=Record<string,string>
export type Shot={url:string;bytes:number;w:number;h:number}
export type Ticket={category:Category;title:string;description:string;contact:string;context:Context;screenshot?:string;website:string}
export type Receipt={number:number;url:string}
export type FeedbackCore={invoke:<T>(cmd:string,args?:object)=>Promise<T>}
export type Scene={canvas:HTMLCanvasElement;engine:Board}
let current:(()=>Scene|undefined)|undefined
export function registerScene(get:()=>Scene|undefined){
 current=get
 return ()=>{if(current===get)current=undefined}
}
export const scene=()=>current?.()
export function openFeedback(pin?:Pin){
 window.dispatchEvent(new CustomEvent('northline:feedback',{detail:pin}))
}
export const floorName=(n:number)=>n===0?'Surface':n>0?n+'F':'B'+Math.abs(n)
export function position(pin?:Pin,source?:Scene):Context{
 const qa=source?.engine.qa,f=qa?.frame
 if(!pin&&!f)return {}
 const loc=pin?.world??{x:-qa!.target.x,y:qa!.target.y,z:qa!.target.z}
 return {map:pin?.mapId??qa!.data.key,cut:pin?.cut.mode??f!.mode,floor:floorName(pin?.hitFloor??pin?.floor??f!.floor),
  point:pin?'pin':'target',xyz:[loc.x,loc.y,loc.z].map(v=>Number(v.toFixed(6))).join(', ')}
}
// Copy during the same task as the render. Only the WebGL scene goes into the report.
export function capture(source:Scene):Shot{
 const {canvas,engine}=source
 if(!canvas.width||!canvas.height||engine.renderer.getContext().isContextLost())throw Error()
 engine.qa.capture()
 const tile=document.createElement('canvas'),ctx=tile.getContext('2d',{alpha:false})!
 let scale=Math.min(1,1440/Math.max(canvas.width,canvas.height))
 for(const q of [.9,.76,.65,.55,.5]){
  tile.width=Math.round(canvas.width*scale);tile.height=Math.round(canvas.height*scale)
  ctx.drawImage(canvas,0,0,tile.width,tile.height)
  const pixels=ctx.getImageData(0,0,tile.width,tile.height).data
  let light=0,dark=255
  for(let i=0;i<pixels.length;i+=124){dark=Math.min(dark,pixels[i]);light=Math.max(light,pixels[i])}
  if(light-dark<5)throw Error()
  const url=tile.toDataURL('image/webp',q)
  if(!url.startsWith('data:image/webp;base64,'))throw Error()
  const bytes=atob(url.slice(23)).length
  if(bytes<=500000)return {url,bytes,w:tile.width,h:tile.height}
  scale*=.82
 }
 throw Error()
}
export function redact(text:string){
 return text.replace(/(?:\b[a-z]:[\\/]|\\\\[^\\\n]+\\|\/(?:Users|home|private|var|mnt|tmp)\/)[^\n]*/gi,'[redacted]')
 .replace(/\b(?:gh[pousr]_|github_pat_)[\w-]+|(?:bearer|token|password|secret|authorization)[=: ]+[^\s]+/gi,'[redacted]')
}
export function textSize(t:Ticket){
 const {category,title,description,contact,context}=t
 return new TextEncoder().encode(JSON.stringify({category,title,description,contact,context})).length
}
export function markdown(t:Ticket){
 const lines=['# '+t.title,'**Northline / '+t.category+'**',t.description]
 if(t.contact)lines.push('Contact: '+t.contact)
 if(Object.keys(t.context).length)lines.push('~~~text\n'+Object.entries(t.context).map(([k,v])=>k+': '+v).join('\n')+'\n~~~')

 return lines.join('\n\n')
}
export async function submit(t:Ticket,core:FeedbackCore|undefined,endpoint:string,issues:string):Promise<Receipt>{
 let receipt:Receipt
 if(core)receipt=await core.invoke<Receipt>('feedback_submit',{payload:t})
 else{
  if(!endpoint)throw 503
  const r=await fetch(endpoint,{method:'POST',redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',headers:{'Content-Type':'application/json'},body:JSON.stringify(t),signal:AbortSignal.timeout(32000)})
  if(r.status!==201)throw r.status
  receipt=await r.json()
 }
 if(!Number.isSafeInteger(receipt.number)||receipt.number<=0||receipt.url!==issues+receipt.number)throw 502
 return receipt
}
