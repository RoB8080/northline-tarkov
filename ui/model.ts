import type {World,Vec,Position} from './types.ts'
// Gameplay coordinates stay in metres. Flip X only at the Three scene boundary.
export const deck = (f:number) => f < 0 ? -3.55 : (f-1)*3.55
export const floorName = (f:number) => f < 0 ? 'B1' : f+'F'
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
    return {id:i+1,ring,bounds,name:data.key==='the-lab'?'实验室':data.key==='the-labyrinth'?'迷宫':label?.[2]||'建筑 '+String(i+1).padStart(2,'0'),levels:new Set([1])}
  })
  const byPoint=(p:Vec)=>buildings.find(b=>inBox(p,b.bounds)&&contains(p,b.ring))
  // Match each surveyed building once by first-floor overlap, independent of SVG ordering.
  const hosts=new Map<string,typeof buildings[number]>()
  for(const f of data.features)if(f.tower&&f.level===1&&f.kind==='floor'){
    const pts=f.rings[0]
    const host=buildings.map(b=>({b,n:pts.filter(p=>inBox(p,b.bounds,.5)&&contains(p,b.ring)).length}))
      .sort((a,b)=>b.n-a.n)[0]
    if(host?.n&&!hosts.has(f.tower))hosts.set(f.tower,host.b)
  }
  for (const f of data.features) {
    if(!f.level)continue
    const counts=new Map<typeof buildings[number],number>()
    for(const p of f.rings[0]){
      const b=byPoint(p)
      if(b)counts.set(b,(counts.get(b)||0)+1)
    }
    const b=[...counts].sort((a,b)=>b[1]-a[1])[0]?.[0]
    const [l,t,r,bm]=box(f.rings[0])
    const parent=(f.tower&&hosts.get(f.tower))||b||buildings.find(a=>inBox([(l+r)/2,(t+bm)/2],a.bounds,.65))
    f.bid=parent?.id||0
    if(f.kind==='floor'||f.kind==='locked')parent?.levels.add(f.level)
  }
  const heights=new Map<number,Map<number,number>>()
  for(const f of data.features)if(f.baseY!=null&&f.bid){
    if(!heights.has(f.bid))heights.set(f.bid,new Map())
    heights.get(f.bid)!.set(f.level,f.baseY)
  }
  const height=(floor:number,x:number,z:number)=>heights.size
    ?heights.get(byPoint([x,z])?.id??0)?.get(floor)??deck(floor):deck(floor)
  const elevation=({x,y,z}:Position)=>{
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
