import {exitName} from './places.ts'
import type {Game} from './profile.ts'
import type {Bundle,Position} from './types.ts'

export type Faction='pmc'|'scav'|'shared'
export type Badge=Faction|'dual'|'unknown'
export interface ExitRecord{
 id:string;name:string;faction?:Faction;position:Position
 outline:Position[];top:number;bottom:number;size?:Position
 switchLabel?:string;singleUse?:boolean;switch:boolean|string;switches:string[];transferItem?:{item:string;count:number}
}
export type Exit=ExitRecord&{label:string;feeName?:string;coop:boolean}
export type ExitPOI=Position&{type:'extract';name:string;exits:Exit[]}
export type POI=ExitPOI|{type:'lock'|'stairs';keyId?:string;key?:string;y?:number;x:number;z:number;floor?:number;name:string}

export type ExitDelta={
 drop?:number[]
 add?:ExitPOI[]
 vehicles?:Record<number,Pick<Exit,'id'|'name'|'label'|'transferItem'|'feeName'>>
}
// Indices refer only to extraction POIs in this packet, never to locks or stairs.
export function modePois(bundle:Pick<Bundle,'pois'|'exitsByMode'|'extractFees'>,mode:Game):POI[]{
 const delta=bundle.exitsByMode?.[mode],drop=new Set(delta?.drop)
 const fees=bundle.extractFees?.[mode] // Older packs only provide fee overrides.
 const result:POI[]=[],sites=new Map<string,ExitPOI>()
 let index=0
 for(const p of [...bundle.pois,...(delta?.add??[])]){
  if(p.type!=='extract'){result.push(p);continue}
  const i=index++
  if(drop.has(i))continue
  const car=delta?.vehicles?.[i]
  const exits=car?[{...p.exits[0],...car}]:fees?p.exits.map(e=>Object.hasOwn(fees,e.id)?{...e,transferItem:fees[e.id]??undefined}:e):p.exits
  // A shared trigger can sit exactly on a faction trigger. Keep both polygons and one hit target.
  const key=[p.x,p.y,p.z,p.floor].join('/')
  const site=sites.get(key)
  if(site&&(site.exits.some(e=>e.faction==='shared')||exits.some(e=>e.faction==='shared'))){
   site.exits.push(...exits)
  }else{
   const copy={...p,name:car?.label??p.name,exits:[...exits]}
   sites.set(key,copy)
   result.push(copy)
  }
 }
 return result
}
function describeExit(e:Exit,en:boolean){
 const costs=e.transferItem
 const extra:string[]=[]
 if(costs){
  const count=costs.count.toLocaleString('en-US')
  extra.push(costs.item==='569668774bdc2da2298b4568'?'€'+count:(e.feeName||costs.item)+' ×'+count)
 }
 if(e.coop)extra.push('PMC 与 Scav 合作')
 // Customs shares a switch ID across all exits. An opaque reference alone is not a condition.
 if(e.switchLabel?.trim())extra.push(e.switchLabel.trim())
 else if(e.switch===true)extra.push('需启动开关')
 if(e.singleUse===true)extra.push('一次性')
 const tag=e.faction==='shared'?(e.coop?'':en?'Shared':'公共'):e.faction?.toUpperCase()
 return [[tag,e.label].filter(Boolean).join('　'),extra.join('，')].filter(Boolean).join('\n')
}
export function activeExits(poi:ExitPOI,on:string[],key='',en=false){
 const entries=poi.exits.filter(e=>on.includes(e.faction||'unknown'))
 if(!entries.length)return
 const badge:Badge=entries.some(e=>e.faction==='shared')?'shared':entries.length===2?'dual':entries[0].faction||'unknown'
 const anchor=entries.length===1?entries[0].position:poi
 return {exit:poi,type:'extract',floor:poi.floor,x:anchor.x,y:anchor.y,z:anchor.z,label:'',badge,title:entries.map(e=>describeExit({...e,label:exitName(key,e.name,en)??e.label},en)).join('\n')}
}
export function mapLabels(pois:POI[],on:string[],key='',en=false){
 const result:{x:number;z:number;floor?:number;type:string;label:string;title:string;badge?:Badge}[]=[]
 for(const p of pois){
  if(p.type==='extract'){
   const exit=activeExits(p,on,key,en)
   if(exit)result.push(exit)
  }else if(on.includes(p.type))result.push({...p,title:p.name,label:''})
 }
 return result
}
