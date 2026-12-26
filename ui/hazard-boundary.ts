type P=[number,number]
type Edge=[P,P]
const cross=(x:number,y:number,u:number,v:number)=>x*v-y*u
// Split the input edges at all crossings. Only retain spans separating union
// interior from exterior, including collinear partial overlaps and holes.
export function hazardBoundary(rings:P[][]):Edge[]{
 const edges:Edge[]=rings.flatMap(r=>r.map((p,i):Edge=>[p,r[(i+1)%r.length]])).filter(([a,b])=>a[0]!==b[0]||a[1]!==b[1])
 const boxes=rings.map(r=>({r,x:Math.min(...r.map(p=>p[0])),u:Math.max(...r.map(p=>p[0])),z:Math.min(...r.map(p=>p[1])),v:Math.max(...r.map(p=>p[1]))}))
 const inside=(x:number,z:number)=>boxes.some(b=>{
  if(x<b.x||x>b.u||z<b.z||z>b.v)return false
  let hit=false
  for(let i=0,j=b.r.length-1;i<b.r.length;j=i++){
   const [a,c]=b.r[i],[d,e]=b.r[j]
   if((c>z)!==(e>z)&&x<a+(d-a)*(z-c)/(e-c))hit=!hit
  }
  return hit
 })
 const out=new Map<string,Edge>()
 for(const [[x,z],[u,v]] of edges){
  const dx=u-x,dz=v-z,len=Math.hypot(dx,dz),ts=[0,1]
  const point=(t:number):P=>[x+t*dx,z+t*dz]
  for(const [[a,b],[c,d]] of edges){
   if(Math.max(a,c)<Math.min(x,u)||Math.min(a,c)>Math.max(x,u)||Math.max(b,d)<Math.min(z,v)||Math.min(b,d)>Math.max(z,v))continue
   const det=cross(dx,dz,c-a,d-b),s=cross(a-x,b-z,dx,dz)
   if(Math.abs(det)<1e-9){
    if(Math.abs(s)<1e-8)ts.push(((a-x)*dx+(b-z)*dz)/(len*len),((c-x)*dx+(d-z)*dz)/(len*len))
   }else if(s/det>=0&&s/det<=1)ts.push(cross(a-x,b-z,c-a,d-b)/det)
  }
  ts.sort((a,b)=>a-b)
  for(let i=1;i<ts.length;i++){
   const a=ts[i-1],b=ts[i]
   if(a<0||b>1||(b-a)*len<1e-5)continue
   const [mx,mz]=point((a+b)/2),eps=1e-5/len
   if(inside(mx-dz*eps,mz+dx*eps)===inside(mx+dz*eps,mz-dx*eps))continue
   const edge:Edge=[point(a),point(b)]
   out.set(edge.map(p=>p.map(x=>x.toFixed(5)).join(',')).sort().join('|'),edge)
  }
 }
 return [...out.values()]
}
