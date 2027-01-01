import type {Game} from '../profile.ts'
import {parseFlea,projectTraders,parseTraders} from '../live-prices.ts'
import {followReference} from '../inapp.ts'
type Info={url:string;thumburl?:string;width:number;height:number}
type ResponseData={parse?:{sections?:{index:string;line:string}[];text?:string;images?:string[]};query?:{pages?:{title:string;imageinfo?:Info[]}[]}}
import {desktop} from './native.ts'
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

async function prices(game:Game,traders:boolean,etag?:string){
 const core=desktop()
 if(core){
  const bytes=await core.invoke<ArrayBuffer>('item_prices',{game,traders,etag:etag??null})
  const body=JSON.parse(new TextDecoder().decode(bytes))
  if(traders&&body.unchanged)return null
  return traders?{prices:parseTraders(body),etag:body.etag??undefined}:{prices:parseFlea(body)}
 }
 // CORS does not expose ETag or allow If-None-Match. Let the browser revalidate.
 const response=await fetch('https://json.tarkov.dev/'+game+(traders?'/items':'/prices'),{
  cache:traders?'no-cache':'no-store',credentials:'omit',referrerPolicy:'no-referrer',
  redirect:'error',signal:AbortSignal.timeout(traders?45000:12000)
 })
 if(!response.ok)throw Error('Prices unavailable')
 const body=await response.json()
 return {prices:traders?parseTraders(projectTraders(body)):parseFlea(body)}
}
async function bossPortrait(slug:string){
 const core=desktop()
 let bytes:ArrayBuffer
 if(core)bytes=await core.invoke<ArrayBuffer>('boss_portrait',{slug})
 else{
  const url=import.meta.env?.DEV?'/__dev/boss-portrait/'+slug:
   slug==='reshala'?'https://assets.tarkov.dev/reshala-portrait.webp':'https://tarkov.dev/images/bosses/'+slug+'-portrait.png'
  const res=await fetch(url,{credentials:'omit',redirect:'error',signal:AbortSignal.timeout(6500)})
  if(!res.ok)throw Error('Portrait unavailable')
  bytes=await res.arrayBuffer()
 }
 return bytes
}
async function documentIcon(id:string){
 const core=desktop()
 let blob:Blob
 if(core)blob=new Blob([await core.invoke<ArrayBuffer>('document_icon',{id})],{type:'image/webp'})
 else{
  const url=import.meta.env?.DEV?'/__dev/document-icon/'+id:'https://assets.tarkov.dev/'+id+'-base-image.webp?v=1400'
  const res=await fetch(url,{credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(7500)})
  if(!res.ok)throw Error()
  blob=await res.blob()
 }
 return blob
}
export const external={prices,bossPortrait,documentIcon,wiki:api,follow:(url:string,failed:()=>void)=>followReference(url,desktop(),failed)}
