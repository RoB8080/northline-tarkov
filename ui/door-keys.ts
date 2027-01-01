import {storage as preferencesStore} from './platform/storage.ts'
import type {POI} from './extracts.ts'
import type {Entry} from './item-index.ts'
import {localLevel,matchLevel,type Slicer} from './sections.ts'

export type Door=Exclude<POI,{type:'extract'}>
export type DoorIndex=Record<string,[string,number,number,number][]>
export type DoorGroup={id:string;doors:Door[];title:string;alias:string;terms:string[]}
export type Selection=string[]|null
const norm=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'').replaceAll('标记','符号')
export function groupDoors(pois:POI[],items:Entry[],en:boolean,positions:DoorIndex={},map=''){
 const byId=new Map(items.map(i=>[i.id,i]))
 const locations=new Map<string,string>()
 for(const [id,list] of Object.entries(positions))for(const [key,x,y,z] of list)if(key===map)locations.set([x,y,z].join(),id)
 const groups=new Map<string,DoorGroup>()
 for(const p of pois){
  if(p.type!=='lock')continue
  const raw=p.key||p.name||''
  let id=p.keyId||(/^[a-f\d]{24}$/i.test(raw)?raw:locations.get([p.x,p.y,p.z].join()))
  if(!id&&raw){
   const name=norm(raw)
   const match=items.filter(i=>i.name.some(n=>norm(n)===name))
   if(match.length===1)id=match[0].id
  }
  id||='unknown'
  if(!groups.has(id)){
   const i=byId.get(id),lang=en?1:0
   const title=i?.name[lang]??(id==='unknown'?(en?'Unknown / no key ID':'未知 / 无钥匙 ID'):id)
   const alias=i?.short[lang]??''
   groups.set(id,{id,title,alias:alias===title?'':alias,terms:[id,...i?.name??[],...i?.short??[]].map(norm),doors:[]})
  }
  const group=groups.get(id)!
  group.doors.push(p)
  group.terms.push(norm(raw))
 }
 const order=new Intl.Collator(en?'en':'zh-CN',{numeric:true})
 return [...groups.values()].sort((a,b)=>order.compare(a.alias||a.title,b.alias||b.title))
}
export function matchesKey(group:DoorGroup,query:string){
 const term=norm(query)
 return group.terms.some(t=>t.includes(term))
}
export const chosen=(keys:Selection,id:string)=>keys===null||keys.includes(id)
export function toggleKey(groups:DoorGroup[],keys:Selection,id:string){
 const next=groups.map(g=>g.id).filter(k=>chosen(keys,k)!==(k===id))
 return next.length===groups.length?null:next
}
const storageKey=(map:string)=>'northline.map.v1.keys.'+map
export function readKeys(map:string):Selection{
 try{
  const a=JSON.parse(preferencesStore.getItem(storageKey(map))??'null')
  if(Array.isArray(a)&&a.every(id=>typeof id==='string'))return a
 }catch{}
 return null
}
export function saveKeys(map:string,keys:Selection){
 try{
  if(keys===null)preferencesStore.removeItem(storageKey(map))
  else preferencesStore.setItem(storageKey(map),JSON.stringify(keys))
 }catch{}
}

// Door handles are surveyed in XYZ. Floor labels from older maps can be wrong
// where a basement overlaps a surface structure.
export function doorLevel(slicer:Slicer,p:Door){
 const candidates=slicer.near(p,4).flatMap(({b,d})=>{
  if(!b.levels.length)return []
  const preferred=p.y==null?p.floor:matchLevel(b,p.y,undefined,p)
  // At a doorway the handle can fall just outside the room polygon.
  // Prefer that polygon only among storeys which can actually contain it.
  return b.levels.flatMap(level=>{
   const l=localLevel(level,p)
   if(p.y==null)return level.ordinal===preferred?[{b,ordinal:level.ordinal,score:d}]:[]
   if(p.y<l.floor_y-.65||p.y>l.ceiling_y+.2)return []
   return [{b,ordinal:l.ordinal,score:d+(l.ordinal===preferred?0:.5)+Math.abs(p.y-l.floor_y-1)*.05}]
  })
 })
 return candidates.sort((a,b)=>a.score-b.score)[0]
}
