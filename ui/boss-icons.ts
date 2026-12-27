import {useEffect,useState} from 'react'
import {desktop} from './wiki'

// Snapshot mob IDs, kept separate from the localized labels and packaged MIT art.
const portraits:Record<string,string>={
 bossTagilla:'tagilla',bossBully:'reshala',bossKojaniy:'shturman',bossKnight:'knight',
 bossZryachiy:'zryachiy',bossSanitar:'sanitar',bossGluhar:'glukhar',bossKilla:'killa',
 bossBoar:'kaban',bossKolontay:'kollontay',bossPovadyr:'partisan'
}
export const bossSlug=(name:string)=>Object.hasOwn(portraits,name)?portraits[name]:undefined
const zh:Record<string,string>={tagilla:'塔吉拉',reshala:'雷沙拉',shturman:'施图尔曼',knight:'骑士',zryachiy:'兹里亚奇',
 sanitar:'萨尼塔',glukhar:'格鲁哈',killa:'基拉',kaban:'卡班',kollontay:'科隆泰',partisan:'游击队员'}
export function bossLabel(name:string,en:boolean){
 const labels=name.split(' / ').map(bossSlug).filter((s):s is string=>!!s)
 return [en?'Boss spawn':'首领出生点',labels.map(s=>en?s[0].toUpperCase()+s.slice(1):zh[s]).join(' / ')].join(' ').trim()
}
const tiles=new Map<string,HTMLCanvasElement>()
const requests=new Map<string,Promise<void>>()
export const bossPortrait=(slug?:string)=>slug?tiles.get(slug):undefined
async function load(slug:string){
 const core=desktop()
 let bytes:ArrayBuffer
 if(core)bytes=await core.invoke<ArrayBuffer>('boss_portrait',{slug})
 else{
  const url=import.meta.env.DEV?'/__dev/boss-portrait/'+slug:
   slug==='reshala'?'https://assets.tarkov.dev/reshala-portrait.webp':'https://tarkov.dev/images/bosses/'+slug+'-portrait.png'
  const res=await fetch(url,{credentials:'omit',redirect:'error',signal:AbortSignal.timeout(6500)})
  if(!res.ok)return
  bytes=await res.arrayBuffer()
 }
 if(bytes.byteLength>131072)return
 const image=await createImageBitmap(new Blob([bytes]))
 try{
  const tile=document.createElement('canvas')
  tile.width=tile.height=78
  const ctx=tile.getContext('2d')!
  ctx.beginPath();ctx.arc(39,39,39,0,Math.PI*2);ctx.clip()
  ctx.fillStyle='#292527';ctx.fillRect(0,0,78,78)
  const side=Math.min(image.width,image.height)
  ctx.drawImage(image,(image.width-side)/2,0,side,side,0,0,78,78)
  tiles.set(slug,tile)
 }finally{image.close()}
}
export function useBossIcons(ids:string[]){
 const [version,refresh]=useState(0)
 const key=[...new Set(ids)].join(',')
 useEffect(()=>{
  let active=true
  for(const slug of key.split(',')){
   if(!slug||tiles.has(slug))continue
   if(!requests.has(slug))requests.set(slug,load(slug).catch(()=>{}).finally(()=>requests.delete(slug)))
   requests.get(slug)!.then(()=>{if(active&&tiles.has(slug))refresh(v=>v+1)})
  }
  return ()=>{active=false}
 },[key])
 return version
}
