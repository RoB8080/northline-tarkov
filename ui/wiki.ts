import {external} from './platform/external.ts'
import {cached,storage,legacyCopy} from './wikiCache.ts'
import {extractGuide,sectionIndices,imageUrl,type Block,type Photo} from './wikiParser.ts'

const base='https://escapefromtarkov.fandom.com/wiki/'
export function pageName(link?:string){
 if(!link?.startsWith(base))return
 try{
  const s=decodeURIComponent(link.slice(base.length))
  if(/^[\w!()?',’.-][\w!()?',’./-]{0,179}$/.test(s)&&!s.startsWith('.')&&!s.split('/').some(part=>part==='.'||part==='..')&&!s.includes('//'))return s
 }catch{}
}
export type Guide={blocks:Block[]}
const validSpan=(n:number)=>Number.isInteger(n)&&n>=1&&n<=32
const validPhoto=(image:Photo)=>!!imageUrl(image?.src)&&!!imageUrl(image?.thumb)&&typeof image.caption==='string'
export function validGuide(doc:Guide,legacy=false){
 return Array.isArray(doc?.blocks)&&doc.blocks.every(b=>b?.type==='photo'?
  validPhoto(b.image):
  b?.type==='table'?Array.isArray(b.rows)&&b.rows.length>0&&typeof b.caption==='string'&&
   b.rows.every(row=>Array.isArray(row)&&row.length>0&&row.every(c=>c&&typeof c.text==='string'&&typeof c.header==='boolean'&&validSpan(c.colSpan)&&validSpan(c.rowSpan)&&(c.images===undefined||Array.isArray(c.images)&&c.images.every(validPhoto)))):
  b&&(['heading','text','step'].includes(b.type)||legacy&&b.type==='row')&&typeof b.text==='string')
}
async function load(slug:string):Promise<Guide>{
 const sections=(await external.wiki(slug)).parse?.sections
 if(!Array.isArray(sections))throw Error('Wiki unavailable')
 const blocks:Block[]=[]
 for(const n of sectionIndices(sections)){
  const html=(await external.wiki(slug,n)).parse?.text
  if(!html)throw Error('Missing section')
  const part=extractGuide(html)
  // A few lazy images only supply a file title. Respect the desktop API's
  // request limit without limiting how many pictures a guide can contain.
  const names=[...part.missing.keys()].filter(s=>new TextEncoder().encode(s).length<=180)
  for(let i=0;i<names.length;i+=20){
   const data=await external.wiki(slug,undefined,names.slice(i,i+20)).catch(()=>undefined)
   for(const p of data?.query?.pages??[]){
    const file=p.imageinfo?.[0],src=imageUrl(file?.url)
    if(src)for(const photo of part.missing.get(p.title.replaceAll(' ','_'))??[]){
     photo.src=src;photo.thumb=imageUrl(file?.thumburl)||src
    }
   }
  }
  for(const b of part.blocks){
   if(b.type==='photo'&&!b.image.src){
    if(b.image.caption)blocks.push({type:'text',text:b.image.caption})
   }else blocks.push(b)
  }
 }
 return {blocks}
}
const articles=storage<Guide>('articles')
function readGuide(key:string,slug:string,refresh:boolean){
 return cached(articles,key,refresh,()=>load(slug),validGuide,doc=>new Blob([JSON.stringify(doc)]).size)
}
const pending=new Map<string,ReturnType<typeof readGuide>>()
export function guide(taskId:string,slug:string,refresh=false){
 const key=JSON.stringify([2,taskId,base+slug])
 const request=pending.get(key)
 if(request)return request
 const next=readGuide(key,slug,refresh).catch(async error=>{
  const old=await legacyCopy(articles,JSON.stringify([taskId,base+slug]),doc=>validGuide(doc,true))
  if(old)return old
  throw error
 }).finally(()=>pending.delete(key))
 pending.set(key,next)
 return next
}

const pictures=storage<Blob>('pictures')
const limit=8*1024*1024
export async function picture(src:string,refresh=false){
 const url=imageUrl(src)
 if(!url)throw Error('Invalid media')
 const result=await cached(pictures,url,refresh,async()=>{
  const r=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.timeout(15000)})
  if(!r.ok||Number(r.headers.get('content-length'))>limit)throw Error('Image unavailable')
  return r.blob()
 },blob=>blob instanceof Blob&&blob.size>0&&blob.size<=limit&&/^image\/(webp|jpe?g|png|avif)$/i.test(blob.type),b=>b.size)
 return result.data
}
