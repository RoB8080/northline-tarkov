export type BrowserAction='back'|'forward'|'reload'|'external'|'state'
export type BrowserState={url:string|null;title:string;back:boolean;forward:boolean}
export type BrowserCore={invoke:<T>(name:string,args:object)=>Promise<T>}
export function referenceUrl(raw?:string|null){
 if(!raw||!/^https:\/\//i.test(raw)||/[\x00-\x1f\x7f\\]/.test(raw))return
 try{
  const u=new URL(raw)
  if(!u.username&&!u.password&&!/(^|\.)localhost\.?$/.test(u.hostname))return u
 }catch{}
}
export function taskReference(id:string,name?:string){
 if(/^[0-9a-f]{24}$/.test(id))return 'https://www.eftarkov.com/task/'+id
 if(name?.trim())return 'https://www.eftarkov.com/search?q='+encodeURIComponent(name)
}
// Return false only when the browser should follow its ordinary target=_blank link.
export function followReference(raw:string,core:BrowserCore|undefined,failed:()=>void){
 const url=referenceUrl(raw)
 if(!url){failed();return true}
 if(!core)return false
 void core.invoke('open_inapp_browser',{url:url.href}).catch(failed)
 return true
}
export function control(core:BrowserCore,action:BrowserAction){
 return core.invoke<BrowserState>('browser_control',{action})
}
