import * as T from 'three'
import {deck} from './model.ts'
import type {Vec,Source,Result,Actor} from './types.ts'
type Segment={a:Vec;b:Vec;kind:string;source?:Source;start:number;end:number;index:number}
export interface Frame{
 doorY?:number
 independent?:boolean
 exterior?:boolean
 following?:boolean
 cuts?:Map<number,number>
 player:Actor|null;mode:string;bid:number;radius:number;floor:number;override:number
 view:{x:number;z:number;pitch:number;yaw:number;range:number}
 nav:{segments:Segment[]}|null; active:Set<string>; trail:Actor[]
}
export function lines(result:Result){
 const segments:Segment[]=[]
 let d=0
 for(const [index,leg] of result.direct.legs.entries())for(const e of leg.edges){
  for(let i=1;i<e.line.length;i++){
   const a=e.line[i-1],b=e.line[i],start=d
   d+=Math.hypot(b[0]-a[0],b[1]-a[1],deck(b[2])-deck(a[2]))
   segments.push({a,b,index,start,end:d,kind:e.kind,source:e.source})
  }
 }
 return {segments}
}
export function ribbonLayer(scene:T.Scene,height:(level:number,x:number,z:number)=>number=deck){
 const uniforms={viewport:{value:new T.Vector2()},clock:{value:0},unit:{value:1}}
 const mat=new T.ShaderMaterial({
  uniforms,transparent:true,depthTest:false,depthWrite:false,side:T.DoubleSide,forceSinglePass:true,
  vertexShader:`attribute vec4 other;attribute vec4 param;
  varying vec4 attr;uniform vec2 viewport;
  void main(){
    vec4 a=projectionMatrix*modelViewMatrix*vec4(position,1.);
    vec4 b=projectionMatrix*modelViewMatrix*vec4(other.xyz,1.);
    vec2 delta=(b.xy/b.w-a.xy/a.w)*viewport;
    vec2 dir=delta/max(.0001,length(delta));
    float edge=param.x;
    a.xy+=(-dir*1.2+vec2(-dir.y,dir.x)*edge*10.)*2.*a.w/viewport;
    attr=param;attr.x*=other.w;gl_Position=a;
  }`,
  fragmentShader:`varying vec4 attr;uniform float clock,unit;
  void main(){
    float r=abs(attr.x);
    bool current=attr.z<.2;
    bool stair=attr.w>.5;
    vec3 c=current?vec3(1.,.77,.27):vec3(.81,.76,.61);
    if(stair)c=vec3(1.,.43,.14);
    float stripe=fract((attr.y-clock*unit)/unit);
    float w=stair?.38:current?.26:.18;
    float body=1.-smoothstep(w-.06,w+.04,r);
    vec3 outColor=mix(c,vec3(.02,.08,.12),1.-smoothstep(w+.08,w+.17,r));
    outColor=mix(outColor,c,body);
    if(stripe>.84&&current)outColor=mix(outColor,vec3(1.),body*.93);
    float alpha=1.-smoothstep(w+.08,1.,r);
    if(r>w+.15)alpha*=.50;
    gl_FragColor=vec4(outColor,alpha);
  }`
 })
 const mesh=new T.Mesh(new T.BufferGeometry(),mat)
 mesh.frustumCulled=false;mesh.renderOrder=1
 scene.add(mesh)
 const steps=new T.Group()
 scene.add(steps)
 const box=new T.BoxGeometry()
 const face=new T.MeshBasicMaterial({color:0x554966})
 const top=new T.MeshBasicMaterial({color:0xb9aed2})
 function staircase({a,b}:Segment){
  if(deck(a[2])>deck(b[2]))[a,b]=[b,a]
  const dx=a[0]-b[0],dz=b[1]-a[1],base=deck(a[2]),rise=deck(b[2])-base
  const count=Math.ceil(rise/.21)
  for(let i=0;i<count;i++){
   const u=(i+.5)/count
   const tread=new T.Mesh(box,[face,face,top,face,face,face])
   tread.scale.set(Math.hypot(dx,dz)/count+.01,rise/count+.015,1.54)
   tread.rotation.y=-Math.atan2(dz,dx)
   tread.position.set(-a[0]+dx*u,base+rise*u,a[1]+dz*u)
   steps.add(tread)
  }
 }
 let current:Frame['nav']
 return (s:Frame,time:number,size:T.Vector2)=>{
  const nav=s.nav
  steps.visible=!!nav&&s.view.range<155
  mesh.visible=!!nav
  if(!nav)return
  if(current!==nav){
   current=nav
   steps.clear()
   const seen=new Set()
   for(const e of current.segments)if(e.kind==='stairs'&&!seen.has(String(e.source))){
    seen.add(String(e.source));staircase(e)
   }
   const positions:Vec=[],other:Vec=[],params:Vec=[]
   for(const e of [...current.segments].reverse()){
    const pt=(a:Vec)=>[-a[0],height(a[2],a[0],a[1])+.31,a[1]]
    for(const [reverse,sign] of [[0,1],[0,-1],[1,1],[1,1],[0,-1],[1,-1]]){
     positions.push(...pt(reverse?e.b:e.a));other.push(...pt(reverse?e.a:e.b),reverse?-1:1)
     params.push(sign,reverse?e.end:e.start,e.index,e.kind==='stairs'?1:0)
    }
   }
   mesh.geometry.dispose()
   mesh.geometry=new T.BufferGeometry()
   for(const [name,values,width] of [['position',positions,3],['other',other,4],['param',params,4]] as const)
    mesh.geometry.setAttribute(name,new T.Float32BufferAttribute(values,width))
  }
  uniforms.viewport.value.copy(size)
  uniforms.clock.value=time*.65
  uniforms.unit.value=Math.max(2,s.view.range*.049)
 }
}
