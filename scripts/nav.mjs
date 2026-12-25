import {readFileSync,writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {box,contains,model,markers,deck} from '../web/model.js'
const read=p=>JSON.parse(readFileSync(p,'utf8'))
export const config=()=>read('web/data/shortcuts.json')
import {network,order,compact} from '../ui/grid.ts'
export {network,order}
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],deck(a[2]??1)-deck(b[2]??1))
const length=path=>path.slice(1).reduce((sum,p,i)=>sum+dist(path[i],p),0)
export function plan(){
 const data=read('web/data/customs.json'),geo=model(data),cfg=config()
 const points=markers(read('web/data/tasks.json'),geo)
 const world=read('sources/pve-maps.json').data.maps[data.id]
 const start=world.spawns[cfg.spawn],end=world.extracts[cfg.extract]
 if(!start.sides.includes('pmc')||!start.categories.includes('player')||end.name!=='ex_customs_pmc_zb1011')throw Error('map IDs changed')
 const stops=[{...start.position,place:'大红厂西岸',floor:1,bid:0},
  ...points.map(({x,z,name,place,floor,bid,task,objectives})=>({x,z,name,place,floor,bid,task,objectives})),
  {...end.position,place:'ZB-1011',name:'河东撤离',floor:-1,bid:51}]
 const nav=network(data,geo,cfg)
 const targets=stops.map(p=>nav.layer(p.bid,p.floor).nearest([p.x,p.z],1.3))
 const weights=stops.map(()=>stops.map(()=>0)),all=new Map()
 for(let i=0;i<stops.length;i++)for(let j=i+1;j<stops.length;j++){
  const route=nav.path(targets[i],targets[j])
  if(!route)throw Error('No path between '+i+' and '+j)
  const point=k=>[stops[k].x,stops[k].z,stops[k].floor]
  const a=nav.pos(targets[i]),b=nav.pos(targets[j])
  weights[i][j]=weights[j][i]=route.weight+1.1*(dist(point(i),a)+dist(point(j),b))
  const edges=compact([{kind:'arrival',bid:stops[i].bid,line:[point(i),a]},...route.edges,{kind:'arrival',bid:stops[j].bid,line:[b,point(j)]}],nav).filter(e=>e.line.length>1)
  all.set(i+'-'+j,edges)
 }
 function solve(exit){
  const tour=order(weights,points.length,exit)
  let from=0
  const legs=tour.order.map(to=>{
   const edges=from<to?all.get(from+'-'+to):[...all.get(to+'-'+from)].reverse().map(e=>({...e,line:[...e.line].reverse()}))
   const leg={from,to,edges,meters:edges.reduce((n,e)=>n+length(e.line),0)}
   from=to
   return leg
  })
  return {legs,meters:legs.reduce((n,l)=>n+l.meters,0),cost:tour.cost}
 }
 return {stops,weights,direct:solve(false),exit:solve(true),links:nav.stairLinks}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const result=plan()
 writeFileSync('web/data/route.json',JSON.stringify(result))
 for(const t of [result.direct,result.exit])console.log(t.meters,t.cost,t.legs.map(l=>[l.to,l.meters.toFixed(1),l.edges.filter(e=>e.kind==='stairs').map(e=>e.source).join('/')]))
}
