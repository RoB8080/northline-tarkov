// Use the same upstream bitmaps in the legend and the map.
// Keep the upstream artwork embedded; provenance in public/tarkov-icons/LICENSE.
import type {Badge} from './extracts'
import type {Group} from './loot'

export type IconKey=Group|Badge|'player'|'transit'|'lock'|'needs'|'pinned'|'btr'
const artwork={
 pmc:'extract_pmc',scav:'extract_scav',shared:'extract_shared',lock:'lock',
 safe:'container_safe',jacket:'container_jacket',computer:'container_pc-block',
 weapon:'container_weapon-box',medical:'container_medcase',tools:'container_toolbox',
 cache:'container_buried-barrel-cache',drawer:'container_drawer',bags:'container_duffle-bag',
 transit:'extract_transit',btr:'btr_stop',player:'player-position',needs:'quest_item',
 other:'container_crate',loose:'loose_loot'
} satisfies Record<Exclude<IconKey,'unknown'|'dual'|'pinned'>,string>
const palette={pmc:[59,193,111],scav:[245,131,49],shared:[50,196,231]}
const registry=new Map<IconKey,{src:string;tile:HTMLCanvasElement}>()
function canvas(){
 const c=document.createElement('canvas')
 c.width=c.height=60
 return c
}
async function source(key:keyof typeof artwork){
 const image=new Image()
 image.src='./tarkov-icons/'+artwork[key]+'.png'
 await image.decode()
 const tile=canvas(),ctx=tile.getContext('2d')!
 ctx.imageSmoothingQuality='high'
 ctx.drawImage(image,0,0,60,60)
 if(key==='pmc'||key==='shared'||key==='scav'){
  const pixels=ctx.getImageData(0,0,60,60),d=pixels.data
  const [r,g,b]=palette[key]
  for(let i=0;i<d.length;i+=4){
   const hi=Math.max(d[i],d[i+1],d[i+2]),lo=Math.min(d[i],d[i+1],d[i+2])
   if(hi-lo<18)continue
   const k=(hi-lo)/(key==='scav'?224:231)
   d[i]=lo+r*k;d[i+1]=lo+g*k;d[i+2]=lo+b*k
  }
  ctx.putImageData(pixels,0,0)
 }
 register(key,tile)
}
function register(key:IconKey,tile:HTMLCanvasElement){
 registry.set(key,{src:tile.toDataURL(),tile})
}
async function prepare(){
 await Promise.all((Object.keys(artwork) as (keyof typeof artwork)[]).map(key=>source(key).catch(()=>{})))
 for(const key of Object.keys(artwork) as (keyof typeof artwork)[]){
  if(!registry.has(key))register(key,registry.get('loose')?.tile??canvas())
 }
 const both=canvas(),ctx=both.getContext('2d')!
 ctx.drawImage(mapSprite('pmc'),0,0,30,60,0,0,30,60)
 ctx.drawImage(mapSprite('scav'),30,0,30,60,30,0,30,60)
 register('dual',both)
 const neutral=canvas(),gray=neutral.getContext('2d')!
 gray.filter='grayscale(1)'
 gray.drawImage(mapSprite('shared'),0,0)
 register('unknown',neutral)
 register('pinned',mapSprite('loose'))
}
let pending:Promise<void>|undefined
export function loadIcons(){return pending??=prepare()}
export function iconURL(key:IconKey){return registry.get(key)!.src}
export function mapSprite(key:IconKey){return registry.get(key)!.tile}

// Reuse the MIT player glyph. Only its coloured silhouette varies by spawn role.
const spawnTiles=new Map<string,HTMLCanvasElement>()
export function spawnSprite(role:string){
 const hit=spawnTiles.get(role)
 if(hit)return hit
 const tile=canvas(),ctx=tile.getContext('2d')!
 ctx.drawImage(mapSprite('player'),0,0)
 const pixels=ctx.getImageData(0,0,60,60),d=pixels.data
 const rgb=role==='spawn-boss'?[241,94,75]:role==='spawn-scav'?[235,170,65]:[120,188,91]
 for(let i=0;i<d.length;i+=4){
  const hi=Math.max(d[i],d[i+1],d[i+2]),lo=Math.min(d[i],d[i+1],d[i+2])
  if(hi-lo<18)continue
  for(let j=0;j<3;j++)d[i+j]=lo+(hi-lo)*rgb[j]/255
 }
 ctx.putImageData(pixels,0,0)
 spawnTiles.set(role,tile)
 return tile
}
