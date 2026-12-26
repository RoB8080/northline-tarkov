const base='https://escapefromtarkov.fandom.com/wiki/'
export function pageName(link?:string){
 if(!link?.startsWith(base))return
 try{
  const s=decodeURIComponent(link.slice(base.length))
  if(/^[\w!()?',’.-][\w!()?',’./-]{0,179}$/.test(s)&&!s.startsWith('.')&&!s.split('/').some(part=>part==='.'||part==='..')&&!s.includes('//'))return s
 }catch{}
}
type Info={url:string;thumburl?:string;width:number;height:number}
type ResponseData={parse?:{sections?:{index:string;line:string}[];text?:string;images?:string[]};query?:{pages?:{title:string;imageinfo?:Info[]}[]}}
const cdn='https://static.wikia.nocookie.net/escapefromtarkov_gamepedia/images/'
function imageUrl(url?:string){
 if(!url?.startsWith(cdn))return
 try{const u=new URL(url);if(u.href.startsWith(cdn)&&/\.(png|jpe?g|webp)(?:\/|$)/i.test(u.pathname))return u.href}catch{}
}
function plain(s:string){
 return s.replace(/<[^>]*>/g,' ').replace(/&(amp|nbsp|quot|lt|gt|#39|#039|#x27);/gi,(_,k)=>({amp:'&',nbsp:' ',quot:'"',lt:'<',gt:'>'}[k as string]??"'")).replace(/[\s\u00b7]+/g,' ').replace(/\s+([.,!?])/g,'$1').trim()
}
const key=(s:string)=>s.replace(/^File:/i,'').replaceAll(' ','_').toLowerCase()
export function sectionIndex(data:ResponseData){
 const n=data.parse?.sections?.find(x=>plain(x.line).toLowerCase()==='guide')?.index
 return n&&/^\d{1,5}$/.test(n)?+n:undefined
}
// The API already limits HTML to the requested section. Never mount remote markup.
export function extractGuide(data:ResponseData){
 const html=(data.parse?.text||'').replace(/<!--[\s\S]*?-->/g,'')
  .replace(/<(table|style|script|nav|aside|sup|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi,'')
  .replace(/<div\b[^>]*class="[^"]*(?:notice|navbox|toc|infobox|metadata|hatnote|mw-editsection|template)[^"]*"[^>]*>[\s\S]*?<\/div>/gi,'')
 const points:string[]=[]
 for(const m of html.matchAll(/<(p|li)\b([^>]*)>([\s\S]*?)<\/\1>/gi)){
  if(/gallerybox|<img|<figure/i.test(m[2]+m[3]))continue
  const line=plain(m[3]).split(/(?<=[.!?])\s+/)[0]
  if(line.length>14&&!points.includes(line))points.push(line.length>200?line.slice(0,197)+'…':line)
  if(points.length>=3)break
 }
 const captions=new Map<string,string>()
 const available=new Map((data.parse?.images??[]).map(s=>[key(s),s]))
 for(const m of html.matchAll(/<img\b[^>]*>/gi)){
  const a=m[0]
  const name=a.match(/data-image-name="([^"]+)"/i)?.[1]||a.match(/\/images\/(?:thumb\/)?\w\/\w\w\/([^/?"]+)/i)?.[1]||a.match(/alt="([^"]+)"/)?.[1]
  if(!name)continue
  let id=plain(name)
  try{id=decodeURIComponent(id)}catch{}
  const file=available.get(key(id))
  if(!file||file.length>170||!/(\.png|\.jpe?g|\.webp)$/i.test(file)||/icon|portrait|avatar|trader|logo|sprite|badge|banner|inventory|(?:^|[_ -])ui[_ -]/i.test(file))continue
  const tail=html.slice(m.index!+a.length,m.index!+a.length+1600).split(/<img\b/i)[0]
  const caption=tail.match(/<(?:figcaption\b|div\b[^>]*class="[^"]*(?:gallerytext|thumbcaption))[^>]*>([\s\S]*?)<\/(?:figcaption|div)>/i)?.[1]
  captions.set('File:'+file,plain(caption||'').slice(0,100))
  if(captions.size>=20)break
 }
 return {points,captions}
}
export function photos(data:ResponseData,captions:Map<string,string>){
 const pages=new Map(data.query?.pages?.map(p=>[key(p.title),p.imageinfo?.[0]]))
 return [...captions].flatMap(([name,caption])=>{
  const i=pages.get(key(name)),src=imageUrl(i?.url)
  if(!i||!src||!(i.width>=600&&i.height>=340)||i.width/i.height>3.4)return []
  return [{src,thumb:imageUrl(i.thumburl)||src,caption,rank:Number(/room|location|map|entrance|spawn|route|view|door/i.test(name+caption))}]
 }).sort((a,b)=>b.rank-a.rank).slice(0,6)
}
export type Core={invoke:<T>(name:string,args:object)=>Promise<T>}
export const desktop=()=> (window as Window&{__TAURI__?:{core:Core}}).__TAURI__?.core
async function api(slug:string,section?:number,files?:string[]):Promise<ResponseData>{
 const core=desktop()
 // Use MediaWiki's anonymous CORS support first. Desktop has a fixed-host
 // transport for WebViews where cross-origin requests are unavailable.
 try{return await browserApi(slug,section,files)}
 catch(error){
  if(!core||!(error instanceof TypeError))throw error
  return JSON.parse(await core.invoke<string>('wiki_api',{slug,section:section??null,files:files??null}))
 }
}
async function browserApi(slug:string,section?:number,files?:string[]):Promise<ResponseData>{
 const params=new URLSearchParams({origin:'*',format:'json',formatversion:'2'})
 if(files)Object.entries({action:'query',titles:files.join('|'),prop:'imageinfo',iiprop:'url|size',iiurlwidth:'640'}).forEach(([k,v])=>params.set(k,v))
 else{
  params.set('action','parse');params.set('page',slug);params.set('redirects','1')
  params.set('prop',section===undefined?'sections':'text|images')
  if(section!==undefined)params.set('section',String(section))
 }
 const res=await fetch('https://escapefromtarkov.fandom.com/api.php?'+params,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.timeout(6000)})
 if(!res.ok||Number(res.headers.get('content-length'))>1048576)throw Error()
 const body=await res.text()
 if(body.length>1048576)throw Error()
 return JSON.parse(body)
}
async function load(slug:string){
 const n=sectionIndex(await api(slug))
 if(!n)return
 const {points,captions}=extractGuide(await api(slug,n))
 const images=captions.size?photos(await api(slug,undefined,[...captions.keys()]).catch(()=>({})),captions):[]
 if(points.length||images.length)return {points,images}
}
const cache=new Map<string,{expires:number;promise:ReturnType<typeof load>}>()
export function guide(slug:string){
 const old=cache.get(slug)
 if(old&&old.expires>Date.now())return old.promise
 if(cache.size>=32)cache.delete(cache.keys().next().value!)
 const entry={expires:Date.now()+600000,promise:load(slug).catch(()=>undefined)}
 entry.promise.then(d=>{if(!d)entry.expires=Date.now()+30000})
 cache.set(slug,entry)
 return entry.promise
}
