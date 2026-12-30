import {coCut} from './co-cut.mjs'
import {closedAt,closedRooms} from './access.mjs'
// Only the exported sheet lineage can associate a sign with a local cut.
// Resolve stable keys once, since runtime building numbers can change per pack.
export function siteSigns(labels,sites){
 const signs=labels.filter(l=>!l.size)
 const owners=new Map(sites.map(s=>[s.key,s]))
 const children=new Map()
 for(const {scope} of signs){
  if(scope?.role!=='floor')continue
  const site=owners.get(scope.canonical_id)
  if(!site?.levels.some(l=>l.ordinal===scope.ordinal))continue
  if(!children.has(site.id))children.set(site.id,new Set())
  children.get(site.id).add(scope.ordinal)
 }
 return signs.map(({text,zh,position:[x,z],scope})=>{
  const sign={x,z,text,zh,floor:1}
  const site=scope&&owners.get(scope.canonical_id)
  if(!scope)return sign
  if(scope.role==='primary')return {...sign,replacedBy:children.get(site?.id),owner:site?.id}
  const level=site?.levels.find(l=>l.ordinal===scope.ordinal)
  return {...sign,owner:site?.id,local:true,floor:scope.ordinal,y:level?.floor_y}
 })
}
export function signVisible(sign,cuts){
 const ordinal=cuts?.get(sign.owner)
 if(sign.local)return ordinal===sign.floor&&Number.isFinite(sign.y)
 return !sign.replacedBy?.has(ordinal)
}

export function playLayers(play){
 const spawns=new Map(),hazards=[],mines=[]
 for(const {pos:[x,y,z],role} of play.spawns){
  const type='spawn-'+role
  spawns.set([type,x,y,z].join('/'),{x,y,z,type})
 }
 for(const {kind,boxes,pos} of play.hazards){
  if(kind==='MineDirectional'){mines.push(pos);continue}
  for(const corners of boxes){
   if(corners.length!==8)throw Error('Invalid hazard box')
   hazards.push({group:kind,rings:[[0,1,3,2].map(i=>[corners[i][0],corners[i][2]])]})
  }
 }
 return {spawns:[...spawns.values()],hazards,mines,extent:play.extent}
}
// Game coordinates are independent of the UI mode and the source scene index.
export function sceneKey(primary){
 if(primary==='the-labyrinth')return 'labyrinth'
 return ({'the-lab':'labs','streets-of-tarkov':'streets','end-of-the-line':'end_of_line'})[primary]??primary.replaceAll('-','_')
}
export function sectionSites(buildings){
 return coCut(buildings.map(b=>{
  const levels=b.levels.map((l,i)=>{
   const rooms=closedRooms(b,l)
   return {openApron:l.openApron,sealedAt:rooms.length?(x,z,y)=>closedAt(rooms,x,z,y):undefined,
   ordinal:b.below?i-b.levels.length:l.ord,label:l.label,floor_y:l.y,ceiling_y:l.cut,
   footprint:l.shape?.footprint??b.footprint,sheet:b.key+'/'+i
   }
  })
  const rings=b.footprint.flat()
  return {id:b.id,key:b.key,name:b.name,en:b.en??(b.below?'Underground':'Interior'),
   rings,bounds:b.box,levels,terrainCut:levels.some(l=>l.ordinal<0)?b.footprint:undefined}
 }))
}

// Floor surveys can supply several different perimeters. Keep all of them
// for the coverage mask, but expose a single horizontal outline on the HUD.
export function exteriorRing({clip,borders}){
 const rims=clip.map(poly=>poly[0]).filter(r=>r?.length>=3)
 if(rims.length===1)return rims[0]
 const points=(rims.length?rims:borders).flat().sort(([a,b],[c,d])=>a-c||b-d)
 if(points.length<3)return []
 function half(list){
  const side=[]
  for(const p of list){
   while(side.length>1){
    const a=side.at(-2),b=side.at(-1)
    if((b[0]-a[0])*(p[1]-a[1])>(b[1]-a[1])*(p[0]-a[0]))break
    side.pop()
   }
   side.push(p)
  }
  return side.slice(0,-1)
 }
 return half(points).concat(half(points.reverse()))
}

// R stores the original additive terrain coverage. G holds the same outer
// rim as the gold line, padded in metres even on non-square terrain tiles.
export function paintNavBounds(ctx,{minX,minZ,maxX,maxZ},ring){
 if(ring.length<3)return
 ctx.save()
 ctx.globalCompositeOperation='lighter'
 ctx.fillStyle=ctx.strokeStyle='#00ff00'
 const sx=ctx.canvas.width/(maxX-minX),sz=ctx.canvas.height/(maxZ-minZ)
 ctx.setTransform(sx,0,0,sz,-minX*sx,-minZ*sz)
 ctx.lineWidth=2*1.5
 ctx.lineJoin='round'
 ctx.beginPath()
 ring.forEach(([x,z],i)=>ctx[i?'lineTo':'moveTo'](x,z))
 ctx.closePath()
 ctx.fill('evenodd')
 ctx.stroke()
 ctx.restore()
}
