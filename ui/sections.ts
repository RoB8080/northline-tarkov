import type {World,Vec} from './types.ts'
import {box,contains} from './model.ts'
import {focusRay} from './focus-ray.ts'

import {connect,type Portal} from './links.ts'
type Patch={polygon:Vec[][][];y:number}
export type Level={openApron?:boolean;sealedAt?:(x:number,z:number,y?:number)=>boolean;paired?:Map<number,number>;connector?:boolean;links?:Map<number,number>;subsurface?:boolean;sheet?:string;floor_patches?:Patch[];ceiling_patches?:Patch[];ordinal:number;label:string;floor_y:number;ceiling_y:number;focus_footprint?:Vec[][][];footprint?:unknown}
type Section={selectable?:boolean;accessible?:boolean;exterior_only?:boolean;cut_rocks_on_select?:boolean;cut_below_ordinal?:number;cut_terrain_on_select?:boolean;subsurface_ids?:string[];kind?:string;cover_indices?:number[];footprint?:Vec[][][];building_id:string;levels:Level[];name?:string;name_en?:string}
export type Cap={building_id:string;bottom_y:number;top_y:number;is_cap:boolean;id?:string;surface_id?:string;footprint?:unknown;polygon?:unknown}
export type Door={polygon:Vec[][][];bottom_y:number;top_y:number;state:string;source:string;building_id:string|null;ordinal:number|null;layer?:string}
export type Sealed={polygon:Vec[][][];floor_y:number;building_id:string}
export type Sections={entrance_boundaries?:{leaves?:string[];layer:string;floor_y:number;polygon:[number,number][][][];clearance:string;state:string}[];links?:{a:Portal['from'];b:Portal['to']}[];portals?:(Portal|Door)[];sealed_regions?:Sealed[];schema_version?:number;background?:Section[];buildings:Section[];surfaces?:Cap[];shells_and_caps?:Cap[];underground_facilities?:Section[]}
export type Site={playable_top_y?:number;sealed?:Sealed[];covers?:Vec[][][];cut?:{terrain:boolean;rocks:boolean;below:number;footprint:Vec[][][]};terrainCut?:Vec[][][];id:number;key:string;name:string;en:string;rings:Vec[][];bounds:Vec;levels:Level[]}
type XZ={x:number;z:number}
// Eye-to-target distance in metres, independent of the CSS viewport size.
export const focusDistance={enter:210,exit:240}
export function hasUnderground(data:World,relief?:{building_sections?:Sections;subsurface?:{layers:unknown[]};street?:{B1:unknown[]}}){
 const meta=relief?.building_sections??data.sections
 const below=(s:Section)=>s.levels.some(l=>l.ordinal<0)
 return !!(relief?.subsurface?.layers.length||relief?.street?.B1.length||
  meta?.buildings.some(below)||meta?.underground_facilities?.some(below)||
  data.raster?.floors.some(f=>f<0)||data.features.some(f=>f.kind==='floor'&&f.level<0))
}
const facilityNames:Record<string,string>={zb014:'ZB-014',zb016:'ZB-016',tunnel:'公路隧道',scav_bunker:'拾荒者地堡',mountain_cache:'山地储藏室',peak_shelter:'山顶避难所',chalet:'木屋',oldgas:'旧加油站',zb1011:'ZB-1011',zb1012:'ZB-1012'}
const names:Record<string,string>={tunnel:'Road Tunnel',mountain_cache:'Mountain Cache',peak_shelter:'Peak Shelter',scav_bunker:'Scav Bunker',oldgas:'Old Gas Station',chalet:'Chalet',dorm3:'Three-story dorms',dorm2:'Two-story dorms',fort:'Fortress',gas:'New gas station',red:'Big Red',labx:'Crackhouse',power:'Power Station',chem:'Chemical Plant',treat:'South treatment',treatN:'North treatment',frame:'Construction',pump:'Pump station',link:'Skybridge',west:'West Wing',east:'East Wing',admin:'Administration',bp:'Black Pawn',wp:'White Pawn',bn:'Black Knight',wn:'White Knight',bb:'Black Bishop',wb:'White Bishop',king:'King',dome:'Radar Dome',mall:'ULTRA',mall_power:'Power station',factory:'Factory',maze:'Labyrinth',terra:'TerraGroup',office:'Kyshperski',pine:'Pinewood',con:'Concordia',tower:'Lighthouse',hotel:'Hotel',hydro:'Power station',weather:'Weather Station',pier:'Pier Office',lex:'LexOs',school:'School',chek:'Chek 15'}
export function ringsOf(raw:unknown):Vec[][]{
 if(!Array.isArray(raw)||!raw.length)return []
 if(typeof raw[0]?.[0]==='number')return raw.length>=3?[raw]:[]
 return raw.flatMap(ringsOf)
}
export function sitesOf(data:World,meta:Sections|undefined=data.sections,underground?:import("./reserve-detail").Underground){
 const hosts=data.features.filter(f=>f.group.startsWith('Buildings/'))
 const defs=[...meta?.buildings??[],...meta?.underground_facilities??[]]
 const sites:Site[]=[]
 const add=(id:number,key:string,name:string,base:Vec[][],spec?:Section)=>{
  // Only affirmative exterior-only evidence suppresses selection. An
  // unknown entrance, key lock or underground-only access is not a seal.
  if(spec?.exterior_only||spec?.accessible===false||spec?.selectable===false)return
  const ys=new Map<number,number[]>()
  if(!spec)for(const f of data.features){
   if(f.bid!==id||!f.level||!['floor','walls','full_wall','stairs','shaft'].includes(f.kind))continue
   const y=f.altitude??f.baseY
   if(y==null)continue
   if(!ys.has(f.level))ys.set(f.level,[])
   ys.get(f.level)!.push(y)
  }
  const planes=[...ys].sort(([a],[b])=>a-b).map(([n,v])=>({ordinal:n,label:n<0?'B'+(-n):n+'F',floor_y:v.sort((a,b)=>a-b)[v.length>>1]}))
  const levels:Level[]=spec?spec.levels.filter(l=>l.focus_footprint?.length!==0).map(l=>
   ({...l,footprint:l.focus_footprint??l.footprint})).sort((a,b)=>a.floor_y-b.floor_y):planes.map((p,i)=>({...p,ceiling_y:planes[i+1]?.floor_y??p.floor_y+3}))
  const sealed=meta?.sealed_regions?.filter(r=>r.building_id===key)
  const terrainCut=spec?.cut_terrain_on_select?spec.footprint:undefined
  const cut=spec?.footprint&&(terrainCut||spec.cut_rocks_on_select||spec.cut_below_ordinal!=null)?
   {terrain:!!terrainCut,rocks:spec.cut_rocks_on_select??!!terrainCut,below:spec.cut_below_ordinal??0,footprint:spec.footprint}:undefined
  if(spec?.subsurface_ids?.length&&levels.length){
   const links=underground?.layers.filter(([id])=>spec?.subsurface_ids?.includes(id))??[]
   for(const [label,y,polygons] of links.sort((a,b)=>b[1]-a[1])){
    const upper=levels[0]
    if(y>=upper.floor_y)continue
    levels.unshift({ordinal:Math.min(0,upper.ordinal)-1,label,floor_y:y,ceiling_y:upper.floor_y,
     subsurface:true,sheet:label,footprint:polygons})
   }
  }
  const outlines=levels.flatMap(l=>ringsOf(l.footprint)),rings=outlines.length?outlines:base
  if(!levels.length||!rings.length)return
  if(levels.some(l=>!l.ordinal||!(l.ceiling_y>l.floor_y)))throw Error('Invalid building levels '+key)
  const en=spec?.name_en??(key.startsWith('auto_')||key.startsWith('island_')?'Building '+id:key==='gz_underground'?'Underground':undefined)??(data.key==='streets-of-tarkov'&&key==='mall'?'Klimova Mall':names[key]??(key.startsWith('zb')?facilityNames[key]:undefined)??(/^[\x20-\x7e]+$/.test(name)?name:key)).replaceAll('_',' ')
  const hangar=levels.some(l=>l.subsurface)
  sites.push({id,key,cut,terrainCut,sealed,name:spec?.name??facilityNames[key]??(hangar?'地堡机库':name),en:hangar?'Bunker Hangar':en,levels,rings,bounds:box(rings.flat())})
 }
 hosts.forEach((f,i)=>{
  const name=f.group.slice(10),key=f.tower??name
  add(i+1,key,name,f.rings,defs.find(s=>s.building_id===key))
 })
 for(const def of defs)if(!hosts.some(f=>(f.tower??f.group.slice(10))===def.building_id))add(hosts.length+1+defs.indexOf(def),def.building_id,def.building_id,[],def)
 // A surveyed underground network can span multiple buildings. Its sheet
 // suffixes identify patches at different elevations, not separate storeys.
 const linked=new Set(sites.flatMap(s=>s.levels.filter(l=>l.subsurface).map(l=>l.sheet)))
 const networks=new Map<string,NonNullable<typeof underground>['layers']>()
 for(const layer of underground?.layers??[]){
  const [id,,paths]=layer
  if(linked.has(id)||!paths.length)continue
  const group=id.replace(/-\d+$/,'')
  if(!networks.has(group))networks.set(group,[])
  networks.get(group)!.push(layer)
 }
 let nextId=hosts.length+defs.length
 for(const [group,layers] of networks){
  const footprint=layers.flatMap(a=>a[2]),rings=footprint.flat().filter(r=>r.length>=3)
  if(!rings.length)continue
  const floor_y=Math.min(...layers.map(a=>a[1]))
  const patches=layers.map(([,y,polygon])=>({polygon,y}))
  const key='subsurface:'+group
  const suffix=/^b\d+$/i.test(group)?'':' '+group.toUpperCase()
  sites.push({id:++nextId,key,name:'地下工事'+suffix,en:'Underground'+suffix,
   rings,bounds:box(rings.flat()),terrainCut:footprint,
   cut:{terrain:true,rocks:true,below:0,footprint},
   levels:[{ordinal:-1,label:'B1',subsurface:true,sheet:key,footprint,floor_y,ceiling_y:floor_y+3,
    floor_patches:patches,ceiling_patches:patches.map(({polygon,y})=>({polygon,y:y+3}))}]})
 }
 const owners=new Map(sites.map(s=>[s.key,s]))
 for(const f of data.features){
  if(f.kind!=='cover'||!f.tower||!f.triangles?.length)continue
  const owner=owners.get(f.tower)
  if(owner){
   if(f.feature==='facade'&&f.playable_top_y!=null)owner.playable_top_y=Math.max(owner.playable_top_y??-Infinity,f.playable_top_y)
   if(f.feature!=='portal_leaf')(owner.covers??=[]).push(f.triangles)
  }
 }
 const portals:Portal[]=(meta?.portals??[]).filter((p):p is Portal=>'from' in p&&'to' in p)
 for(const {a,b} of meta?.links??[])portals.push({from:a,to:b})
 if(underground){
  // Resolve the original measured sheet IDs before projecting a connection
  // into local storeys. A network B1 may meet a neighbouring hangar B2.
  const endpoints=new Map<string,Portal['from']>()
  for(const site of sites)for(const l of site.levels)if(l.subsurface&&l.sheet){
   endpoints.set(l.sheet,{building_id:site.key,ordinal:l.ordinal})
  }
  for(const [group,layers] of networks){
   const owner=endpoints.get('subsurface:'+group)
   if(owner)for(const [id] of layers)endpoints.set(id,owner)
  }
  for(const [,pair] of [...underground.flights??[],...underground.slopes??[]]){
   if(pair.length!==2||!pair[0]||!pair[1])continue
   const from=endpoints.get(pair[0]),to=endpoints.get(pair[1])
   if(from&&to&&from.building_id!==to.building_id)portals.push({from,to})
  }
 }
 connect(sites,data.features,ringsOf,portals)
 return sites
}
function floorContains(footprint:unknown,p:XZ){
 if(!Array.isArray(footprint))return true
 if(typeof footprint[0]?.[0]==='number')return contains([p.x,p.z],footprint)
 return inside(typeof footprint[0]?.[0]?.[0]==='number'?[footprint]:footprint,p)
}
export function distance(b:Site,p:XZ){
 let closest=Infinity
 const network=b.levels.every(l=>l.subsurface)&&b.terrainCut
 if(network&&inside(network,p))return 0
 for(const ring of b.rings){
  if(!network&&contains([p.x,p.z],ring))return 0
  let prev=ring[ring.length-1]
  for(const q of ring){
   const dx=q[0]-prev[0],dz=q[1]-prev[1],x=p.x-prev[0],z=p.z-prev[1]
   const t=Math.max(0,Math.min(1,(x*dx+z*dz)/(dx*dx+dz*dz||1)))
   closest=Math.min(closest,Math.hypot(x-t*dx,z-t*dz));prev=q
  }
 }
 return closest
}
const inside=(polys:Vec[][][],p:XZ)=>polys.some(poly=>poly.length&&contains([p.x,p.z],poly[0])&&!poly.slice(1).some(r=>contains([p.x,p.z],r)))
export function sealedAt(site:Site,p:XZ,ordinal?:number){
 const level=site.levels.find(l=>l.ordinal===(ordinal??1))
 if(level?.sealedAt?.(p.x,p.z))return true
 if(!site.sealed?.length)return false
 return !!level&&site.sealed.some(r=>Math.abs(r.floor_y-localLevel(level,p).floor_y)<.45&&inside(r.polygon,p))
}
export function localLevel(l:Level,p:XZ){
 const at=(patches?:Patch[])=>patches?.find(a=>inside(a.polygon,p))?.y
 const floor_y=at(l.floor_patches)??l.floor_y,ceiling=at(l.ceiling_patches)??l.ceiling_y
 return {...l,floor_y,ceiling_y:ceiling>floor_y?ceiling:l.ceiling_y}
}
// Spawns are surveyed points, not floor labels from the previous renderer.
// Match the closest supporting floor inside its own footprint (including holes).
export function spawnLevel(sites:Site[],p:XZ&{y:number}){
 let bid:number|undefined,floor=1,best=Infinity
 for(const site of sites){
  const [x,z,X,Z]=site.bounds
  if(p.x<x||p.x>X||p.z<z||p.z>Z)continue
  for(const level of site.levels){
   const l=localLevel(level,p)
   if(p.y<l.floor_y-.65||p.y>l.ceiling_y+.2)continue
   const delta=Math.abs(p.y-l.floor_y)
   if(delta>=best||!Array.isArray(l.footprint)||!inside(l.footprint,p)||l.sealedAt?.(p.x,p.z,p.y))continue
   best=delta;bid=site.id;floor=l.ordinal
  }
 }
 return {bid,floor}
}
export function matchLevel(site:Site,y:number,previous?:number,p?:XZ){
 const inPlace=p?site.levels.filter(l=>l.sheet&&inside(l.footprint as Vec[][][],p)):[]
 const levels=p?(inPlace.length?inPlace:site.levels).map(l=>localLevel(l,p)):site.levels
 const prev=levels.find(l=>l.ordinal===previous)
 if(prev&&y>=prev.floor_y-.4&&y<=prev.ceiling_y+.4)return prev.ordinal
 const gap=(l:Level)=>Math.max(l.floor_y-y,y-l.ceiling_y,0)
 return levels.reduce((a,b)=>gap(b)<=gap(a)?b:a).ordinal
}
export const undergroundOnly=(s:Site)=>s.levels.every(l=>l.ordinal<0)
// Sample edges as well as corners: long straight facades can span an entire
// underground passage. Called only when the active cuts change.
export function clipGroundStoreys(sites:Site[],limits:Float32Array,removed:(x:number,z:number)=>boolean){
 function intersects(ring:Vec[]){
  let prev=ring.at(-1)!
  for(const p of ring){
   const dx=prev[0]-p[0],dz=prev[1]-p[1]
   const steps=Math.max(1,Math.ceil(Math.hypot(dx,dz)))
   for(let i=0;i<steps;i++)if(removed(p[0]+dx*i/steps,p[1]+dz*i/steps))return true
   prev=p
  }
  return false
 }
 for(const site of sites){
  if(limits[site.id]<0)continue
  const ground=site.levels.find(l=>l.ordinal===1)
  if(ground&&ringsOf(ground.footprint??site.rings).some(intersects))limits[site.id]=-1
 }
}
const initial=(s:Site)=>undergroundOnly(s)?undefined:s.levels.find(l=>l.ordinal===1)?.ordinal??s.levels.at(-1)!.ordinal
export function undergroundCuts(site:Site,ordinal:number){
 return site.levels.filter(l=>l.subsurface&&l.ordinal<=ordinal)
}
export function cutRegion(site:Site,ordinal:number){
 const l=site.levels.find(a=>a.ordinal===ordinal)
 if(!l||ordinal>=(site.cut?.below??0))return
 const linked=undergroundCuts(site,ordinal)
 const base=site.cut?.footprint
 const polygons=base?base.concat(linked.filter(a=>a.footprint!==base).flatMap(a=>a.footprint as Vec[][][])):
  l.sheet?l.footprint as Vec[][][]:site.rings.map(r=>[r])
 const y=Math.min(l.floor_y,...linked.map(a=>a.floor_y))
 return {polygons,terrain:site.cut?.terrain===false?1e6:y,rocks:site.cut?.rocks===false?1e6:y}
}
export class Slicer{
 sites:Site[]
 active?:Site
 locked=false
 cuts=new Map<number,number>()
 auto=new Map<number,number>()
 manual=new Map<number,{level:number;origin:XZ;surface?:boolean}>()
 player?:XZ&{y:number}
 preferred=0
 pending=0
 since=0
 private readonly cast:ReturnType<typeof focusRay>
 constructor(sites:Site[]){this.sites=sites;this.cast=focusRay(sites)}
 near(p:XZ,r:number){
  return this.sites.flatMap(b=>{
   const [l,t,h,u]=b.bounds
   if(p.x<l-r||p.x>h+r||p.z<t-r||p.z>u+r)return []
   const d=distance(b,p)
   return d<=r?[{b,d}]:[]
  }).sort((a,b)=>a.d-b.d)
 }
 pick(p:XZ,building?:string|number){
  const host=this.sites.find(s=>s.id===building||s.key===building)
  // A non-selectable exterior may overlap another room in plan.
  if(building&&!host)return
  if(host)return sealedAt(host,p,this.cuts.get(host.id))?undefined:host
  const hits=this.near(p,4).filter(({b})=>!sealedAt(b,p,this.cuts.get(b.id)))
  return hits.find(a=>a.d===0)?.b??hits.find(a=>undergroundOnly(a.b))?.b
 }
 private inspected?:Map<number,number>
 closeCut=false
 surfaceHold=false
 reset(){
  if(this.inspected){this.inspected=undefined;this.cuts=new Map()}
  this.closeCut=this.surfaceHold=false
  this.preferred=0;this.active=undefined;this.locked=false;this.pending=0;this.cuts.clear();this.auto.clear();this.manual.clear();this.player=undefined
 }
 get linkedCount(){
  return this.sites.filter(b=>this.cuts.has(b.id)&&!b.levels.find(l=>l.ordinal===this.cuts.get(b.id))?.connector).length
 }
 sync(site:Site,ordinal?:number){
  if(ordinal===undefined){this.cuts.clear();return}
  this.cuts=new Map(site.levels.find(l=>l.ordinal===ordinal)?.links??[[site.id,ordinal]])
 }
 lock(site?:Site){
  if(!site){this.reset();return}
  this.closeCut=this.surfaceHold=false
  this.pending=0;this.locked=true;this.active=site
  this.sync(site,this.cuts.get(site.id)??initial(site))
 }
 free(p:XZ&{range:number;y?:number;eye?:XZ&{y:number}},now:number,onlyBelow=false){
  const previous=this.active
  this.focus(p,now,onlyBelow)
  const b=this.active
  if(previous!==b)this.closeCut=this.surfaceHold=false
  if(!b||!p.eye||this.locked||this.surfaceHold||!undergroundOnly(b))return
  if(!this.closeCut&&this.cuts.has(b.id))return
  // Only enter an actual room under the target. Upper service rooms can be far away.
  const top=b.levels.at(-1)!
  // Slant distance in metres. Hold until farther out: cutting changes the aim height.
  const near=this.closeCut?p.range<60:p.range<45&&p.eye.y<=localLevel(top,p).ceiling_y+13
  const room=near&&distance(b,p)===0&&[...b.levels].reverse().find(l=>
   floorContains(l.footprint,p)&&!l.sealedAt?.(p.x,p.z))
  if(room&&this.cuts.get(b.id)!==room.ordinal)this.sync(b,room.ordinal)
  if(!room&&this.closeCut)this.cuts.clear()
  this.closeCut=!!room
 }
 // Free camera focus controls just the rail. Its storeys come from the
 // session table, not from the previous focus or its neighbour links.
 inspect(p:Parameters<Slicer['free']>[0],now:number,cuts:Map<number,number>,picked?:Site){
  if(this.player||this.locked)this.reset()
  if(picked){this.active=picked;this.pending=0}
  else this.focus(p,now,false,true)
  if(this.active&&!cuts.has(this.active.id))this.active=undefined
  if(this.inspected!==cuts){
   this.inspected=cuts
   this.cuts=new Map(cuts)
  }
 }
 private focus(p:XZ&{range:number;y?:number;eye?:XZ&{y:number}},now:number,onlyBelow:boolean,independent=false){
  if(this.player)this.reset()
  if(this.locked)return
  const entering=p.range<focusDistance.enter
  const holding=this.active&&p.range<focusDistance.exit
  const hit=!onlyBelow&&p.eye&&p.y!=null&&(entering||holding)
   ?this.cast(p.eye,{x:p.x,y:p.y,z:p.z},entering?undefined:this.active):undefined
  // Prefer an annex inside a larger upper-level footprint after the usual dwell.
  const area=({bounds:[x,z,u,v]}:Site)=>(u-x)*(v-z)
  const nearby=entering&&!hit?this.near(p,4).filter(({b})=>!onlyBelow||undergroundOnly(b)):[]
  const rank=(s:Site)=>Number(s.levels.every(l=>l.subsurface))
  const compare=(a:Site,b:Site)=>rank(a)-rank(b)||area(a)-area(b)
  const candidate=hit??nearby.filter(a=>a.d===0).sort((a,b)=>compare(a.b,b.b))[0]?.b??nearby[0]?.b
  const b=candidate&&!sealedAt(candidate,p,this.cuts.get(candidate.id))?candidate:undefined
  if(this.active&&holding&&!sealedAt(this.active,p,this.cuts.get(this.active.id))&&(hit===this.active||distance(this.active,p)<=8)){
   const holdBelow=!independent&&(this.cuts.get(this.active.id)??0)<0
   if(!b||b===this.active||holdBelow||!hit&&(distance(b,p)>0||distance(this.active,p)===0&&compare(b,this.active)>=0)){this.pending=0;return}
  }else{this.active=undefined;if(!independent)this.cuts.clear()}
  if(!b){this.pending=0;return}
  if(this.pending!==b.id){this.pending=b.id;this.since=now}
  if(now-this.since>=180){
   this.active=b;this.pending=0
   if(!independent)this.sync(b,initial(b))
  }
 }
 follow(p:XZ&{y:number},radius=20){
  if(!this.player)this.reset()
  this.player=p
  const list=this.near(p,Math.max(18,Math.min(radius,25))).filter(({b})=>!sealedAt(b,p,matchLevel(b,p.y,this.auto.get(b.id),p)))
  const next=new Map<number,number>()
  this.cuts.clear()
  for(const {b} of list){
   const level=matchLevel(b,p.y,this.auto.get(b.id),p)
   next.set(b.id,level)
   const o=this.manual.get(b.id)
   if(o&&Math.hypot(p.x-o.origin.x,p.z-o.origin.z)>8)this.manual.delete(b.id)
  }
  const gap=(b:Site)=>{
   const l=localLevel(b.levels.find(a=>a.ordinal===next.get(b.id))!,p)
   return Math.max(0,l.floor_y-p.y,p.y-l.ceiling_y)
  }
  list.sort((a,b)=>a.d-b.d||gap(a.b)-gap(b.b))
  this.auto=next
  for(const id of this.manual.keys())if(!next.has(id))this.manual.delete(id)
  if(!next.has(this.preferred))this.preferred=0
  this.active=list.find(a=>this.preferred===a.b.id)?.b??list.find(a=>this.manual.has(a.b.id))?.b??list[0]?.b
  this.expandFollow()
 }
 private expandFollow(){
  // Derive linked cuts afresh so switching back never leaves a stale cut.
  this.cuts.clear()
  for(const [id,level] of this.auto){
   const manual=this.manual.get(id)
   if(manual?.surface)continue
   const b=this.sites.find(s=>s.id===id)!
   if(!manual&&this.player&&undergroundOnly(b)&&this.player.y>=Math.max(...b.levels.map(l=>localLevel(l,this.player!).ceiling_y)))continue
   this.cuts.set(id,manual?.level??level)
  }
  const site=this.active
  if(!site)return
  const active=site.levels.find(l=>l.ordinal===this.cuts.get(site.id))
  for(const [id,l] of active?.paired??[])if(!this.manual.has(id))this.cuts.set(id,l)
 }
 choose(level:number){
  const site=this.active
  if(!site?.levels.some(l=>l.ordinal===level))return
  if(this.player)this.manual.set(site.id,{level,origin:{...this.player}})
  else {this.closeCut=this.surfaceHold=false;return this.sync(site,level)}
  this.expandFollow()
 }
 surface(){
  const b=this.active
  if(!b||!undergroundOnly(b))return
  if(this.player){
   this.manual.set(b.id,{level:b.levels.at(-1)!.ordinal,surface:true,origin:{...this.player}})
   this.expandFollow()
  }else {this.closeCut=false;this.surfaceHold=true;this.cuts.clear()}
 }
 step(by:number){
  const b=this.active
  if(!b)return
  const idx=this.cuts.has(b.id)?b.levels.findIndex(l=>l.ordinal===this.cuts.get(b.id)):b.levels.length
  if(idx+by===b.levels.length)return this.surface()
  const next=b.levels[idx+by]
  if(next)this.choose(next.ordinal)
 }
}
