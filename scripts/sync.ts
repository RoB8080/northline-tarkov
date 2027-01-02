import {compileTransits} from './transits.ts'
import places from '../ui/place-names.json' with {type:'json'}
import {primaryMap} from '../ui/map-modes.ts'
import eol from '../overrides/end-of-the-line.public.json' with {type:'json'}
import {gzipSync,gunzipSync} from 'node:zlib'
import {compileBtr,type Station} from './btr.ts'
import {exitName} from '../ui/places.ts'
import {compileExits} from './extracts.ts'
import type {ExitRecord,POI} from '../ui/extracts.ts'
import {compileLoot,type LootSource,type ContainerNames} from './loot.ts'
import {unlinkSync,readFileSync,writeFileSync,existsSync,mkdirSync,renameSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {spawnSync} from 'node:child_process'
import {model,markers,box} from '../ui/model.ts'
import type {Anchor} from '../ui/model.ts'
import type {QuestLogic,QuestRule,QuestOutcome,TaskCondition,Goal,World,Task,Position,Feature,Vec,NavConfig,MapEntry,Log} from '../ui/types.ts'
interface Region extends LootSource{transits?:{id:string;map:string}[];btrStops?:Station[];normalizedName:string;id:string;scenePath:string;spawns:{sides:string[];categories:string[];position:Position}[];extracts:ExitRecord[];locks:{key:string;position:Position}[]}
type Zone=import('../ui/types.ts').TaskZone
type SourceObjective=QuestRule & {
 count?:number;items?:string[];questItem?:string;foundInRaid?:boolean;optional?:boolean
 targetNames?:string[];requiredKeys?:(string|string[])[];zones?:Zone[]
 possibleLocations?:{map:string;positions:Position[];position?:never}[];maps?:string[]
}
type SourceTask=QuestLogic & {
 id:string;wikiLink?:string;factionName:Task['factionName'];name:string;trader:string;minPlayerLevel:number
 experience:number;taskRequirements:(Omit<TaskCondition,'id'>&{task:string})[]
 restartable?:boolean;map?:string;objectives:SourceObjective[]
}
interface Catalog{itemNames:Record<string,string>;tasks:SourceTask[]}
type Input={features:Feature[];viewbox:Vec;meta:{btrWet?:Vec[][][];raster?:World['raster'];layers:{name:string;extents?:{bounds:[Vec,Vec,string][];height:Vec}[]}[];bounds:Vec[];svgBounds?:Vec[];labels:World['labels'];coordinateRotation:number;author:string}}
type Override=Partial<NavConfig>&{spawn?:number}

import {network} from '../ui/grid.ts'
import {geometry} from '../ui/geometry.ts'
const read=<T>(p:string):T=>JSON.parse(readFileSync(p,'utf8').replace(/^\uFEFF/,''))
export function save(p:string,data:unknown){
 const tmp=p+'.tmp'
 const bytes=Buffer.isBuffer(data)?data:Buffer.from(JSON.stringify(data))
 if(existsSync(p)&&readFileSync(p).equals(bytes))return
 writeFileSync(tmp,bytes)
 // Windows readers may briefly hold the old package during a hot reload.
 for(let i=0;;i++){
  try{return renameSync(tmp,p)}
  catch(e){
   if(i===8&&/^maps\/[a-z0-9-]+(?:(?:\.loot)?\.json|(?:\.relief)?\.bin)$/.test(p)&&(e as NodeJS.ErrnoException).code==='EPERM'){
    // A Windows file watcher may keep a non-deletable handle on a generated asset.
    const previous=readFileSync(p)
    try{
     writeFileSync(p,bytes)
     if(!readFileSync(p).equals(bytes))throw Error('Generated asset write mismatch')
    }catch(err){writeFileSync(p,previous);throw err}
    unlinkSync(tmp)
    return
   }
   if(i===8||!['EPERM','EBUSY','EACCES'].includes((e as NodeJS.ErrnoException).code||''))throw e
   Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,50*(i+1))
  }
 }
}
// Static responses are dictionaries keyed by ID. Keep objective zone geometry
// in source XYZ, with the original map IDs for consumers of the zone graph.
export function staticCatalog(data:{tasks:Record<string,Catalog['tasks'][number]>},titles:Record<string,string>,itemNames:Catalog['itemNames']):Catalog{
 const tasks=Object.values(data.tasks).map(t=>{
  const name=titles[t.name]
  if(!name||!t.taskRequirements.every(p=>data.tasks[p.task]))throw Error('Invalid task '+t.id)
  return {...t,name}
 })
 return {tasks,itemNames}
}
const source='../tarkov-stash-engine/progress_sync/'
export const titles:Record<string,string>={customs:'海关',woods:'森林',shoreline:'海岸线',factory:'工厂（日间）','night-factory':'工厂（夜间）','the-labyrinth':'迷宫',lighthouse:'灯塔',reserve:'储备站',interchange:'立交桥','ground-zero':'中心区','ground-zero-21':'中心区 21+','streets-of-tarkov':'塔科夫街区',icebreaker:'破冰船',terminal:'码头','end-of-the-line':'终点站','the-lab':'实验室'}
const traders:Record<string,string>={'54cb5777':'Therapist','54cb50c7':'Prapor','58330581':'Skier','5a7c2eca':'Mechanic','5935c25f':'Peacekeeper','5c0647fd':'Jaeger','6617beea':'Ref','579dc571':'Fence','5ac3b934':'Ragman','638f541a':'Lightkeeper','656f0f98':'BTR Driver'}
type ProgressSnapshot={game_mode:string;enabled:boolean;active_task_ids:string[];direct_completed_task_ids:string[];completed_objective_ids?:string[];generated_at:string}
export function progress(p=read<ProgressSnapshot>(source+'task_progress_from_logs.json')):Log{
 if(p.game_mode!=='pve'||!p.enabled)throw Error('Invalid PvE log snapshot')
 return {active:p.active_task_ids,done:p.direct_completed_task_ids||[],objectives:p.completed_objective_ids||[],at:p.generated_at}
}
function applyIndoorLinks(tasks:Task[]){
 for(const l of eol.links){
  const task=tasks.find(t=>t.id===l.task)
  const goal=task?.goals.find(g=>g.id===l.objective)
  if(task&&goal)for(const maps of [task.maps,goal.maps])if(!maps.includes('end-of-the-line'))maps.push('end-of-the-line')
 }
}
type RawItem={item:string;count:number;attributes?:NonNullable<import('../ui/item-index.ts').Ingredient[2]>}
type RawRecipe={id:string;requiredItems:RawItem[];taskUnlock?:string|null}
type Craft=RawRecipe&{productItem:RawItem;station:string;level:number;duration:number;gameEditions?:string[];requiredQuestItems?:{item:string}[]}
type Barter=RawRecipe&{offeredItem:RawItem;trader:string;minTraderLevel:number;buyLimit?:number|null}
export function compileRecipes(crafts:Craft[],barters:Barter[],questName:(id:string)=>[string,string]):import('../ui/item-index.ts').Recipes{
 const questNames:Record<string,[string,string]>={}
 function item({item,count,attributes}:RawItem):import('../ui/item-index.ts').Ingredient{
  if(!item||!Number.isFinite(count)||count<=0)throw Error('Invalid recipe ingredient')
  return attributes&&Object.keys(attributes).length?[item,count,attributes]:[item,count]
 }
 function base(r:RawRecipe,owner:string,level:number,output:RawItem){
  if(!owner||!Number.isInteger(level))throw Error('Invalid recipe source '+r.id)
  return {id:r.id,owner,level,inputs:r.requiredItems.map(item),output:item(output),task:r.taskUnlock??undefined}
 }
 return {crafts:crafts.map(c=>{
  if(!Number.isFinite(c.duration)||c.duration<0)throw Error('Invalid craft duration '+c.id)
  const ids=c.requiredQuestItems?.map(q=>q.item)
  for(const id of ids??[])questNames[id]=questName(id)
  return {...base(c,c.station,c.level,c.productItem),duration:c.duration,
   questItems:ids?.length?ids:undefined,editions:c.gameEditions?.length?c.gameEditions:undefined}
 }),barters:barters.map(b=>({...base(b,traders[b.trader.slice(0,8)],b.minTraderLevel,b.offeredItem),limit:b.buyLimit??undefined})),questNames}
}
// Empty reward lists mean no effect. Preserve every populated list, including
// unlocks, trader standing, item attributes and any future effect categories.
function outcome(raw?:QuestOutcome){
 if(!raw)return
 const entries=Object.entries(raw).filter(([,v])=>!Array.isArray(v)||v.length)
 return entries.length?Object.fromEntries(entries):undefined
}
function taskReference(rule:QuestRule){
 if(!rule.task||!rule.status?.length)throw Error('Invalid taskStatus condition '+rule.id)
 return {id:rule.task,status:rule.status}
}
export function tasksFrom(cat:Catalog,worlds:Region[]){
 const maps=new Map(worlds.map(w=>[w.id,w.normalizedName]))
 const tasks:Task[]=[],byMap:Record<string,Anchor[]>={}
 const item=(k:string)=>cat.itemNames[k]||'未知物品'
 for(const t of cat.tasks){
  const ids=new Set<string>(t.map?[t.map]:[]),goals:Task['goals']=[]
  for(const o of t.objectives){
   for(const id of o.maps||[])ids.add(id)
   if(o.type==='taskStatus')taskReference(o)
   // Keep the original predicates alongside display labels. Never flatten the
   // source key alternatives or overwrite the source map IDs with UI aliases.
   const {items:rawItems,maps:mapIds,foundInRaid:fir,targetNames:targets,description,...conditions}=o
   const items=rawItems??(o.questItem?[o.questItem]:[])
   goals.push({...conditions,...(description&&description!==o.id?{description}:{}),
    items:items.map(item),itemIds:items,fir,mapIds:mapIds?.length?mapIds:undefined,
    targets:targets??[],keys:[...new Set((o.requiredKeys||[]).flat().map(item))],
    maps:[...new Set([...(o.maps||[]),...(o.zones||[]).map(z=>z.map),...(o.possibleLocations||[]).map(z=>z.map)])].map(m=>maps.get(m)||m)})
   for(const field of ['zones','possibleLocations'] as const)for(const zone of o[field]||[]){
    ids.add(zone.map)
    const keys=new Set((t.neededKeys||[]).filter(k=>k.map===zone.map).flatMap(k=>k.keys))
    for(const k of (o.requiredKeys||[]).flat())keys.add(k)
    for(const pos of ("positions" in zone?zone.positions:[zone.position])){
     if(!pos||![pos.x,pos.y,pos.z].every(Number.isFinite))throw Error('Invalid coordinate '+o.id)
     ;(byMap[zone.map]??=[]).push({...pos,name:t.name,task:t.id,objective:o.id,keys:[...keys].map(item),candidate:field==='possibleLocations'})
    }
   }
  }
  const failsOn=(t.failConditions??[]).filter(c=>c.type==='taskStatus').map(taskReference)
  const {availableDelaySecondsMin,availableDelaySecondsMax,gameMode,requiredPrestige}=t
  tasks.push({id:t.id,traderId:t.trader,mapId:t.map,gameMode,requiredPrestige,
   availableDelaySecondsMin,availableDelaySecondsMax,
   kappaRequired:t.kappaRequired||undefined,lightkeeperRequired:t.lightkeeperRequired||undefined,
   neededKeys:t.neededKeys?.length?t.neededKeys:undefined,
   traderRequirements:t.traderRequirements?.length?t.traderRequirements:undefined,
   otherRequirements:t.otherRequirements?.length?t.otherRequirements:undefined,
   failConditions:t.failConditions?.length?t.failConditions:undefined,
   startRewards:outcome(t.startRewards),finishRewards:outcome(t.finishRewards),failureOutcome:outcome(t.failureOutcome),
   failsOn,...(t.restartable?{restartable:true}:{}),
   ...(t.failConditions?.some(c=>c.type!=='taskStatus')?{hasOtherFail:true}:{}),factionName:t.factionName,name:t.name,trader:traders[t.trader.slice(0,8)]||t.trader,level:t.minPlayerLevel,
   gates:(t.traderRequirements||[]).map(r=>({trader:traders[r.trader.slice(0,8)]||r.trader,type:r.requirementType,op:r.compareMethod,value:r.value})),ll:Math.max(0,...(t.traderRequirements||[]).filter(r=>r.requirementType==='level').map(r=>r.value)),xp:t.experience,
   keys:(t.neededKeys||[]).map(k=>({map:maps.get(k.map)||k.map,items:k.keys.flat().map(item)})),parents:t.taskRequirements.map(({task,...rule})=>({id:task,...rule})),goals,maps:[...ids].map(i=>maps.get(i)).filter(k=>k!==undefined),wikiLink:t.wikiLink})
 }
 applyIndoorLinks(tasks)
 compileTransits(tasks,worlds)
 return {tasks,byMap}
}
export function raster(cost:Uint8Array){
 const runs=[]
 for(let i=0,j=0;i<cost.length;i=j){
  for(j=i+1;j<cost.length&&cost[j]===cost[i];j++);
  runs.push((j-i)*16+cost[i])
 }
 return runs
}
// Survey caches can predate the player-facing names. Normalize before model()
// derives task locations from extent labels in either build path.
function surveyNames(data:World){
 if(data.key!=='customs')return
 const names=places.maps.customs.by_id
 for(const [tower,text,zh] of [['fort','Fortress',names[3].zh],['power','Power',names[7].zh],['frame','Construction',names[11].zh]]){
  for(const label of data.labels??[])if(label.text===text)label.zh=zh
  for(const f of data.features)if(f.tower===tower&&f.kind==='extent'&&f.group.startsWith('Buildings/'))f.group='Buildings/'+zh
 }
}
function updateNavigation(key:string,cfg:NavConfig,data:World){
 if(data.author!=='Northline'||key!=='customs')return
 const bid=data.features.find(f=>f.tower==='dorm3'&&f.kind==='floor')!.bid
 cfg.portals=[[bid,179,192,180,189],[bid,174,142,174,146]]
 cfg.landings=[]
 cfg.stairs=[]
 if(cfg.bridge)cfg.bridge={...cfg.bridge,feature:data.features.findIndex(f=>f.group==='Surface/bridge')}
}
export function compile(key:string,input:Input,world:Region,cat:Catalog,points:Anchor[],overrides:Override={}){
 const {features,viewbox,meta}=input
 for(const f of features)if(!f.level&&f.kind==='building'&&!f.group.startsWith('Buildings/'))f.group='Buildings/'+f.group
 const bounds=meta.svgBounds||meta.bounds,heights=[]
 for(const layer of meta.layers||[])for(const ext of layer.extents||[]){
  const floor=['Underground','Garage','Technical','Tunnels','Bunkers'].includes(layer.name)?-1:layer.name==='Second Level'?2:parseInt(layer.name)
  if(floor)for(const [a,b,name] of ext.bounds??((key.startsWith('ground-zero')||['factory','night-factory','the-lab','shoreline'].includes(key))?[[bounds[0],bounds[1],layer.name] as [Vec,Vec,string]]:[]))heights.push({floor,lo:ext.height[0],hi:ext.height[1],a,b,name})
 }
 const data={raster:meta.raster,labels:meta.labels||[],key,id:world.id,features,viewbox,bounds,heights,rotation:meta.coordinateRotation,author:meta.author}
 surveyNames(data)
 const geo=model(data)
 const frame=box(bounds).map((n,i)=>i<2?Math.floor(n)-4:Math.ceil(n)+4)
 const cfg:NavConfig={frame,scale:(frame[2]-frame[0])*(frame[3]-frame[1])>850000?.5:1,generic:true,links:[],fords:[],stairs:[],landings:[],portals:[],...overrides}
 updateNavigation(key,cfg,data)
 const graph=network(data,geo,cfg)
 cfg.raster=raster(graph.outside.cost)
 const locks=(world.locks||[]).filter(l=>l.key&&l.position).map(l=>({...l.position,keyId:l.key,key:cat.itemNames[l.key]||'锁房'}))
 const marks=markers({locks,points},geo).map(p=>({...p,uid:[p.task,p.x,p.y,p.z].join('/')}))
 const spawn=world.spawns[overrides.spawn??-1]||world.spawns.find(s=>(s.sides.includes('pmc')||s.sides.includes('all'))&&s.categories.includes('player'))
 if(!spawn)throw Error('No spawn')
 const exits=compileExits(key,world.extracts,cat.itemNames)
 const ground=key.startsWith('ground-zero')
 const [xmin,zmin,xmax,zmax]=box(bounds)
 const pois:POI[]=[
 ...locks.map(p=>({...p,type:'lock' as const,name:p.key,floor:geo.elevation(p)})),
 ...exits.filter(p=>!ground||p.x>=xmin&&p.x<=xmax&&p.z>=zmin&&p.z<=zmax).map(p=>({...p,floor:ground&&p.exits.some(e=>e.name==='Nakatani_stairs_free_exit')?-1:geo.elevation(p)})),
 // The named stair exit is the only explicit stair landmark in this source.
 // Do not invent an upward edge or a landing in the navigation mesh.
 ...ground?world.extracts.filter(e=>e.name==='Nakatani_stairs_free_exit').map(e=>({
  type:'stairs' as const,x:e.position.x,z:e.position.z,floor:-1,name:'中谷地下楼梯撤离口'
 })):[],
 ...features.filter(f=>!f.navOnly&&(f.kind==='stairs'||(['customs','shoreline','interchange','ground-zero','ground-zero-21','streets-of-tarkov'].includes(key)&&f.kind==='shaft'))).map(f=>({x:f.rings[0][0][0],z:f.rings[0][0][1],type:'stairs' as const,name:'楼梯',floor:f.level}))]
 const geo3=geometry(features)
 const mesh=Buffer.concat(['position','tint','info'].map(k=>Buffer.from(geo3.getAttribute(k).array.buffer)))
 geo3.dispose()
 return {mesh,bundle:{data:{...data,terrain:geo3.userData.terrain},cfg,marks,pois,btr:compileBtr(data,world.btrStops,meta.btrWet),spawn:{...spawn.position,floor:key==='the-lab'||key.endsWith('factory')?geo.elevation(spawn.position):1,yaw:Math.PI}},
  entry:{key,name:titles[key]||key,scene:world.scenePath.split('/').at(-1)!.toLowerCase(),features:features.length,stairs:graph.stairLinks.length,points:marks.length,nodes:graph.total,vertexCount:mesh.length/32}}
}
export function inheritGroundFactions(records:ExitRecord[],base:ExitRecord[]){
 return records.map(e=>{
  if(e.faction)return e
  const p=e.position
  const matches=base.filter(r=>r.name===e.name&&r.faction&&Math.hypot(r.position.x-p.x,r.position.y-p.y,r.position.z-p.z)<.01)
  return matches.length===1?{...e,faction:matches[0].faction}:e
 })
}
import {sitesOf,distance,localLevel} from '../ui/sections.ts'
import {seasonalPoints} from '../ui/seasonal.ts'
function indoor(key:string){
 const src=read<Input & {sections:NonNullable<World['sections']>;triggers:{kind:string;name:string;ordinal:number;center_xyz:Vec;enabled:boolean;trigger:boolean;scope?:string}[]}>('.local/'+key+'.geo.json')
 const {features,sections,triggers}=src
 const data:World={key,author:'Northline',features,sections,labels:src.meta.labels,bounds:src.meta.bounds,heights:[]}
 const g=geometry(features)
 data.terrain=g.userData.terrain
 const mesh=Buffer.concat(['position','tint','info'].map(k=>Buffer.from(g.getAttribute(k).array.buffer)))
 g.dispose()
 const [x,z,u,v]=box(data.bounds)
 const cfg:NavConfig={frame:[Math.floor(x),Math.floor(z),Math.ceil(u),Math.ceil(v)],scale:1,generic:true,links:[],fords:[],portals:[],stairs:[],landings:[]}
 const sites=sitesOf(data)
 // Independent vertical stacks share ordinals. Score physical XYZ before assigning a local floor.
 function locate(p:Position){
  const hit=sites.flatMap(b=>b.levels.map(level=>{
   const l=localLevel(level,p)
   return {bid:b.id,floor:l.ordinal,label:l.label,score:distance(b,p)+Math.max(0,l.floor_y-p.y,p.y-l.ceiling_y)+.01*Math.abs(p.y-l.floor_y)}
  })).sort((a,b)=>a.score-b.score)[0]
  return {...p,bid:hit.bid,floor:hit.floor}
 }
 const exits=eol.extracts.map(e=>{
  const t=triggers.find(t=>t.kind==='exit'&&t.enabled&&t.trigger&&t.scope!=='non_trigger'&&
   Math.hypot(t.center_xyz[0]-e.position.x,t.center_xyz[1]-e.position.y,t.center_xyz[2]-e.position.z)<.25)
  const position=t?{...locate(e.position),x:t.center_xyz[0],y:t.center_xyz[1],z:t.center_xyz[2],floor:t.ordinal}:locate(e.position)
  const label=exitName(key,e.name)??e.label
  return {...position,type:'extract',name:label,exits:[{...e,label,position,coop:false}]}
 })
 const pois=[...exits,...eol.locks.map(l=>({...l,...locate(l.position),type:'lock'}))]
 const marks=eol.links.map(({zone,task,name,objective})=>{
  const p=locate(zone.position)
  const place=sites.find(b=>b.id===p.bid)?.levels.find(l=>l.ordinal===p.floor)?.label??key
  return {...p,floor_label:place,zoneId:zone.id,outline:zone.outline,bottom:zone.bottom,top:zone.top,task,name,objective,objectives:[objective],place,
   uid:[task,p.x,p.y,p.z].join('/'),keys:[],nearby:[],candidate:false}
 })
 const tasks=read<Task[]>('maps/tasks.json')
 applyIndoorLinks(tasks)
 if(marks.some(m=>!tasks.some(t=>t.id===m.task&&t.goals.some(g=>g.id===m.objective))))throw Error('Missing indoor objective')
 const lootCounts=Object.fromEntries(['safe','jacket','computer','weapon','medical','tools','cache','drawer','bags','other','loose'].map(k=>[k,0]))
 const seasonal=seasonalPoints(read('overrides/end-of-the-line.docs.json'),sitesOf(data))
 lootCounts.loose=seasonal.length
 const packet={data,cfg,pois,marks,spawns:eol.spawns,raidDuration:eol.raidDuration,triggers,seasonal,lootCounts,spawn:{x:(x+u)/2,z:(z+v)/2,y:5.32,floor:1,yaw:Math.PI}}
 const manifest=read<{maps:MapEntry[]}>('maps/manifest.json')
 const entry={key,name:'终点站',scene:'end_of_line_preset.bundle',features:features.length,stairs:features.filter(f=>f.kind==='incline').length,points:marks.length,nodes:0,vertexCount:mesh.length/32}
 manifest.maps=manifest.maps.filter(m=>m.key!==key).concat(entry)
 save('maps/'+key+'.bin',mesh)
 save('maps/tasks.json',tasks)
 save('maps/'+key+'.json',packet)
 save('maps/'+key+'.loot.json',{key,points:seasonal,counts:lootCounts})
 save('maps/manifest.json',manifest)
 console.log(entry)
}
function packOnly(name='reserve'){
 if(!['end-of-the-line','reserve','customs','woods','shoreline','interchange','ground-zero','lighthouse','streets-of-tarkov'].includes(name))throw Error('Unknown standalone map')
 const job=spawnSync(process.env.PYTHON||'python',['-B','scripts/standalone.py',name,'--stage-relief'],{stdio:'inherit',windowsHide:true})
 if(job.error||job.status)throw job.error||Error('Standalone adapter failed')
 if(name==='end-of-the-line')return indoor(name)
 const input=read<Input>(`.local/${name}.geo.json`)
 const relief=readFileSync('.local/'+name+'.relief.bin')
 const manifest=read<{maps:MapEntry[]}>('maps/manifest.json')
 const output=new Map<string,Buffer>()
 for(const key of name==='ground-zero'?[name,'ground-zero-21']:[name]){
 const packet=read<{data:World;cfg:NavConfig;marks:Goal[]}>(`maps/${key}.json`)
 const data=packet.data
 Object.assign(data,{features:input.features,viewbox:input.viewbox,author:input.meta.author,
  bounds:input.meta.bounds,rotation:input.meta.coordinateRotation,labels:input.meta.labels})
 surveyNames(data)
 if(['shoreline','customs','woods','lighthouse','streets-of-tarkov'].includes(name))data.heights=[]
 const refresh=name==='woods'||name==='customs'||name==='reserve'||name==='interchange'||name==='shoreline'||name==='lighthouse'||name==='streets-of-tarkov'
 const geo=model({...data,relief:Uint8Array.from(gunzipSync(relief)).buffer})
 if(refresh){
   const updated=packet as typeof packet & {pois:(POI & {y?:number;floor?:number})[]}
   updated.pois=updated.pois.filter(p=>p.type!=='stairs')
   for(const p of updated.pois)if(p.y!=null)p.floor=geo.elevation({x:p.x,y:p.y,z:p.z})
   for(const f of data.features)if(f.stairId&&f.parts?.length){
    const [x,z]=f.rings[0][0]
    updated.pois.push({x,z,type:'stairs',name:'楼梯',floor:f.level})
   }
 }
 if(['woods','lighthouse','streets-of-tarkov'].includes(name)){
   const w=packet as typeof packet & {btr:NonNullable<ReturnType<typeof compileBtr>>}
   w.btr=compileBtr(data,w.btr.stops.filter(s=>s.source).map(s=>({x:s.x,y:s.y!,z:s.z,name:s.source!})),input.meta.btrWet)!
 }
 const [x,z,u,v]=box(data.bounds)
 packet.cfg.frame=[Math.floor(x)-4,Math.floor(z)-4,Math.ceil(u)+4,Math.ceil(v)+4]
 updateNavigation(key,packet.cfg,data)
 delete packet.cfg.raster
 const graph=network(data,geo,packet.cfg)
 packet.cfg.raster=raster(graph.outside.cost)
 for(const mark of packet.marks){
  const owner=geo.sectionAt(mark.x,mark.z,undefined,mark.y)
  const b=owner?geo.buildings[owner.id-1]:geo.byPoint([mark.x,mark.z])
  if(refresh||name==='customs'||name==='woods')mark.floor=geo.elevation(mark)
  if(owner&&Math.abs(owner.y-mark.y)<3.5)mark.floor=owner.floor
  mark.bid=b?.id??0
  mark.place=b?.name??'室外'
 }
 const loot=read<{points:(Position&{bid:number;floor:number})[]}>(`maps/${key}.loot.json`)
 for(const p of loot.points){
  const owner=geo.sectionAt(p.x,p.z,undefined,p.y)
  p.bid=owner?.id??geo.byPoint([p.x,p.z])?.id??0
  if(owner&&Math.abs(owner.y-p.y)<3.5)p.floor=owner.floor
  if(refresh)p.floor=geo.elevation(p)
 }
 const g=geometry(data.features)
 data.terrain=g.userData.terrain
 const mesh=Buffer.concat(['position','tint','info'].map(k=>Buffer.from(g.getAttribute(k).array.buffer)))
 g.dispose()
 const entry=manifest.maps.find(m=>m.key===key)!
 Object.assign(entry,{features:data.features.length,stairs:graph.stairLinks.length,nodes:graph.total,vertexCount:mesh.length/32})
 const path='maps/'+primaryMap(key)+'.bin'
 const payload=key==='reserve'?mesh:gzipSync(mesh,{level:9})
 if(key!==primaryMap(key)&&!output.get(path)?.equals(payload))throw Error('Variant geometry diverged: '+key)
 output.set(path,payload)
 output.set(`maps/${key}.json`,Buffer.from(JSON.stringify(packet)))
 output.set(`maps/${key}.loot.json`,Buffer.from(JSON.stringify(loot)))
 console.log(entry)
 }
 // Finish all expensive work (including the 21+ variant) before publishing.
 save('maps/'+name+'.relief.bin',relief)
 for(const [path,bytes] of output)save(path,bytes)
 save('maps/manifest.json',manifest)
}
export function main(args:string[]){
 if(args[0]==='--pack-only')return packOnly(args[1])
 for(const p of ['.local','maps','sources','overrides'])mkdirSync(p,{recursive:true})
 const p=spawnSync(process.env.PYTHON||'python',['-B','-X','utf8','scripts/download.py',...args.map(k=>k==='ground-zero-21'?'ground-zero':k==='night-factory'?'factory':k)],{windowsHide:true,stdio:'inherit'})
 if(p.error||p.status)throw p.error||Error('Map source failed')
 const job=read<{pve:string;keys:string[]}>('.local/downloads.json'),pve=read<{data:{maps:Record<string,Region>;lootContainers:ContainerNames}}>(job.pve).data,worlds=Object.values(pve.maps)
 const cat=read<Catalog>('sources/static-pve-catalog.json'),{tasks,byMap}=tasksFrom(cat,Object.values(read<{data:{maps:Record<string,Region>}}>('sources/static-pve-maps.json').data.maps))
 const manifest:{maps:MapEntry[]}=existsSync('maps/manifest.json')?read<{maps:MapEntry[]}>('maps/manifest.json'):{maps:[]}
 const log=progress()
 const standard=worlds.find(w=>w.normalizedName==='ground-zero')
 const keys=job.keys.flatMap(k=>k==='ground-zero'?['ground-zero','ground-zero-21']:k==='factory'?['factory','night-factory']:[k])
 for(const key of keys){
  const raw=worlds.find(w=>w.normalizedName===key)!
  const high=key==='ground-zero-21'
  const base=high?standard:key==='night-factory'?worlds.find(m=>m.normalizedName==='factory'):undefined
  const w=base?{...raw,extracts:inheritGroundFactions(raw.extracts,base.extracts)}:raw
  const override='overrides/'+key+'.shortcuts.json'
  const {mesh,bundle,entry}=compile(key,read('.local/'+(high?'ground-zero':key==='night-factory'?'factory':key)+'.geo.json'),w,cat,byMap[w.id]||[],existsSync(override)?read<Override>(override):{})
  // Some PvE packets include detached loot clusters far beyond the surveyed footprint.
  // Keep edge markers (including exits) at their actual coordinates, never snap to an edge.
  const [x0,z0,x1,z1]=box(bundle.data.bounds)
  const within=({position:{x,z}}:{position:Position})=>Math.hypot(Math.max(0,x0-x,x-x1),Math.max(0,z0-z,z-z1))<=25
  const lootSource=['factory','night-factory','reserve'].includes(key)?
    {...w,lootContainers:w.lootContainers.filter(within),lootLoose:w.lootLoose.filter(within)}:w
  const loot=compileLoot(bundle.data,lootSource,pve.lootContainers,cat.itemNames)
  save('maps/'+key+'.loot.json',loot)
  const path='maps/'+primaryMap(key)+'.bin'
  const payload=['lighthouse','customs','woods','shoreline','interchange','ground-zero','ground-zero-21','streets-of-tarkov'].includes(key)?gzipSync(mesh,{level:9}):mesh
  if(base&&!readFileSync(path).equals(payload))throw Error('Variant geometry diverged: '+key)
  if(!base)save(path,payload)
  const prior=existsSync('maps/'+key+'.json')?read<{marksByMode?:unknown;extractFees?:unknown;exitsByMode?:unknown;pois?:POI[]}>('maps/'+key+'.json'):{}
  // Geometry builds use the legacy atlas. Keep the static sync's base exits and
  // mode patches together, including maps whose three exit lists are identical.
  const pois=prior.pois&&!prior.extractFees
   ?[...bundle.pois.filter(p=>p.type==='lock'),...prior.pois.filter(p=>p.type==='extract'),...bundle.pois.filter(p=>p.type==='stairs')]
   :bundle.pois
  save('maps/'+key+'.json',{...bundle,pois,marksByMode:prior.marksByMode,exitsByMode:prior.exitsByMode,extractFees:prior.extractFees,lootCounts:loot.counts})
  console.log(key,'loot',loot.points.length,loot.counts)
  manifest.maps=manifest.maps.filter(m=>m.key!==key).concat(entry)
  console.log(entry, 'selected',bundle.marks.filter(m=>log.active.includes(m.task)).length)
 }
 manifest.maps.sort((a,b)=>a.key.localeCompare(b.key))
 save('maps/tasks.json',tasks);save('maps/progress.json',log);save('maps/manifest.json',manifest)
 console.log(tasks.length,'tasks',log.active.length,'active',log.done.length,'confirmed')
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main(process.argv.slice(2))
