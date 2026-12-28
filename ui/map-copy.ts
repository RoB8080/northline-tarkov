import type {Bundle} from './types.ts'
type Pair=[string,string]
const crew:Pair=['载员舱','Crew Quarters']
const platform:Pair=['局部平台','Local Platforms']
const decks:Record<string,Record<number,Pair>>={
 icebreaker:{[-2]:['下层机舱','Lower Engine Room'],[-1]:['轮机舱与艉部','Engine Room & Stern'],1:['船艏与 C-3','Bow & C-3'],2:['艉部直升机甲板','Stern Helipad'],3:crew,4:crew,5:crew,6:['上层舱室','Upper Cabins'],7:['C-1 舱','Compartment C-1']},
 terminal:{1:['港区地面','Port Grounds'],2:platform,3:platform,4:['仓库屋顶','Warehouse Roof']}
}
export function deckTitle(map:string,ordinal:number,en:boolean){return decks[map]?.[ordinal]?.[en?1:0]}
const port:[number,number,...Pair][]=[
 [261.7,-241.7,'客运楼','Marine Station'],[137.4,-167.3,'行政楼','Administration'],
 [153.1,143.7,'油库','Oil Storage'],[89.5,-431.9,'货运机库','Cargo Hangar']
]
const rooms:Record<string,Pair>={
 一号房钥匙:['01 号房','Room 01'],二号房钥匙:['02 号房','Room 02'],三号房钥匙:['03 号房','Room 03'],四号房钥匙:['04 号房','Room 04'],
 停尸房钥匙:['停尸房','Corpse Room'],行刑室钥匙:['行刑室','Torture Room'],观察室钥匙:['观察室','Observation Room']
}
export function applyMapCopy({data,pois}:Bundle){
 if(data.key==='terminal')data.labels=port.map(([x,z,zh,text])=>({position:[x,z],zh,text}))
 if(data.key!=='the-labyrinth')return
 data.labels=[]
 for(const p of pois){
  const pair=rooms[p.name]
  if(pair)data.labels.push({position:[p.x,p.z],zh:pair[0],text:pair[1]})
  if(p.type==='extract')for(const exit of p.exits){
   if(exit.name==='labir_exit')p.name=exit.label='向上通路'
   if(exit.name==='labyrinth_secret_tagilla_key')p.name=exit.label='阿里阿德涅之线'
  }
 }
}
