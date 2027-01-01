// Display only. The survey, mask and screen-space clipping keep the raw
// vertices. Union contours may arrive as unordered, disjoint segment pairs.
export function smoothRim(points){
 const nodes=[],ends=[],lookup=new Map()
 function vertex(i){
  const x=points[i],y=points[i+1],z=points[i+2]
  const key=[x,y,z].map(v=>Math.round(v*1e4)).join(',')
  let index=lookup.get(key)
  if(index===undefined){
   index=nodes.length
   lookup.set(key,index)
   nodes.push({x,y,z,neighbors:[]})
  }
  ends.push(index)
  return index
 }
 for(let i=0;i<points.length;i+=6){
  const a=vertex(i),b=vertex(i+3)
  if(a===b)continue
  nodes[a].neighbors.push(b)
  nodes[b].neighbors.push(a)
 }
 // Relax only connected bends. Limit the total shift to less than one
 // 25 cm survey cell and never lower the line through the terrain.
 let positions=nodes
 for(let pass=0;pass<4;pass++){
  positions=positions.map(({x,z},i)=>{
   const {neighbors}=nodes[i]
   if(neighbors.length!==2)return {x,z}
   const a=positions[neighbors[0]],b=positions[neighbors[1]]
   const u=Math.hypot(a.x-x,a.z-z),v=Math.hypot(b.x-x,b.z-z)
   const t=Math.min(.06,.4*u,.4*v)
   if(!t)return {x,z}
   return {x:x+t*((a.x-x)/u+(b.x-x)/v)/2,z:z+t*((a.z-z)/u+(b.z-z)/v)/2}
  })
 }
 const result=new Float32Array(points.length)
 ends.forEach((i,j)=>{
  result[j*3]=positions[i].x
  result[j*3+1]=nodes[i].y
  result[j*3+2]=positions[i].z
 })
 return result
}
