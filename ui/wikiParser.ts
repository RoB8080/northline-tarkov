import {parseFragment,type DefaultTreeAdapterTypes as Tree} from 'parse5'

const cdn='https://static.wikia.nocookie.net/escapefromtarkov_gamepedia/images/'
export function imageUrl(value?:string){
 if(typeof value!=='string'||!value.startsWith(cdn))return
 try{
  const u=new URL(value)
  if(u.href.startsWith(cdn)&&!/%(?:2f|5c|25)/i.test(u.pathname)&&/\.(?:png|jpe?g|webp)(?:\/revision\/[^?#]*)?$/i.test(u.pathname))return u.href
 }catch{}
}
export type Photo={src:string;thumb:string;caption:string}
export type Block={type:'text'|'heading'|'step'|'row';text:string}|{type:'photo';image:Photo}
const clean=(s:string)=>s.replace(/\s+/g,' ').trim()
const attr=(el:Tree.Element,name:string)=>el.attrs.find(a=>a.name===name)?.value
const ignore=(el:Tree.Element)=>/^(script|noscript|style|template|svg|iframe|nav|aside|object|form|video|audio|button|input)$/.test(el.tagName)||
 /(?:^|\s)(mw-editsection|navbox|toc|infobox|metadata|reference|mw-references-wrap|noprint|mw-empty-elt)(?:\s|$)/.test(attr(el,'class')||'')||attr(el,'hidden')!==undefined
function words(node:Tree.ChildNode):string{
 if(node.nodeName==='#text'&&'value' in node)return node.value
 if(!('tagName' in node)||ignore(node))return ''
 return node.tagName==='br'?' ':node.childNodes.map(words).join('')
}
export function sectionIndices(sections:{line:string;index:string;toclevel?:number}[]){
 const result:number[]=[]
 let level=Infinity
 for(const s of sections){
  if((s.toclevel??1)>level)continue
  level=Infinity
  if(/^(guide|walkthrough)$/i.test(clean(parseFragment(s.line).childNodes.map(words).join('')))&&/^[1-9]\d{0,4}$/.test(s.index)){
   result.push(+s.index)
   level=s.toclevel??1
  }
 }
 return [...new Set(result)]
}

// Parse in an inert tree. Only typed text blocks and allow-listed image URLs
// cross into React or storage. Never copy HTML attributes or executable markup.
export function extractGuide(html:string){
 const blocks:Block[]=[],appendix:Block[]=[]
 const missing=new Map<string,Photo[]>()
 let buffer='',kind:'text'|'heading'|'step'|'row'='text'
 function flush(){
  const text=clean(buffer)
  if(text)blocks.push({type:kind,text})
  buffer=''
 }
 function walk(node:Tree.ChildNode,href?:string){
  if('value' in node){buffer+=node.value;return}
  if(!('tagName' in node)||ignore(node))return
  const tag=node.tagName,cls=attr(node,'class')||''
  if(tag==='table'){
   flush()
   const start=blocks.length
   for(const child of node.childNodes)walk(child)
   flush()
   // These inventory reference tables often precede the actual directions.
   // Retain every row, but keep the walkthrough first on small displays.
   const heading=blocks[start]
   if(heading?.type==='row'&&/^related quest items?$/i.test(heading.text)){
    blocks[start]={type:'heading',text:heading.text}
    appendix.push(...blocks.splice(start))
   }
   return
  }
  if(tag==='br'){if(kind==='row')buffer+=' ';else flush();return}
  if(tag==='img'){
   const actual=imageUrl(attr(node,'data-src'))||imageUrl(attr(node,'src'))
   const src=imageUrl(href)||actual
   const name=attr(node,'data-image-name')||attr(node,'data-image-key')
   const alt=attr(node,'alt')||''
   if(kind==='row'&&Number(attr(node,'width')??160)<90&&!imageUrl(href)){
    if(alt&&!/icon$/i.test(alt))buffer+=' '+alt+' '
    return
   }
   if(!src&&(!name||!/^[^|]+\.(png|jpe?g|webp)$/i.test(name))){buffer+=' '+alt;return}
   flush()
   const image={src:src||'',thumb:actual||src||'',caption:alt}
   if(!src&&name){
    const file='File:'+name.replaceAll(' ','_')
    missing.set(file,[...missing.get(file)??[],image])
   }
   blocks.push({type:'photo',image})
   return
  }
  if(tag==='figcaption'||/\b(gallerytext|thumbcaption)\b/.test(cls)){
   const prev=blocks.at(-1),caption=clean(words(node))
   if(prev?.type==='photo'&&caption){prev.image.caption=caption;return}
  }
  if(tag==='h2'&&/^(guide|walkthrough)$/i.test(clean(words(node))))return
  if(tag==='th'||tag==='td'){if(clean(buffer))buffer+='  /  '}
  const block=/^(h[1-6]|p|ul|ol|li|div|dl|dt|dd|blockquote|tr|figure|caption|pre|hr)$/.test(tag)
  const before=kind
  if(block)flush()
  if(/^h\d$/.test(tag)||tag==='dt'||tag==='caption')kind='heading'
  if(tag==='li')kind='step'
  if(tag==='tr')kind='row'
  for(const child of node.childNodes)walk(child,tag==='a'?attr(node,'href'):href)
  if(block)flush()
  kind=before
 }
 for(const child of parseFragment(html).childNodes)walk(child)
 flush()
 return {blocks:blocks.concat(appendix),missing}
}
