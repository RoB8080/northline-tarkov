// Run from the repository root with Node 24. Only the small play member
// needs decoding. The interactive map uses the same exteriorRing function.
import {readFileSync,writeFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import clip from 'polygon-clipping'
import {mapModes,primaryEntries} from '../ui/map-modes.ts'
import {transitsFor} from '../ui/transit.ts'
import {sceneKey,exteriorRing,playLayers} from '../ui/v3/play.mjs'
const json=id=>JSON.parse(readFileSync('maps/'+id+'.json'))
const catalogs=['regular','pve','pvp-season'].map(mode=>JSON.parse(gunzipSync(readFileSync('public/catalog/'+mode+'.pack'))).tasks)
function play(id){
 const buf=readFileSync('maps/'+id+'-v3.bin')
 let start=buf.indexOf(10)+1
 const {index}=JSON.parse(buf.subarray(0,start))
 for(const [name,size,sha] of index){
  if(name==='v3_play.json'){
   const raw=gunzipSync(buf.subarray(start,start+size))
   if(createHash('sha256').update(raw).digest('hex')!==sha)throw Error('Play member mismatch')
   return JSON.parse(raw)
  }
  start+=size
 }
 throw Error('Missing play member')
}
function area(polys){
 return polys.reduce((sum,p)=>sum+p.reduce((s,r,i)=>s+(i?-1:1)*Math.abs(r.slice(1).reduce(
  (a,[x,z],j)=>a+x*r[j][1]-z*r[j][0],0))/2,0),0)
}
function distance([x,z],r){
 let d=Infinity,a=r.at(-1)
 for(const b of r){
  const u=b[0]-a[0],v=b[1]-a[1],dx=x-a[0],dz=z-a[1]
  const t=Math.min(1,Math.max(0,(dx*u+dz*v)/(u*u+v*v||1)))
  d=Math.min(d,Math.hypot(dx-t*u,dz-t*v));a=b
 }
 return d
}
const transit=json('transit'),all=[],totals={},scenes={}
for(const {key} of primaryEntries(json('manifest').maps)){
 const id=sceneKey(key),raw=play(id),ring=exteriorRing(raw.extent)
 if(ring.length<3)throw Error('Missing playable rim '+key)
 const edge=[ring],seen=new Map()
 function add(type,name,{outline,top,bottom}){
  if(!outline?.length)return
  const path=outline.map(({x,z})=>[x,z])
  const k=JSON.stringify([type,top,bottom,path])
  if(seen.has(k)){seen.get(k).names.add(name);return}
  const shape=clip.union([path]),full=area(shape),inside=area(clip.intersection(shape,edge))
  if(!full||inside>full+1e-5)throw Error('Invalid area '+key+' '+name)
  const status=inside<1e-7?'outside':full-inside<1e-7?'inside':'crossing'
  const gap=status==='outside'?Math.min(...path.map(p=>distance(p,ring)),...ring.map(p=>distance(p,path))):0
  seen.set(k,{id,type,names:new Set([name]),full,inside,status,gap,bottom,top,path})
 }
 for(const mode of mapModes(key)){
  const b=json(mode)
  for(const poi of b.pois)for(const e of poi.exits??[])add('exit',e.name,e)
  for(const t of transitsFor(transit,mode))add('transit',t.id,t)
  for(const tasks of catalogs)for(const t of tasks)for(const g of t.goals)
   for(const z of g.zones??[])if([b.data.id,b.data.key].includes(z.map))add('quest',t.name+'/'+g.id,z)
  for(const marks of [b.marks,...Object.values(b.marksByMode??{})])for(const m of marks)
   for(const z of [m,...m.zones??[]])if(!z.map||[b.data.id,b.data.key].includes(z.map))add('quest',m.name,z)
 }
 const h=playLayers(raw).hazards
 h.forEach((p,i)=>add(p.group==='Minefield'?'mine':'sniper',p.group+' #'+i,p))
 for(const row of seen.values()){
  const t=totals[row.type]??={count:0,full:0,inside:0,crossing:0,outside:0}
  t.count++;t.full+=row.full;t.inside+=row.inside
  if(row.status!=='inside')t[row.status]++
  all.push({...row,names:[...row.names]})
 }
 scenes[id]={vertices:ring.length,regions:seen.size}
 console.log(id,ring.length,seen.size,[...seen.values()].filter(a=>a.status==='outside').length)
}
console.log(totals)
if(process.argv[2])writeFileSync(process.argv[2],JSON.stringify({scenes,totals,regions:all},null,2))
