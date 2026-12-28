import type {Task,Status} from './types.ts'
import type {Game} from './profile.ts'

export type Pair=[string,string]
export type Entry={id:string;name:Pair;short:Pair;w:number;h:number;group:Pair;category:Pair;icon?:string}
const han=/\p{Script=Han}/u
type Names=Pick<Entry,'name'|'short'>
export function itemSubtitle(i:Names,lang:0|1){
 if(lang===0)return i.name[1]
 const short=i.short[1]?.trim()
 return short&&short!==i.name[1].trim()&&!han.test(short)?short:null
}
export function materialLabel(i:Names,lang:0|1){
 const short=i.short[lang]?.trim()
 if(!lang&&han.test(i.name[0])&&!han.test(short))return i.name[0]
 return short||i.name[lang]
}
type Objective={id:string;optional:boolean}
export type QuestRow={taskId:string;itemIds:string[];consumeCount:number;count:number;foundInRaid:boolean;find?:Objective;give?:Objective}
type Station={normalizedName:string;names:Pair;levels:number[]}
export type Catalog={
 doors?:import('./door-keys.ts').DoorIndex
 items:Entry[];stations:Record<string,Station>;rows:[string,string,number,string,number,boolean][]
 spots:Record<string,[string,number][]>;prices:Record<string,[number|null,number|null]>
 quests:QuestRow[];taskNames:Record<string,Pair>;extra:Task[]
}
export type Levels=Record<string,number>
export const levelKey=(game:Game)=>'northline.hideout.v1.'+game
export function readLevels(text:string|null,stations:Catalog['stations']){
 const out:Levels={}
 try{
  const data=JSON.parse(text||'{}')
  for(const [id,s] of Object.entries(stations))if(s.levels.includes(data[id]))out[id]=data[id]
 }catch{}
 return out
}
export function compactCost(code:string,count:number){
 const symbol=code==='RUB'?'₽':code==='EUR'?'€':code==='USD'?'$':''
 if(!symbol)return null
 if(count>=1_000_000&&count%100_000===0)return symbol+(count/1_000_000)+'M'
 if(count>=1000&&count%100===0)return symbol+(count/1000)+'k'
 return symbol+count.toLocaleString('en-US')
}

// Match flex-wrap packing, reserving a place for the overflow control only if needed.
export function materialFit(widths:number[],space:number,gap:number,more:number){
 let row=1,used=0,fit=0
 for(const [i,width] of widths.entries()){
  if(used&&used+gap+width>space){row++;used=0}
  if(row>2)break
  used+=width+(used?gap:0)
  if(i===widths.length-1)return widths.length
  if(row===1||used+gap+more<=space)fit=i+1
 }
 return fit
}
export type Demand={key:string;owner:string;count:number;fir:boolean;done:boolean;alternatives?:number;level?:number;findOnly?:boolean}
export type Balance={tasks:Demand[];home:Demand[];total:number;fir:number;possible:number;built:number;needed:number;homeFir:number}
export function balance(data:Catalog,levels:Levels,get:(id:string)=>Status,objectives:string[],available:Set<string>){
 const completed=new Set(objectives)
 const totals=new Map<string,Balance>()
 const seen=new Set<string>()
 function add(id:string,r:Demand){
  let b=totals.get(id)
  if(!b){b={tasks:[],home:[],total:0,fir:0,possible:0,built:0,needed:0,homeFir:0};totals.set(id,b)}
  const home=r.level!=null
  ;(home?b.home:b.tasks).push(r)
  if(r.done){b.built++;return}
  if(r.findOnly)return
  // An alternative is a shared turn-in target, not a debt for each candidate.
  if(r.alternatives){b.possible+=r.count;return}
  b.total+=r.count
  if(r.fir)b.fir+=r.count
  if(home){b.needed+=r.count;if(r.fir)b.homeFir+=r.count}
 }
 for(const q of data.quests){
  const objective=q.give??q.find
  if(!objective||objective.optional||!available.has(q.taskId)||seen.has(objective.id))continue
  seen.add(objective.id)
  const ids=new Set(q.itemIds)
  const done=get(q.taskId)==='done'||completed.has(objective.id)
  for(const id of ids)add(id,{owner:q.taskId,key:objective.id,done,count:q.give?q.consumeCount:q.count,findOnly:!q.give,
   alternatives:ids.size>1?ids.size:undefined,fir:!!q.foundInRaid})
 }
 for(const [key,owner,level,id,count,fir] of data.rows){
  add(id,{key,owner,level,done:(levels[owner]||0)>=level,count,fir})
 }
 for(const b of totals.values())for(const list of [b.tasks,b.home])list.sort((a,b)=>Number(a.done)-Number(b.done)||Number(!!a.alternatives)-Number(!!b.alternatives))
 return totals
}
export function shopping(totals:Map<string,Balance>){
 return [...totals].filter(([,b])=>b.needed>0).sort(([,a],[,b])=>Number(!!b.homeFir)-Number(!!a.homeFir)||b.needed-a.needed)
}
export const normalize=(q:string)=>q.normalize('NFKC').toLowerCase().replace(/\s+/g,'')
export const terms=(i:Entry)=>normalize([...i.name,...i.short].join(' '))
export const reference=(data:Catalog,id:string)=>data.prices[id]?.[0]??data.prices[id]?.[1]??null
export const perSlot=(data:Catalog,i:Entry)=>{
 const price=reference(data,i.id)
 return price==null?null:Math.round(price/Math.max(1,i.w*i.h))
}
export function listSlice(scroll:number,h:number,n:number){
 const start=Math.max(0,Math.min(Math.floor(scroll/56),n-Math.ceil(h/56))-4)
 return [start,Math.min(n,start+Math.ceil(h/56)+10)]
}
export function photo(i:Entry){
 const key=i.icon??i.id
 return /^[a-zA-Z0-9_-]+$/.test(key)?'https://assets.tarkov.dev/'+key+'-base-image.webp':undefined
}
export function containerRefs(i:Entry):Pair[]{
 const c=i.category[1]+' '+i.group[1]
 if(/medic|medkit|pills|injector|trauma/i.test(c))return [['医疗包','Med bags'],['医疗物资箱','Medical crates']]
 if(/valuable|money|note|document|map/i.test(c))return [['保险箱','Safes'],['文件柜','Filing cabinets']]
 if(/key/i.test(c))return [['夹克','Jackets'],['文件柜','Filing cabinets']]
 if(/electronic|energy element/i.test(c))return [['电脑机箱','PC blocks'],['工具箱','Toolboxes']]
 if(/material|tool|fuel|flammable/i.test(c))return [['工具箱','Toolboxes'],['技术物资箱','Technical crates']]
 if(/weapon|ammo|magazine|gear|round/i.test(c))return [['武器箱','Weapon boxes'],['补给箱','Supply crates']]
 if(/food|provision|drink/i.test(c))return [['食品箱','Ration crates'],['旅行包','Duffel bags']]
 if(/task item|pass document/i.test(c))return []
 return [['旅行包','Duffel bags'],['埋藏点','Caches']]
}
async function load(name:string){
 const res=await fetch('./catalog/'+name+'.pack')
 if(!res.ok||!res.body)throw Error('Catalog unavailable')
 return new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).json()
}
let sharedPack:ReturnType<typeof load>|undefined
export async function catalog(game:Game):Promise<Catalog>{
 const [shared,mode]=await Promise.all([sharedPack??=load('shared').catch(e=>{sharedPack=undefined;throw e}),load(game)])
 return {...shared,...mode}
}

const sources:Record<string,string[]>={
 'Med bags':['medbag','medcase'],'Medical crates':['medical-supply-crate'],Safes:['safe'],
 'Filing cabinets':['drawer'],Jackets:['jacket'],'PC blocks':['pc-block'],Toolboxes:['toolbox'],
 'Technical crates':['technical-supply-crate'],'Weapon boxes':['weapon-box','wooden-ammo-box'],
 'Supply crates':['wooden-crate'],'Ration crates':['ration-supply-crate'],'Duffel bags':['duffle-bag'],
 Caches:['ground-cache','buried-barrel-cache']
}
export function containerTypes(item:Entry){return containerRefs(item).flatMap(pair=>sources[pair[1]]??[])}
