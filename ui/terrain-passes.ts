// Vertex order inside the flat pass is the painter order from the source SVG.
// Draw underground first so that the flat pass can cover it without writing depth.
export function terrainPasses(info:Float32Array,ground:number){
 const total=info.length/2
 if(ground<0||ground>total||ground%3||total%3)throw Error('Invalid terrain ranges')
 const passes=[]
 if(ground)passes.push({start:0,count:ground,order:-2,depth:false})
 for(let start=ground;start<total;){
  const underground=info[start*2]<0
  let end=start+3
  while(end<total&&(info[end*2]<0)===underground)end+=3
  passes.push({start,count:end-start,order:underground?-3:-1,depth:true})
  start=end
 }
 return passes.sort((a,b)=>a.order-b.order)
}
