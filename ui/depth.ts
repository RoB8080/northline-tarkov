// Keep precision proportional to the focus distance, with a short near plane
// indoors. Include the farthest corner when the user pans beyond the map.
export function surveyDepth(range:number,x:number,z:number,bounds:number[][]){
 const [[l,t],[r,b]]=bounds
 const dx=Math.max(Math.abs(x-l),Math.abs(x-r)),dz=Math.max(Math.abs(z-t),Math.abs(z-b))
 const near=Math.max(.5,range*Math.min(.03,.015+Math.max(0,range-50)*.0001))
 return {near,far:range+Math.hypot(dx,dz,300)+128}
}
