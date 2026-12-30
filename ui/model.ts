import {localLevel} from './sections.ts'
import {reliefFor} from './relief.ts'
import type {World,Vec,Position} from './types.ts'
// Gameplay coordinates stay in metres. Flip X only at the Three scene boundary.
export const deck = (f:number) => f < 0 ? -3.55 : (f-1)*3.55
export const floorName = (f:number) => f < 0 ? 'B1' : f===1.5?'夹层':f+'F'
// Local storey labels may differ from the ordinal used by clipping and navigation.
export function goalLocation(g:{place:string;floor:number;floor_label?:string;approachFloor?:number}){
 const level=g.approachFloor==null?g.floor_label??floorName(g.floor):floorName(g.approachFloor)
 return level===g.place?level:g.place+'　'+level
}
export const clamp = (x:number,a:number,b:number) => Math.max(a,Math.min(b,x))
export function contains([x,z]:Vec,ring:Vec[]) {
  let inside=false
  for (let i=0,j=ring.length-1;i<ring.length;j=i++) {
    const [a,b]=ring[i], [c,d]=ring[j]
    if ((b>z)!=(d>z) && x<(c-a)*(z-b)/(d-b)+a) inside=!inside
  }
  return inside
}
export function box(ring:Vec[]) {
  const xs=ring.map(p=>p[0]),zs=ring.map(p=>p[1])
  return [Math.min(...xs),Math.min(...zs),Math.max(...xs),Math.max(...zs)]
}
const inBox=([x,z]:Vec,[l,t,r,b]:Vec,margin=0)=>x>=l-margin&&x<=r+margin&&z>=t-margin&&z<=b+margin
const names:[number,number,string][]=[
 [183,168,'三层宿舍'],[230,150,'二层宿舍'],[569,-69,'USEC 仓库'],
 [200,-126,'新烂尾'],[203,-15,'老烂尾'],[581,5,'军事检查站'],
 [-210,-119,'大红仓库'],[338,-65,'开关仓库'],[410,30,'新加油站']
]
export function model(data:World) {
  const buildings=data.features.filter(f=>f.group.startsWith('Buildings/')).map((f,i)=>{
    const ring=f.rings[0], bounds=box(ring)
    const label=(data.key==='customs'?names:[]).find(([x,z])=>inBox([x,z],bounds))
    return {id:i+1,ring,bounds,name:data.key?.endsWith('factory')?'工厂':data.key==='the-lab'?'实验室':data.key==='the-labyrinth'?'迷宫':label?.[2]||'建筑 '+String(i+1).padStart(2,'0'),levels:new Set([1])}
  })
  const byPoint=(p:Vec)=>buildings.find(b=>inBox(p,b.bounds)&&contains(p,b.ring))
  // Match each surveyed building once by first-floor overlap, independent of SVG ordering.
  const hosts=new Map<string,typeof buildings[number]>()
  data.features.filter(f=>f.group.startsWith('Buildings/')).forEach((f,i)=>{
    if(f.tower){
      hosts.set(f.tower,buildings[i])
      buildings[i].name=data.author==='Northline'&&f.kind==='extent'?f.group.slice('Buildings/'.length):f.tower==='mall'?'ULTRA':'发电站'
    }
  })
  // A survey sheet can span several legacy building IDs. Keep their independent masks.
  const city=data.key?.startsWith('ground-zero')||data.key==='streets-of-tarkov'
  if(!city)for(const f of data.features)if(f.tower&&!hosts.has(f.tower)&&f.level===1&&f.kind==='floor'){
    const pts=f.rings[0]
    const host=buildings.map(b=>({b,n:pts.filter(p=>inBox(p,b.bounds,.5)&&contains(p,b.ring)).length}))
      .sort((a,b)=>b.n-a.n)[0]
    if(host?.n&&!hosts.has(f.tower))hosts.set(f.tower,host.b)
  }
  for (const f of data.features) {
    if(!f.level)continue
    const host=f.tower?hosts.get(f.tower):undefined
    if(f.kind==='cover'){f.bid=host?.id??0;continue}
    if(host){
      f.bid=host.id
      if(f.kind==='floor')host.levels.add(f.level)
      continue
    }
    const counts=new Map<typeof buildings[number],number>()
    for(const p of f.rings[0]){
      const b=byPoint(p)
      if(b)counts.set(b,(counts.get(b)||0)+1)
    }
    const b=[...counts].sort((a,b)=>b[1]-a[1])[0]?.[0]
    const [l,t,r,bm]=box(f.rings[0])
    const parent=b||buildings.find(a=>inBox([(l+r)/2,(t+bm)/2],a.bounds,.65))
    f.bid=parent?.id||0
    if(f.kind==='floor'||f.kind==='locked')parent?.levels.add(f.level)
  }
  // A surveyed building keeps its own vertical datum.
  // Two treatment buildings share one upstream footprint, but have different decks.
  const decks=new Map<string,Map<number,number>>()
  const sites=new Map<number,Map<string,Vec>>()
  const surveyedMap=['customs','woods','lighthouse','shoreline','interchange','ground-zero','ground-zero-21','streets-of-tarkov'].includes(data.key)
  const survey=new Map<string,{bounds:Vec;layers:Map<number,number>}>()
  if(data.key==='customs'||surveyedMap){
    for(const f of data.features)if(f.tower&&f.baseY!=null&&f.kind!=='cover'){
      if(!decks.has(f.tower))decks.set(f.tower,new Map())
      decks.get(f.tower)!.set(f.level,f.baseY)
      if(!sites.has(f.bid))sites.set(f.bid,new Map())
      if(surveyedMap&&f.kind==='floor'&&f.altitude!=null){
        const site=survey.get(f.tower)??{bounds:[Infinity,Infinity,-Infinity,-Infinity],layers:new Map<number,number>()}
        const [a,b,c,d]=site.bounds,[x,z,u,v]=box(f.rings.flat())
        site.bounds=[Math.min(a,x),Math.min(b,z),Math.max(c,u),Math.max(d,v)]
        site.layers.set(f.level,f.altitude)
        survey.set(f.tower,site)
      }
      if(f.kind==='floor'&&(f.level===1||f.tower==='link')){
        const bounds=sites.get(f.bid)!.get(f.tower)
        const ext=box(f.rings.flat())
        sites.get(f.bid)!.set(f.tower,bounds?box([[bounds[0],bounds[1]],[bounds[2],bounds[3]],[ext[0],ext[1]],[ext[2],ext[3]]]):ext)
      }
    }
    for(const f of data.features)if(!f.tower&&f.level&&sites.has(f.bid)){
      if(f.kind==='locked')f.baseY=siteDeck(f.bid,f.level,f.rings[0][0][0],f.rings[0][0][1])
      if(f.kind==='stairs'||f.kind==='floor'){
        if(!city||f.bid&&localSite(...center(f.rings[0])))f.navOnly=true
      }
    }
  }
  function siteDeck(id:number,floor:number,x:number,z:number){
    const list=sites.get(id)
    if(list)for(const [key,bounds] of list)if(list.size===1||inBox([x,z],bounds))return decks.get(key)?.get(floor)
  }
  const heights=new Map<number,Map<number,number>>()
  for(const f of data.features)if(f.baseY!=null&&f.bid&&f.kind!=='cover'){
    if(!heights.has(f.bid))heights.set(f.bid,new Map())
    heights.get(f.bid)!.set(f.level,f.baseY)
  }
  function center(ring:Vec[]):[number,number]{
    const [x,z,u,v]=box(ring)
    return [(x+u)/2,(z+v)/2]
  }
  function localSite(x:number,z:number){
    for(const [key,site] of survey)if(inBox([x,z],site.bounds,.25))return key
  }
  const terrain=reliefFor(data.relief)
  const specs=terrain?.m.building_sections?.buildings
  // Section records can move to background or change order on a map refresh.
  // Only the current extent table assigns render IDs.
  const sections=specs?.flatMap(b=>{
    const owner=hosts.get(b.building_id)
    if(!owner||b.selectable===false||b.accessible===false||b.exterior_only)return []
    return b.levels.map(l=>({id:owner.id,l,areas:((l.focus_footprint??l.footprint) as Vec[][][]).map(poly=>({poly,bounds:box(poly[0])}))}))
  })
  function sectionAt(x:number,z:number,floor?:number,near?:number){
    const pt=[x,z]
    let result:{id:number;floor:number;y:number}|undefined,best=Infinity
    for(const s of sections??[]){
      if(floor!=null&&s.l.ordinal!==floor)continue
      if(!s.areas.some(({bounds,poly})=>inBox(pt,bounds)&&contains(pt,poly[0])&&!poly.slice(1).some(r=>contains(pt,r))))continue
      const l=localLevel(s.l,{x,z,y:near??undefined})
      const delta=near==null?0:Math.abs(l.floor_y-near)+(near<l.floor_y-.25||near>l.ceiling_y+.25?100:0)
      if(delta<best){result={id:s.id,floor:l.ordinal,y:l.floor_y};best=delta}
    }
    return result
  }
  const district=terrain?.city?data.features.filter(f=>f.kind==='floor'&&f.tower==='gz'&&f.level===1&&f.altitude!==22.8)
   .map(f=>({f,bounds:box(f.rings[0])})):[]
  const height=(floor:number,x:number,z:number,sourceY?:number)=>{
    if(data.sections&&sourceY!=null)return sourceY
    if(terrain){
      const pinned=terrain.anchor(x,z,sourceY)
      if(pinned!=null)return pinned
      if(sections){
       const local=sectionAt(x,z,floor,sourceY)
       const street=terrain.m.street?terrain.support(x,z,sourceY,floor):undefined
       if(street!=null&&(floor===1||floor<0)&&(!local||Math.abs(local.y-street)<.55||local.id===hosts.get('gz_underground')?.id))return street
       if(local)return local.y
       if(terrain.m.draw_terrain===false)return street??sourceY??(floor<0?14:22.8)
      }
      const site=localSite(x,z),slab=site?decks.get(site)?.get(floor):undefined
      if(terrain.m.draw_terrain===false){
       const support=terrain.support(x,z,sourceY,floor)
       if(sourceY!=null&&support!=null&&Math.abs(sourceY-support)<Math.abs(sourceY-(slab??Infinity)))return support
       return slab??support??sourceY??deck(floor)
      }
      if(floor<0&&terrain.m.subsurface&&sourceY==null){
       let closest:number|undefined
       for(const [,height,polygons] of terrain.m.subsurface.layers){
        if(height>0||!polygons.some(poly=>poly.reduce((inside,line)=>inside!==contains([x,z],line),false)))continue
        if(closest==null||height>closest)closest=height
       }
       if(closest!=null)return closest
      }
      if(floor<0)return slab??sourceY??(terrain.city?14.1:-12)
      if(terrain.city&&floor===1)for(const {f,bounds} of district){
       if(inBox([x,z],bounds)&&f.rings.reduce((inside,r)=>inside!==contains([x,z],r),false))return f.altitude!
      }
      if(sourceY!=null&&terrain.city&&floor===1){
       const support=terrain.support(x,z,sourceY)
       if(support!=null&&Math.abs(support-sourceY)<3)return support
      }
      const id=byPoint([x,z])?.id??0
      const surface=terrain.surface(x,z)
      if(terrain.city)return (floor===1&&surface!=null&&surface>17?surface:slab)??sourceY??22.8
      if((data.key==="customs"||data.key==="woods")&&slab==null&&sourceY!=null&&surface!=null&&sourceY>surface+2)return sourceY
      return slab??heights.get(id)?.get(floor)??surface??sourceY??terrain.m.minY
    }
    if(surveyedMap){
      const key=localSite(x,z)
      if(key)return decks.get(key)?.get(floor)??deck(floor)
    }
    if(!heights.size)return deck(floor)
    const id=byPoint([x,z])?.id??0
    return siteDeck(id,floor,x,z)??heights.get(id)?.get(floor)??deck(floor)
  }
  const elevation=({x,y,z}:Position)=>{
    if(sections){
      const level=sectionAt(x,z,undefined,y)
      if(level&&Math.abs(level.y-y)<3.5)return level.floor
    }
    const key=localSite(x,z)
    if(key){
      const layers=survey.get(key)!.layers
      // Item pivots are generally above the slab, with a small tolerance below.
      let selected=1,best=-Infinity
      for(const [level,h] of layers)if(y>=h-.25&&h>best){selected=level;best=h}
      return selected
    }
    const b=byPoint([x,z])
    if(terrain?.m.draw_terrain===false){
      const below=terrain.support(x,z,y,-1),above=terrain.support(x,z,y,1)
      if(below!=null&&below<0&&Math.abs(y-below)<2.5&&Math.abs(y-below)<Math.abs(y-(above??Infinity)))return -1
    }
    const ext=data.heights.filter(e=>y>=e.lo&&y<e.hi&&inBox([x,z],box([e.a,e.b])))
    // Resolve overlapping dormitory height intervals using the individual footprint.
    const match=ext.filter(e=>data.key==='interchange'||data.key==='reserve'||!b||b.levels.has(e.floor)||e.floor===4||e.floor===-1)
      .sort((a,b)=>b.floor-a.floor)[0]
    if(match)return match.floor
    if((!data.key||data.key==='customs')&&b?.levels.has(2)&&y>=3.1)return 2
    return 1
  }
  return {buildings,byPoint,elevation,height,sectionAt}
}

export const dampAngle=(a:number,b:number,k:number)=>a+Math.atan2(Math.sin(b-a),Math.cos(b-a))*k

export type Anchor=Position&{name:string;task:string;objective:string;keys:string[];candidate:boolean}
export type Lock=Position&{key:string}
export function markers(data:{points:Anchor[];locks:Lock[]},geo:ReturnType<typeof model>){
 const merged=new Map<string,import('./types.ts').Goal>()
 for(const p of data.points){
  const uid=[p.task,p.x,p.y,p.z].join('/')
  const b=geo.byPoint([p.x,p.z])
  const nearby=data.locks.filter(l=>Math.hypot(l.x-p.x,l.z-p.z)<8&&Math.abs(l.y-p.y)<2.1)
  const m:import('./types.ts').Goal=merged.get(uid)??{...p,uid,bid:b?.id||0,floor:geo.elevation(p),place:b?.name||'室外',nearby:[...new Set(nearby.map(l=>l.key))],objectives:[]}
  m.keys=[...new Set([...m.keys,...p.keys])]
  m.objectives.push(p.objective)
  merged.set(uid,m)
 }
 return [...merged.values()]
}

// Floor faces sit 4 cm above the nominal deck. Both renderers share the same tip.
export function beacon(floor:number,range:number,surface=deck(floor)+.04){
 const base=surface+.05
 return {base,tip:base+Math.max(2.25,range*.052),radius:Math.max(.48,range*.012)}
}
