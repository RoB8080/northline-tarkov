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
 if(primary==='the-labyrinth')return null
 return ({'the-lab':'labs','streets-of-tarkov':'streets','end-of-the-line':'end_of_line'})[primary]??primary.replaceAll('-','_')
}
export function sectionSites(buildings){
 return buildings.map(b=>{
  const levels=b.levels.map((l,i)=>({
   ordinal:b.below?i-b.levels.length:l.ord,label:l.label,floor_y:l.y,ceiling_y:l.cut,
   footprint:l.shape?.footprint??b.footprint,sheet:b.key+'/'+i
  }))
  const rings=b.footprint.flat()
  return {id:b.id,key:b.key,name:b.name,en:/^[\x20-\x7e]+$/.test(b.name)?b.name:b.key.startsWith('auto_')?'Building '+b.id:b.key.replaceAll('_',' '),
   rings,bounds:b.box,levels,terrainCut:levels.some(l=>l.ordinal<0)?b.footprint:undefined}
 })
}
