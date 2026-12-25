import type {World,Vec,Position} from './types.ts'
// Gameplay coordinates stay in metres. Flip X only at the Three scene boundary.
export const deck = (f:number) => f < 0 ? -3.55 : (f-1)*3.55
export const floorName = (f:number) => f < 0 ? 'B1' : f===1.5?'夹层':f+'F'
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
 [200,-126,'要塞'],[203,-15,'骷髅楼'],[581,5,'军事检查站'],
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
      buildings[i].name=f.tower==='mall'?'ULTRA':'发电站'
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
    const host=f.tower&&hosts.get(f.tower)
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
  // Customs retains the indexed legacy graph for its surveyed portals and routes.
  // Two treatment buildings share one upstream footprint, but have different decks.
  const decks=new Map<string,Map<number,number>>()
  const sites=new Map<number,Map<string,Vec>>()
  const surveyedMap=['shoreline','interchange','ground-zero','ground-zero-21','streets-of-tarkov'].includes(data.key)
  const survey=new Map<string,{bounds:Vec;layers:Map<number,number>}>()
  if(data.key==='customs'||surveyedMap){
    for(const f of data.features)if(f.tower&&f.baseY!=null){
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
  for(const f of data.features)if(f.baseY!=null&&f.bid){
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
  const height=(floor:number,x:number,z:number)=>{
    if(surveyedMap){
      const key=localSite(x,z)
      if(key)return decks.get(key)?.get(floor)??deck(floor)
    }
    if(!heights.size)return deck(floor)
    const id=byPoint([x,z])?.id??0
    return siteDeck(id,floor,x,z)??heights.get(id)?.get(floor)??deck(floor)
  }
  const elevation=({x,y,z}:Position)=>{
    const key=localSite(x,z)
    if(key){
      const layers=survey.get(key)!.layers
      // Item pivots are generally above the slab, with a small tolerance below.
      let selected=1,best=-Infinity
      for(const [level,h] of layers)if(y>=h-.25&&h>best){selected=level;best=h}
      return selected
    }
    const b=byPoint([x,z])
    const ext=data.heights.filter(e=>y>=e.lo&&y<e.hi&&inBox([x,z],box([e.a,e.b])))
    // Resolve overlapping dormitory height intervals using the individual footprint.
    const match=ext.filter(e=>data.key==='interchange'||data.key==='reserve'||!b||b.levels.has(e.floor)||e.floor===4||e.floor===-1)
      .sort((a,b)=>b.floor-a.floor)[0]
    if(match)return match.floor
    if((!data.key||data.key==='customs')&&b?.levels.has(2)&&y>=3.1)return 2
    return 1
  }
  return {buildings,byPoint,elevation,height}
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
