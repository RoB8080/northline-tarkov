const sliders=[
 ['fogStart','迷雾起始距离','Fog start',-12,12,.25,'m'],
 ['fogWidth','渐变宽度','Fade width',1,20,.1,'m'],
 ['margin','边界缓冲','Margin',.5,5,.25,'m'],
 ['rimWidth','木沿宽度','Rim width',2,12,.5,'m'],
 ['smoothing','地形平滑度','Smoothing',1,96,1,'m'],
 ['rimElevation','桌沿标高','Elevation',-15,36,.25,'m'],
 ['skirtDepth','底座厚度','Skirt depth',4,70,1,'m'],
 ['bevel','圆角半径','Fillet radius',.05,1,.01,'m'],
 ['highlight','顶缘高光','Highlight',0,1,.01,''],
 ['grain','木纹强度','Wood grain',0,1,.05,''],
 ['grainSpan','横向纹理周期','Grain cycles',.03,1.5,.01,'×'],
 ['satin','木蜡反光','Oil sheen',0,1.5,.05,''],
 ['brightness','木框亮度','Brightness',.4,2,.05,'']
]

// Only mounted by the development viewer. Keep tuning map-local, independent
// of Northline's saved profiles, map preferences and QA state.
export function controls(canvas,id,defaults,apply){
 const host=canvas?.closest('.viewport')
 if(!host)return
 const key='dev.sandtable.walnut5.'+id,settings={...defaults}
 const panel=document.createElement('details')
 panel.className='sandTune'
 panel.style.cssText='position:absolute;bottom:16px;left:50%;transform:translateX(-50%);z-index:16;font:12px system-ui;color:#d5d8d6;background:#14191df5;border:1px solid #454b4d;border-radius:4px;box-shadow:0 4px 18px #0004'
 const labels=[]
 function text(el,cn,en){
  labels.push(()=>{el.textContent=document.documentElement.lang==='en'?en:cn})
 }
 function translate(){for(const set of labels)set()}
 const observer=new MutationObserver(translate)
 observer.observe(document.documentElement,{attributes:true,attributeFilter:['lang']})
 for(const event of ['wheel','pointerdown','mousedown','dblclick','click','contextmenu','keydown'])
  panel.addEventListener(event,e=>e.stopPropagation())
 const title=document.createElement('summary')
 title.style.cssText='cursor:pointer;color:#dfc896;padding:7px 14px;user-select:none'
 text(title,'沙盘调校','Sand table')
 const body=document.createElement('div')
 body.style.cssText='width:276px;padding:6px 14px 12px;max-height:60vh;overflow:auto'
 panel.append(title,body)
 let timer
 const fields=[]
 function row(name,cn,en,type){
  const label=document.createElement('label'),caption=document.createElement('span')
  label.style.cssText='display:grid;grid-template-columns:84px 1fr 50px;align-items:center;gap:6px;height:31px'
  text(caption,cn,en)
  const input=document.createElement('input'),value=document.createElement('output')
  input.type=type;input.name=name
  input.style.cssText='accent-color:#cbb080;min-width:0;width:'+(type==='checkbox'?'16px':'100%')+';padding:0'
  value.style.cssText='text-align:right;color:#d9bd88;font-variant-numeric:tabular-nums'
  label.append(caption,input,value);body.append(label)
  const spec=sliders.find(([k])=>k===name)
  if(spec){input.min=spec[3];input.max=spec[4];input.step=spec[5]}
  const sync=()=>{
   const woodOnly=['grainSpan','grain','walnut','satin'].includes(name)
   const common=['enabled','sky','snowSky'].includes(name)
   const relevant=(name.startsWith('fog')===(settings.boundaryStyle==='fog'))&&(!woodOnly||settings.finish==='walnut')
   label.style.display=common||relevant?'grid':'none'
   if(name==='smoothing')input.disabled=settings.heightMode==='flat'
   if(spec)value.textContent=settings[name]+spec[6]
   // Keep the signed tuning range for comparisons; always show the
   // effective limit when the playable-area guard constrains the input.
   if(name==='fogStart'&&settings[name]<0)value.textContent=settings[name]+'→0m'
   if(type==='checkbox')input.checked=settings[name]
   else input.value=settings[name]
  }
  fields.push(sync)
  input.oninput=()=>{
   settings[name]=spec?input.valueAsNumber:type==='color'?input.value:input.checked
   sync()
   if(!timer)timer=requestAnimationFrame(update)
  }
 }
 function update(){
  timer=0
  apply(settings)
  try{localStorage.setItem(key,JSON.stringify(settings))}catch{}
 }
 row('enabled','裁剪与底座','Diorama','checkbox')
 const options={
  boundaryStyle:[['wood','木框沙盘','Walnut frame'],['fog','迷雾渐变','Fog fade']],
  finish:[['walnut','实木胡桃','Walnut'],['slate','哑光岩灰','Matte slate'],['graphite','战术深灰','Graphite']],
  shape:[['simple','简洁轮廓','Simplified'],['exact','贴合边界','Follow boundary'],['rect','规整矩形','Rectangle']],
  heightMode:[['terrain','贴合地形','Follow terrain'],['flat','水平统一','Level']]
 }
 for(const [name,cn,en] of [['boundaryStyle','边界样式','Boundary'],['finish','边框材质','Material'],['shape','底座轮廓','Outline'],['heightMode','木沿高度','Rim height']]){
  const label=document.createElement('label'),caption=document.createElement('span')
  const select=document.createElement('select')
  label.style.cssText='display:grid;grid-template-columns:84px 1fr;align-items:center;gap:6px;height:31px'
  text(caption,cn,en)
  select.name=name
  select.style.cssText='height:28px;background:#22292c;color:#e4cc9d;border:1px solid #474e50;padding:3px;font:inherit'
  for(const [id,zh,english] of options[name]){
   const option=document.createElement('option')
   option.value=id
   text(option,zh,english)
   select.append(option)
  }
  fields.push(()=>{
   select.value=settings[name]
   label.style.display=name!=='boundaryStyle'&&settings.boundaryStyle==='fog'?'none':'grid'
  })
  select.oninput=()=>{
   settings[name]=select.value
   fields.forEach(fn=>fn())
   if(!timer)timer=requestAnimationFrame(update)
  }
  label.append(caption,select)
  body.append(label)
 }
 for(const [k,cn,en] of [['sky','环境背景色','Background'],['snowSky','冬季背景色','Winter sky']]){
  row(k,cn,en,'color')
  const palette=document.createElement('div')
  palette.style.cssText='display:flex;gap:4px;margin:1px 0 5px'
  for(const [zh,english,color] of [['夜蓝','Night','#11171b'],['炭灰','Charcoal','#292e32'],['中灰','Grey','#737a7e'],['浅灰','Mist','#bdc4c8']]){
   const pick=document.createElement('button')
   text(pick,zh,english)
   pick.style.cssText='position:static;flex:1;padding:4px 0;font:inherit;border:1px solid #64696b;background:'+color+';color:'+(color==='#bdc4c8'?'#161b1d':'#fff')
   pick.onclick=()=>{
    const input=body.querySelector('input[name='+k+']')
    input.value=color;input.dispatchEvent(new Event('input'))
   }
   palette.append(pick)
  }
  body.append(palette)
 }
 for(const [name,cn,en] of sliders)row(name,cn,en,'range')
 row('walnut','胡桃木色','Walnut','color')
 const presets=document.createElement('div')
 presets.style.cssText='display:flex;gap:4px;margin-top:4px'
 for(const [cn,en,color] of [['深黑胡桃','Walnut','#3a2b22'],['烟熏胡桃','Smoked','#38271e'],['暖红柚木','Teak','#643521']]){
  const button=document.createElement('button')
  text(button,cn,en)
  button.style.cssText='position:static;flex:1;font-size:11px;padding:6px 1px;color:#f0e2cd;background:'+color+';border:1px solid #81664e'
  button.onclick=()=>{
   const picker=body.querySelector('input[name=walnut]')
   picker.value=color
   picker.dispatchEvent(new Event('input'))
  }
  presets.append(button)
 }
 fields.push(()=>{presets.style.display=settings.boundaryStyle==='fog'||settings.finish!=='walnut'?'none':'flex'})
 body.append(presets)
 const reset=document.createElement('button')
 reset.style.cssText='position:static;width:100%;padding:5px;background:#22292c;border:1px solid #474e50;margin-top:6px'
 text(reset,'恢复本图默认值','Reset this map')
 reset.onclick=()=>{
  cancelAnimationFrame(timer)
  Object.assign(settings,defaults)
  fields.forEach(fn=>fn())
  update()
 }
 body.append(reset)
 let saved
 // Keep unrelated map preferences, but reset the old planar blur and
 // inverse grain controls when moving to the arc-length profile.
 try{
  const current=localStorage.getItem(key)
  saved=JSON.parse(current??localStorage.getItem('dev.sandtable.walnut4.'+id)??localStorage.getItem('dev.sandtable.walnut3.'+id)??localStorage.getItem('dev.sandtable.walnut2.'+id)??localStorage.getItem('dev.sandtable.quarter.'+id))
  if(!current&&saved){delete saved.smoothing;delete saved.grain;delete saved.satin;delete saved.fogWidth}
 }catch{}
 // Reset legacy inward fades only, preserving material, sky and mode.
 if(saved&&saved.fogEnvelope!==2){delete saved.fogStart;delete saved.fogWidth}
 settings.fogEnvelope=2
 if(saved&&!saved.fillet){delete saved.bevel;delete saved.highlight}
 for(const [name,list] of Object.entries(options))if(list.some(([id])=>id===saved?.[name]))settings[name]=saved[name]
 settings.fillet=true
 if(typeof saved?.enabled==='boolean')settings.enabled=saved.enabled
 for(const k of ['walnut','sky','snowSky'])if(/^#[0-9a-f]{6}$/i.test(saved?.[k]))settings[k]=saved[k]
 for(const [k,,,min,max] of sliders)if(Number.isFinite(saved?.[k]))settings[k]=Math.min(max,Math.max(min,saved[k]))
 translate()
 fields.forEach(fn=>fn())
 host.append(panel)
 apply(settings)
 return ()=>{cancelAnimationFrame(timer);observer.disconnect();panel.remove()}
}
