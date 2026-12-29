import * as T from 'three'

// The files are bundled under public/. Do not fetch textures from a CDN at
// runtime. Only base colour is sRGB; the OpenGL normal and roughness are data.
export const channels={map:'Diffuse.webp',normalMap:'nor_gl.jpg',roughnessMap:'Rough.webp'}

export function walnutMaps(invalidate,loader=new T.TextureLoader()){
 let live=true,pending=3
 const uniforms={woodReady:{value:false}}
 for(const [name,file] of Object.entries(channels)){
  const texture=loader.load((import.meta.env?.BASE_URL??'./')+'textures/walnut/'+file,()=>{
   if(live&&!--pending){
    uniforms.woodReady.value=true
    invalidate()
   }
  })
  if(name==='map')texture.colorSpace=T.SRGBColorSpace
  texture.wrapS=texture.wrapT=T.RepeatWrapping
  texture.anisotropy=4
  uniforms[name]={value:texture}
 }
 return {uniforms,dispose(){
  live=false
  for(const name of Object.keys(channels))uniforms[name].value.dispose()
 }}
}
