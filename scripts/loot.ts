import {model} from '../ui/model.ts'
import type {World,Position} from '../ui/types.ts'
import {categories,type Group,type Counts,type LootPack,type LootPoint} from '../ui/loot.ts'

type Label=[Group,string]
const labels:Record<string,Label>={
 safe:['safe','保险箱'],'bank-safe':['safe','银行保险箱'],jacket:['jacket','夹克'],'pc-block':['computer','电脑机箱'],
 'weapon-box':['weapon','武器箱'],'grenade-box':['weapon','手雷箱'],'wooden-ammo-box':['weapon','木制弹药箱'],
 medbag:['medical','医疗包'],medcase:['medical','医疗箱'],'medical-supply-crate':['medical','医疗补给箱'],
 toolbox:['tools','工具箱'],'technical-supply-crate':['tools','技术补给箱'],'wooden-crate':['tools','木箱'],
 'ground-cache':['cache','地面藏匿点'],'buried-barrel-cache':['cache','埋藏桶'],'shturmans-stash':['cache','施图曼的藏匿点'],
 drawer:['drawer','文件柜抽屉'],'duffle-bag':['bags','旅行包'],'plastic-suitcase':['bags','行李箱'],
 'ration-supply-crate':['other','口粮补给箱'],'cash-register':['other','收银机'],'bank-cash-register':['other','银行收银机'],
 'dead-scav':['other','Scav 遗体'],'scav-body':['other','Scav 遗体'],'pmc-body':['other','PMC 遗体'],
 'outdated-pc-block':['computer','旧电脑机箱'],'gaming-pc':['computer','游戏电脑'],
 'unlocked-medical-supply-crate':['medical','医疗补给箱'],'opened-technical-supply-crate':['tools','技术补给箱'],
 'unlocked-ration-supply-crate':['other','口粮补给箱'],'luggage-suitcase':['bags','行李箱'],
 'safe-ammo-compartment':['safe','保险箱弹药隔间'],'unlocked-wooden-crate':['tools','木箱'],
 'cash-register-tar2-2':['other','收银机'],'black-weapon-crate':['weapon','黑色武器箱'],
 corpse:['other','遗体'],'soldier-body':['other','士兵遗体'],'usec-body':['other','USEC 遗体'],
 'civilian-body':['other','平民遗体'],'lab-technician-body':['other','实验员遗体']
}
export interface LootSource{
 lootContainers:{position:Position;lootContainer:string}[]
 lootLoose:{position:Position;items:string[]}[]
}
export type ContainerNames=Record<string,{id?:string;normalizedName:string}>
export function compileLoot(data:World,world:LootSource,containers:ContainerNames,names:Record<string,string>):LootPack{
 const geo=model(data),counts=Object.fromEntries(categories.map(k=>[k,0])) as Counts
 const points:LootPoint[]=[],seen=new Map<string,LootPoint>()
 function position(p:Position){
  if(![p.x,p.y,p.z].every(Number.isFinite))throw Error('Missing loot coordinate')
  return {...p,bid:geo.byPoint([p.x,p.z])?.id??0,floor:geo.elevation(p)}
 }
 for(const {lootContainer,position:p} of world.lootContainers){
  const type=containers[lootContainer]?.normalizedName||lootContainer
  const templateId=containers[lootContainer]?.id??lootContainer
  const id=[templateId,p.x,p.y,p.z].join('/')
  const prev=seen.get(id)
  if(prev){prev.count++;continue}
  const [group,name]=labels[type]??['other',type]
  const point={...position(p),group,type,templateId,name,items:[],count:1}
  seen.set(id,point);points.push(point);counts[group]++
 }
 for(const {position:p,items} of world.lootLoose){
  points.push({...position(p),type:'loose',group:'loose',name:'散落物资',count:1,
   items:items.map(itemId=>({itemId,name:names[itemId]||itemId}))})
  counts.loose++
 }
 return {key:data.key,counts,points}
}
