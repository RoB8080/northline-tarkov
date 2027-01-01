const language=document.querySelector<HTMLButtonElement>('#language')!
const download=document.querySelector<HTMLAnchorElement>('#download')!
const copy=Array.from(document.querySelectorAll<HTMLElement>('[data-en]'),el=>({el,zh:Array.from(el.childNodes),en:el.dataset.en!}))
function translate(en:boolean){
 document.documentElement.lang=en?'en':'zh-CN'
 language.textContent=en?'简体中文':'English'
 for(const row of copy)row.el.replaceChildren(...(en?[row.en]:row.zh))
}
language.onclick=()=>{
 const en=document.documentElement.lang!=='en'
 translate(en)
 try{sessionStorage.setItem('northline.entry.locale',en?'en':'zh-CN')}catch{/* Private browsing */}
}
try{translate(sessionStorage.getItem('northline.entry.locale')==='en')}catch{/* Static Chinese copy */}
download.onclick=async event=>{
 if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return
 event.preventDefault()
 try{
  const {openDownload}=await import('./home-download')
  openDownload(document.documentElement.lang==='en',download)
 }catch{location.assign(download.href)}
}
export {}
