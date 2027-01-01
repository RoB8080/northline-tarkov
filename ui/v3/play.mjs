import {coCut} from './co-cut.mjs'
import {closedAt,closedRooms} from './access.mjs'
export function playLayers(play){
 const spawns=new Map(),hazards=[],mines=[]
 for(const {pos:[x,y,z],role} of play.spawns){
  const type='spawn-'+role
  spawns.set([type,x,y,z].join('/'),{x,y,z,type})
 }
 for(const {kind,boxes=[],pos,outline,rings,bottom,top} of play.hazards){
  if(kind==='MineDirectional'){mines.push(pos);continue}
  if(!boxes.length){
   if(outline?.length)hazards.push({group:kind,outline,bottom,top})
   else for(const ring of rings??[])hazards.push({group:kind,outline:ring.map(([x,z])=>({x,z})),bottom,top})
  }
  for(const corners of boxes){
   if(corners.length!==8)throw Error('Invalid hazard box')
   // A rotated box can have six projected vertices. Preserve the vertical
   // envelope from all eight corners, not the pivot or the bottom face.
   const ring=convexHull(corners.map(([x,,z])=>[x,z]))
   const ys=corners.map(p=>p[1])
   const band=ys.every(Number.isFinite)?{bottom:Math.min(...ys),top:Math.max(...ys)}:{bottom,top}
   hazards.push({group:kind,outline:ring.map(([x,z])=>({x,z})),...band})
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
 return coCut(buildings.filter(b=>b.cuttable!==false).map(b=>{
  const levels=b.levels.map((l,i)=>{
   const rooms=closedRooms(b,l)
   return {supportAt:l.support?.at,openApron:l.openApron,sealedAt:rooms.length?(x,z,y)=>closedAt(rooms,x,z,y):undefined,
   ordinal:b.below?i-b.levels.length:l.ord,label:l.label,floor_y:l.y,ceiling_y:l.cut,
   footprint:l.shape?.footprint??b.footprint,sheet:b.key+'/'+i
   }
  })
  const rings=b.footprint.flat()
  return {id:b.id,key:b.key,semanticKey:b.semantic_key,name:b.name,en:b.en??(b.below?'Underground':'Interior'),
   rings,bounds:b.box,levels,terrainCut:levels.some(l=>l.ordinal<0)?b.footprint:undefined}
 }))
}

// Only for projected trigger corners and disconnected decorative frame pieces.
export function convexHull(points){
 points.sort(([a,b],[c,d])=>a-c||b-d)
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
// A mesh-only scene can contain disconnected player rooms outside the
// principal ring. Preserve their surveyed geometry without joining the
// islands, changing the tactical outline or inventing any walkable face.
export function roomIslands(extent,dem,buildings){
 if(!dem.query_only)return []
 const xs=extent.playable.map(p=>p[0]),zs=extent.playable.map(p=>p[1])
 const west=Math.min(...xs),east=Math.max(...xs),south=Math.min(...zs),north=Math.max(...zs)
 const outside=([x,z])=>x<west||x>east||z<south||z>north
 return buildings.filter(b=>b.semantic_key&&b.cuttable!==false)
  .flatMap(b=>b.footprint.filter(([rim])=>rim.some(outside)).map(([rim])=>rim))
}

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
