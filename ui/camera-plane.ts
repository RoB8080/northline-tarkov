type V={x:number;y:number;z:number}
// Direction need not be normalized. A plane behind the eye is not a valid pivot.
export function planeTarget(eye:V,ray:V,y:number){
 if(Math.abs(ray.y)<1e-9)return
 const t=(y-eye.y)/ray.y
 if(!(t>0&&Number.isFinite(t)))return
 return {x:eye.x+t*ray.x,y,z:eye.z+t*ray.z}
}

// Navigation only. Smooth a 3x3 footprint at each corner and interpolate.
// Hole samples retain their surveyed terrain Y. Missing tiles contribute no weight.
export function panHeight(u:number,v:number,cols:number,rows:number,at:(i:number)=>number){
 const x=Math.floor(u),z=Math.floor(v)
 let sum=0,weight=0
 for(let j=z-1;j<=z+2;j++)for(let i=x-1;i<=x+2;i++){
  if(i<0||j<0||i>=cols||j>=rows)continue
  const y=at(j*cols+i)
  if(!Number.isFinite(y))continue
  const w=(2-Math.abs(i-u))*(2-Math.abs(j-v))
  sum+=w*y;weight+=w
 }
 return weight>0?sum/weight:undefined
}
export function settleY(current:number|undefined,wanted:number,dt:number){
 if(current==null||Math.abs(wanted-current)<.002)return wanted
 return current+(wanted-current)*(1-Math.exp(-Math.max(.008,Math.min(.05,dt))/.075))
}
