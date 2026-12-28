import * as T from 'three'
import {estimate,type Layer} from './btr'
export function vehicle(root:T.Scene,camera:T.Camera,invalidate:()=>void){
 let group:T.Group|undefined,busy=false,disposed=false
 const position=new T.Vector3()
 async function load(){
  busy=true
  const {GLTFLoader}=await import('three/addons/loaders/GLTFLoader.js')
  const {scene}=await new GLTFLoader().loadAsync('./btr-local/btr82a.glb')
  scene.traverse(node=>{
   if(!(node instanceof T.Mesh))return
   if(disposed)node.geometry.dispose()
   const original=node.material
   if(!disposed)node.material=new T.MeshLambertMaterial({color:original.color,vertexColors:!!node.geometry.getAttribute('color')})
   original.dispose()
  })
  if(disposed)return
  const shade=new T.Mesh(new T.CircleGeometry(1,24),new T.MeshBasicMaterial({color:0x101214,transparent:true,opacity:.36,depthWrite:false}))
  shade.rotation.x=-Math.PI/2;shade.scale.set(1.7,4.05,1);shade.position.y=.05
  const sun=new T.DirectionalLight(0xfff6e9,2.5)
  sun.position.set(6,10,3)
  group=new T.Group();group.add(shade,scene);root.add(group,new T.AmbientLight(0xe1ebff,1.55),sun);invalidate()
 }
 return {draw(layer:Layer|undefined,t:number,height:(x:number,z:number)=>number){
  if(group)group.visible=false
  const pose=layer&&estimate(layer,t)
  if(!pose||pose.stale||!layer?.data.native)return
  const {x,z,y,yaw}=pose
  position.set(-x,y??height(x,z),z).project(camera)
  if(Math.abs(position.x)>1.2||Math.abs(position.y)>1.2||Math.abs(position.z)>1)return
  if(!group){if(!busy)void load().catch(()=>console.warn('BTR model unavailable'));return}
  group.visible=true;group.position.set(-x,(y??height(x,z))+.06,z);group.rotation.y=yaw
 },dispose(){disposed=true}}
}
