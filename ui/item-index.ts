import {completed as taskComplete,excluded} from './relations.ts'
import type {Prices} from './live-prices.ts'
import {goalDone} from './objectives.ts'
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
export type QuestRow={taskId:string;itemIds:string[];consumeCount:number;count:number;foundInRaid:boolean;find?:Objective;give?:Objective;plant?:Objective}
type Station={normalizedName:string;names:Pair;levels:number[]}
export type Ingredient=[id:string,count:number,attributes?:{tool?:boolean;functional?:boolean;minLevel?:number;foundInRaid?:boolean}]
export type Recipe={
 id:string;owner:string;level:number;inputs:Ingredient[];output:Ingredient
 task?:string;duration?:number;limit?:number;editions?:string[];questItems?:string[]
}
export type Recipes={crafts:Recipe[];barters:Recipe[];questNames:Record<string,Pair>}
export function recipeIndex(recipes?:Recipes){
 const bucket=()=>new Map<string,Recipe[]>()
 const craftsFor=bucket(),craftsUsing=bucket(),bartersFor=bucket(),bartersUsing=bucket()
 function link(list:Recipe[],outputs:Map<string,Recipe[]>,inputs:Map<string,Recipe[]>){
  function add(index:Map<string,Recipe[]>,id:string,r:Recipe){
   const rows=index.get(id)
   if(rows)rows.push(r)
   else index.set(id,[r])
  }
  for(const r of list){
   add(outputs,r.output[0],r)
   for(const id of new Set([...r.inputs.map(i=>i[0]),...(r.questItems??[])]))add(inputs,id,r)
  }
 }
 link(recipes?.crafts??[],craftsFor,craftsUsing)
 link(recipes?.barters??[],bartersFor,bartersUsing)
 return {craftsFor,craftsUsing,bartersFor,bartersUsing}
}
export function detailOptions(index:ReturnType<typeof recipeIndex>,id:string,locations:[string,number,number][],doors:number){
 const obtain=[...index.craftsFor.get(id)??[],...index.bartersFor.get(id)??[]]
 const uses=[...index.craftsUsing.get(id)??[],...index.bartersUsing.get(id)??[]]
 const total=new Set([...obtain,...uses]).size
 const maps=locations.slice().sort((a,b)=>b[1]+b[2]-a[1]-a[2])
 const points=maps.reduce((n,[,loose,containers])=>n+loose+containers,doors)
 return {obtain,uses,total,points,maps,top:maps.slice(0,6),initial:total&&!points?'recipes' as const:'places' as const}
}
export function recipeGate(r:Recipe,levels:Levels,ll:Levels,get:(id:string)=>Status){
 const craft=r.duration!=null
 const current=craft?levels[r.owner]:ll[r.owner]
 const missingTask=!!r.task&&!taskComplete(get(r.task))
 const missingLevel=current!=null&&current<r.level
 const unlocked=missingTask||missingLevel?false:current==null||!Number.isFinite(r.level)||r.editions?.length?null:true
 return {current,missingTask,missingLevel,unlocked}
}
export type TemplateCounts=Record<string,Record<string,number>>
export type Catalog={
 containerCounts?:TemplateCounts;containerDelta?:TemplateCounts
 recipes?:Recipes
 doors?:import('./door-keys.ts').DoorIndex
 items:Entry[];stations:Record<string,Station>;rows:[string,string,number,string,number,boolean][]
 spots:Record<string,[string,number][]>;game:Game
 quests:QuestRow[];taskNames:Record<string,Pair>;tasks:Task[]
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
export type Demand={key:string;owner:string;count:number;fir:boolean;done:boolean;alternatives?:number;level?:number;optional?:boolean;findOnly?:boolean;plant?:boolean;site?:string}
export function demandLabel(row:Demand,en:boolean){
 if(row.level!=null)return ''
 if(row.plant)return en?'Plant':'放置'
 if(row.findOnly)return en?'Find only':'仅寻找'
 return en?'Hand in':'上交'
}
export type Balance={tasks:Demand[];home:Demand[];total:number;fir:number;possible:number;built:number;needed:number;homeFir:number}
export function balance(data:Catalog,levels:Levels,get:(id:string)=>Status,objectives:string[],available:Set<string>){
 const completed={objectives:new Set(objectives)}
 const totals=new Map<string,Balance>()
 const seen=new Set<string>()
 function add(id:string,r:Demand){
  let b=totals.get(id)
  if(!b){b={tasks:[],home:[],total:0,fir:0,possible:0,built:0,needed:0,homeFir:0};totals.set(id,b)}
  const home=r.level!=null
  ;(home?b.home:b.tasks).push(r)
  if(r.optional)return
  if(r.done){b.built++;return}
  if(r.findOnly)return
  // An alternative is a shared objective, not a debt for each candidate.
  if(r.alternatives){b.possible+=r.count;return}
  b.total+=r.count
  if(r.fir)b.fir+=r.count
  if(home){b.needed+=r.count;if(r.fir)b.homeFir+=r.count}
 }
 for(const q of data.quests){
  const consume=q.plant??q.give
  const objective=consume??q.find
  const key=q.taskId+':'+objective?.id
  if(!objective||!available.has(q.taskId)||excluded(get(q.taskId))||seen.has(key))continue
  seen.add(key)
  const ids=new Set(q.itemIds)
  const done=taskComplete(get(q.taskId))||goalDone(completed,q.taskId,objective.id)
  for(const id of ids)add(id,{owner:q.taskId,key:objective.id,done,count:consume?q.consumeCount:q.count,optional:objective.optional,findOnly:!consume,plant:!!q.plant,
   alternatives:ids.size>1?ids.size:undefined,fir:!!q.foundInRaid})
 }
 for(const [key,owner,level,id,count,fir] of data.rows){
  add(id,{key,owner,level,done:(levels[owner]||0)>=level,count,fir})
 }
 for(const b of totals.values()){
  // Number sites in quest order before completed objectives move to the bottom.
  const sites=new Map<string,Demand[]>()
  for(const row of b.tasks)if(row.plant){
   const group=sites.get(row.owner)??[]
   group.push(row)
   sites.set(row.owner,group)
  }
  for(const group of sites.values())if(group.length>1)group.forEach((r,i)=>{r.site=(i+1)+'/'+group.length})
  for(const list of [b.tasks,b.home])list.sort((a,b)=>Number(a.done)-Number(b.done)||Number(!!a.alternatives)-Number(!!b.alternatives))
 }
 return totals
}
export function shopping(totals:Map<string,Balance>){
 return [...totals].filter(([,b])=>b.needed>0).sort(([,a],[,b])=>Number(!!b.homeFir)-Number(!!a.homeFir)||b.needed-a.needed)
}
export const normalize=(q:string)=>q.normalize('NFKC').toLowerCase().replace(/\s+/g,'')
export const terms=(i:Entry)=>normalize([...i.name,...i.short].join(' '))
export const reference=(prices:Prices,id:string)=>prices[id]?.avg??prices[id]?.low??prices[id]?.sell??null
export const perSlot=(prices:Prices,i:Entry)=>{
 const price=reference(prices,i.id)
 return price==null?null:Math.round(price/Math.max(1,i.w*i.h))
}
// Keep missing values last and never compare raw amounts in unlike currencies.
export function compareValues(prices:Prices,a:string,b:string,left:number,right:number){
 if(left>=0&&right>=0){
  const order={RUB:0,EUR:1,USD:2}
  const diff=order[prices[a].currency]-order[prices[b].currency]
  if(diff)return diff
 }
 return right-left
}
export function listSlice(scroll:number,h:number,n:number){
 const start=Math.max(0,Math.min(Math.floor(scroll/56),n-Math.ceil(h/56))-4)
 return [start,Math.min(n,start+Math.ceil(h/56)+10)]
}
export function photo(i:Pick<Entry,'id'|'icon'>){
 const key=i.icon??i.id
 return /^[a-zA-Z0-9_-]+$/.test(key)?'https://assets.tarkov.dev/'+key+'-base-image.webp':undefined
}
async function load(name:string){
 const res=await fetch('./catalog/'+name+'.pack')
 if(!res.ok||!res.body)throw Error('Catalog unavailable')
 return new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).json()
}
let sharedPack:ReturnType<typeof load>|undefined
const modes=new Map<Game,Promise<Catalog>>()
export function catalog(game:Game){
 let result=modes.get(game)
 if(!result){
  result=unpack(game).catch(e=>{modes.delete(game);throw e})
  modes.set(game,result)
 }
 return result
}
async function unpack(game:Game):Promise<Catalog>{
 const start=performance.now()
 const [shared,mode]=await Promise.all([sharedPack??=load('shared').catch(e=>{sharedPack=undefined;throw e}),load(game)])
 performance.measure('nl:catalog-'+game,{start})
 // Discard legacy prices when using an older external catalogue.
 const result={...shared,...mode,game}
 delete result.prices
 return result
}
