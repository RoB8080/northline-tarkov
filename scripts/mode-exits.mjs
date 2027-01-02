import {compileExits} from './extracts.ts'

function vehicleSite({name,exits,...poi}){
 const {id,name:raw,label,transferItem,feeName,...trigger}=exits[0]
 return JSON.stringify([poi,trigger])
}

// Preserve surveyed floors and local trigger corrections, but never inherit an
// old faction, price or polygon from a different mode.
export function withModeExits(bundle,records,names,elevation){
 const {key,bounds}=bundle.data
 const survey=bundle.pois.filter(p=>p.type==='extract')
 const xs=bounds.map(p=>p[0]),zs=bounds.map(p=>p[1])
 const within=({x,z})=>!key.startsWith('ground-zero')||
  x>=Math.min(...xs)&&x<=Math.max(...xs)&&z>=Math.min(...zs)&&z<=Math.max(...zs)
 function compile(rows){
  const clean=rows.filter(e=>e.position&&within(e.position)).map(e=>({...e,name:e.name.trim()}))
  return compileExits(key,clean,names).map(p=>{
   const near=survey.find(q=>Math.hypot(q.x-p.x,q.y-p.y,q.z-p.z)<.25&&
    q.exits.some(a=>p.exits.some(b=>a.id===b.id||a.name.trim()===b.name.replace(/_UN$/,''))))
   if(!near)return {...p,floor:elevation(p)}
   const exits=p.exits.map(e=>{
    const old=near.exits.find(a=>a.id===e.id&&a.faction===e.faction)
    if(!old)return e
    return {...e,label:old.label,position:old.position,...(old.feeName&&old.transferItem?.item===e.transferItem?.item?{feeName:old.feeName}:{})}
   })
   return {...near,name:near.exits[0].id===exits[0].id?near.name:exits[0].label,exits}
  })
 }
 const base=compile(records.pve)
 const exitsByMode={}
 for(const mode of ['regular','pvp-season']){
  const rest=new Map(base.map((p,i)=>[JSON.stringify(p),i]))
  const add=compile(records[mode]).filter(p=>!rest.delete(JSON.stringify(p)))
  // Car variants often differ only in identity and payment. Reference the
  // surveyed trigger only after comparing every other field, including bounds.
  const vehicles={}
  for(const [signature,i] of rest){
   const p=base[i]
   if(p.exits.length!==1||!p.exits[0].transferItem)continue
   const j=add.findIndex(q=>q.exits.length===1&&q.exits[0].transferItem&&vehicleSite(q)===vehicleSite(p))
   if(j<0)continue
   const {id,name,label,transferItem,feeName}=add.splice(j,1)[0].exits[0]
   vehicles[i]={id,name,label,transferItem,feeName}
   rest.delete(signature)
  }
  if(rest.size||add.length||Object.keys(vehicles).length)exitsByMode[mode]={
   ...(rest.size?{drop:[...rest.values()]}:{}),...(add.length?{add}:{}),
   ...(Object.keys(vehicles).length?{vehicles}:{})
  }
 }
 const pois=bundle.pois.filter(p=>p.type!=='extract')
 const start=bundle.pois.findIndex(p=>p.type==='extract')
 pois.splice(start<0?pois.length:start,0,...base)
 return {pois,
  extractFees:undefined,exitsByMode:Object.keys(exitsByMode).length?exitsByMode:undefined}
}
