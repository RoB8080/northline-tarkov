import type {pick} from './qa-pick'
export const tags=['战术点','物资点','危险区','地图纠错','其他']
export type Pin=NonNullable<ReturnType<typeof pick>>&{id:number;tag:string;note:string;created:string;image:string}
export const imageName=(id:number)=>'pin_'+String(id).padStart(2,'0')+'.png'
export function mergePins(current:Pin[],text:string,mapId:string){
 if(text.length>3000000)throw Error('标记文件过大')
 const data=JSON.parse(text)
 if(data.mapId!==mapId)throw Error('请切换到对应地图后导入')
 if(data.version!==1||!Array.isArray(data.annotations)||data.annotations.length>1000)throw Error('无效的标记文件')
 const rows=[...current]
 const coord=(p:Record<string,number>)=>p&&['x','y','z'].every(k=>Number.isFinite(p[k])&&Math.abs(p[k])<100000)
 const seen=new Set(rows.map(a=>[a.created,a.scene.x,a.scene.y,a.scene.z,a.tag,a.note].join('|')))
 let id=rows.reduce((n,r)=>Math.max(n,r.id),0)
 for(const a of data.annotations){
  const v=a?.camera?.view
  if(!v||a.mapId!==mapId||!tags.includes(a.tag)||typeof a.note!=='string'||a.note.length>240||
   !coord(a.scene)||!coord(a.world)||!coord(a.camera.position)||!coord(a.camera.target)||
   typeof a.created!=='string'||!Number.isFinite(Date.parse(a.created))||typeof a.kind!=='string'||typeof a.layer!=='string'||
   !['A','B','C','D'].includes(a.cut?.mode)||
   (a.cut.sections!=null&&(!Array.isArray(a.cut.sections)||a.cut.sections.length>512||a.cut.sections.some((s:number[])=>!Array.isArray(s)||s.length!==2||!Number.isInteger(s[0])||s[0]<1||!Number.isFinite(s[1])||s[1]===0)))||!Number.isFinite(a.floor)||!Number.isFinite(a.cut.override)||!Number.isInteger(a.cut.bid)||
   ![v.x,v.z,v.range,v.pitch,v.yaw,a.screen?.u,a.screen?.v].every(Number.isFinite)||
   Math.abs(v.x)>100000||Math.abs(v.z)>100000||v.pitch<=0||v.pitch>90||v.range<1||v.range>10000||
   [a.screen.u,a.screen.v].some(k=>k<0||k>1))throw Error('标记数据不完整')
  const key=[a.created,a.scene.x,a.scene.y,a.scene.z,a.tag,a.note].join('|')
  if(seen.has(key))continue
  seen.add(key)
  rows.push({...a,id:++id,image:imageName(id)})
 }
 return rows
}
