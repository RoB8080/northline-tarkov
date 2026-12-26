// Single SVG source for the React legend and high-resolution canvas tiles.
// Keep the upstream artwork embedded; provenance in public/tarkov-icons/LICENSE.
import type {Badge} from './extracts'
import type {Group} from './loot'

export type IconKey=Group|Badge|'seasonal'|'transit'|'lock'|'stairs'|'needs'|'trail'|'pinned'|'btr'
const artwork={
 pmc:'extract_pmc',scav:'extract_scav',shared:'extract_shared',lock:'lock',
 safe:'container_safe',jacket:'container_jacket',computer:'container_pc-block',
 weapon:'container_weapon-box',medical:'container_medcase',tools:'container_toolbox',
 cache:'container_buried-barrel-cache',drawer:'container_drawer',bags:'container_duffle-bag',
 other:'container_crate',loose:'loose_loot'
} satisfies Record<Group|'pmc'|'scav'|'shared'|'lock',string>
const palette={pmc:[59,193,111],scav:[245,131,49],shared:[50,196,231]}
const registry=new Map<IconKey,{src:string;tile:HTMLCanvasElement}>()
function canvas(){
 const c=document.createElement('canvas')
 c.width=c.height=60
 return c
}
const outline=(d:string,color:string)=>[9,5].map((w,i)=>
 '<path d="'+d+'" fill="none" stroke="'+(i?color:'#100f0c')+'" stroke-width="'+w+'" stroke-linecap="round" stroke-linejoin="round"/>').join('')
const fallback=outline('M30 6L54 30L30 54L6 30Z','#ead6ad')
const picture=(src:string)=>'<image width="60" height="60" href="'+src+'"/>'
async function source(name:string){
 const image=new Image()
 image.src='./tarkov-icons/'+name+'.png'
 await image.decode()
 const tile=canvas(),ctx=tile.getContext('2d')!
 ctx.imageSmoothingQuality='high'
 ctx.drawImage(image,0,0,60,60)
 if(name.startsWith('extract_')){
  const faction=name.slice(8) as keyof typeof palette
  const pixels=ctx.getImageData(0,0,60,60),d=pixels.data
  const [r,g,b]=palette[faction]
  for(let i=0;i<d.length;i+=4){
   const hi=Math.max(d[i],d[i+1],d[i+2]),lo=Math.min(d[i],d[i+1],d[i+2])
   if(hi-lo<18)continue
   const k=(hi-lo)/(faction==='scav'?224:231)
   d[i]=lo+r*k;d[i+1]=lo+g*k;d[i+2]=lo+b*k
  }
  ctx.putImageData(pixels,0,0)
 }
 return picture(tile.toDataURL())
}

async function prepare(){
 const bodies=new Map<IconKey,string>()
 await Promise.all((Object.keys(artwork) as (keyof typeof artwork)[]).map(async key=>{
  bodies.set(key,await source(artwork[key]).catch(()=>fallback))
 }))
 bodies.set('dual','<clipPath id="l"><rect width="30" height="60"/></clipPath><clipPath id="r"><rect x="30" width="30" height="60"/></clipPath>'+
  '<g clip-path="url(#l)">'+bodies.get('pmc')+'</g><g clip-path="url(#r)">'+bodies.get('scav')+'</g>')
 bodies.set('unknown',fallback)
 bodies.set('seasonal','<path d="M12 5H36L49 18V55H12Z" fill="none" stroke="#101214" stroke-width="9" stroke-linejoin="round"/><path d="M12 5H36L49 18V55H12Z" fill="#282218" stroke="#f1cf88" stroke-width="5" stroke-linejoin="round"/><path d="M34 5V20H49M20 30H41M20 40H36" fill="none" stroke="#f1cf88" stroke-width="5"/>')
 bodies.set('transit','<path d="M10.75 4.75H49.25V44.5L30 54.5L10.75 44.5Z" fill="#B8C4D0" stroke="#fff" stroke-width="9.5" stroke-linejoin="miter"/><path d="M10.75 4.75H49.25V44.5L30 54.5L10.75 44.5Z" fill="#B8C4D0" stroke="#141618" stroke-width="2.5"/><path d="M29 15H18V41H29M24 28H42L34 20M42 28L34 36" fill="none" stroke="#141618" stroke-width="5" stroke-linejoin="miter"/>')
 bodies.set('stairs',outline('M5 51H18V37H31V23H44V9H55','#f6dfaa'))
 bodies.set('trail','<path stroke="#bcd5d1" stroke-width="5" stroke-dasharray="12 8" d="M2 30H58"/>')
 bodies.set('btr','<g fill="#79dcf4" stroke="#0c191c" stroke-width="3.5" stroke-linejoin="round"><path d="M3 22H19V14H34V18H53V23H37V27H46L57 37L52 43H8L3 36Z"/><circle cx="12" cy="44" r="6"/><circle cx="25" cy="44" r="6"/><circle cx="38" cy="44" r="6"/><circle cx="51" cy="44" r="6"/></g>')
 bodies.set('pinned','<path stroke="#092720" stroke-width="4" fill="#68ffce" fill-rule="evenodd" d="M30 57C25 50 9 35 9 23a21 21 0 1 1 42 0C51 35 35 50 30 57ZM30 15a8 8 0 1 0 0 16a8 8 0 1 0 0-16Z"/>')
 bodies.set('needs','<path fill="#ffd260" stroke="#2c210a" stroke-width="4" stroke-linejoin="round" d="M30 3L38 20L57 22L43 36L47 55L30 46L13 55L17 36L3 22L22 20Z"/>')
 await Promise.all([...bodies].map(async ([key,body])=>{
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60" viewBox="0 0 60 60">'+body+'</svg>'
  const src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)
  const image=new Image()
  image.src=src;await image.decode()
  const tile=canvas()
  tile.getContext('2d')!.drawImage(image,0,0)
  registry.set(key,{src,tile})
 }))
}
let pending:Promise<void>|undefined
export function loadIcons(){return pending??=prepare()}
export function iconURL(key:IconKey){return registry.get(key)!.src}
export function mapSprite(key:IconKey){return registry.get(key)!.tile}
