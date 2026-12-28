import {exitName} from '../ui/places.ts'
import type {ExitRecord,Exit,ExitPOI} from '../ui/extracts.ts'

const nicknames:Record<string,string>={
 heli:'直升机撤离',nakatani_stairs_free_exit:'中谷地下楼梯',coop_exit:'Scav 合作检查站',groundzero_secret_adaptation:'塔科夫塔楼售楼处',
 sniper_exit:'米拉大街',unity_free_exit:'紧急情况部检查站',sandbox_vexit:'警察封锁线车辆撤离',
 gasstation:'老加油站',crossroads:'十字路口',rail_milbase:'通往军事基地的铁路',
 trailerpark:'拖车公园',zb1011:'ZB-1011',zb1013:'ZB-1013',auto:'宿舍区车辆撤离',
 'old road gate':'旧路大门','ruaf roadblock':'俄军路障','ruaf gate':'俄军大门',
 'un roadblock':'联合国路障',outskirts:'郊区',coop_boiler:'锅炉房','factory gate':'工厂大门',
 'south v-ex':'南部车辆撤离'
}
function canonical(key:string,name:string){
 const prefix='ex_'+key+'_'
 const raw=name.toLowerCase()
 return (raw.startsWith(prefix)?raw.slice(prefix.length):raw)
  .replace(/^(pmc|scav)_/,'').replace(/_(pmc|scav)$/,'')
}
function label(key:string,record:ExitRecord,names:Record<string,string>):Exit{
 const n=canonical(key,record.name)
 const coop=n.split('_').includes('coop')||n==='exfil_scavcooperation'||(key==='woods'&&n==='factory gate')
 return {...record,label:exitName(key,record.name)??(n==='auto'&&key!=='customs'?'车辆撤离':nicknames[n]||n.replaceAll('_',' ')),coop,
  ...(record.transferItem?{feeName:names[record.transferItem.item]}:{})}
}

// Only auto-pair verified convex volumes. No geometry means no automatic merge.
function intersects(a:Exit,b:Exit){
 const p=a.outline,q=b.outline
 if(!(Math.min(a.top,b.top)>Math.max(a.bottom,b.bottom))||p?.length!==4||q?.length!==4)return false
 return [p,q].every(poly=>{
  let sign=0
  return poly.every((v,i)=>{
   const w=poly[(i+1)%4],r=poly[(i+2)%4]
   const axis=(t:typeof v)=>(w.x-v.x)*(t.z-v.z)-(w.z-v.z)*(t.x-v.x)
   const turn=Math.sign(axis(r))
   if(!turn||sign&&sign!==turn)return false
   sign=turn
   const m=p.map(axis),n=q.map(axis)
   return Math.max(...m)>Math.min(...n)&&Math.max(...n)>Math.min(...m)
  })
 })
}
function match(key:string,a:Exit,b:Exit){
 if(!((a.faction==='pmc'&&b.faction==='scav')||(b.faction==='pmc'&&a.faction==='scav')))return false
 if(!(a.id&&a.id===b.id)&&canonical(key,a.name)!==canonical(key,b.name))return false
 if(a.coop!==b.coop||a.switch!==b.switch||a.transferItem?.item!==b.transferItem?.item||a.transferItem?.count!==b.transferItem?.count)return false
 if(!a.switches||!b.switches||JSON.stringify([...a.switches].sort())!==JSON.stringify([...b.switches].sort()))return false
 const p=a.position,q=b.position
 return Math.hypot(p.x-q.x,p.y-q.y,p.z-q.z)<=5&&intersects(a,b)
}
export function compileExits(key:string,input:ExitRecord[],names:Record<string,string>):ExitPOI[]{
 const records=input.filter(e=>e.position).map(e=>label(key,e,names))
 const matches=records.map(a=>records.filter(b=>match(key,a,b)))
 const used=new Set<Exit>(),out:ExitPOI[]=[]
 records.forEach((a,i)=>{
  if(used.has(a))return
  const b=matches[i][0]
  const pair=matches[i].length===1&&matches[records.indexOf(b)].length===1
  const exits=pair?(a.faction==='pmc'?[a,b]:[b,a]):[a]
  if(pair)used.add(b)
  const p=a.position,q=pair?b.position:p
  out.push({type:'extract',name:exits[0].label,exits,x:(p.x+q.x)/2,y:(p.y+q.y)/2,z:(p.z+q.z)/2})
 })
 return out
}
