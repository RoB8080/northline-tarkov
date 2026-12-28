// Rebuild metadata for native scenes without a legacy mesh. Reuse the
// verified scene floors and the offline atlas, never generate flat geometry.
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {unpack} from '../ui/v3/pack.mjs'
import {box} from '../ui/model.ts'
import {sitesOf,matchLevel,spawnLevel} from '../ui/sections.ts'
import {compileExits} from './extracts.ts'
import {compileLoot} from './loot.ts'
import {titles,save} from './sync.ts'

const read=f=>JSON.parse(readFileSync(f))
const atlas=read('sources/atlas-pve.json').data
const catalog=JSON.parse(gunzipSync(readFileSync('public/catalog/shared.pack')))
const names=Object.fromEntries(catalog.items.map(i=>[i.id,i.name[0]]))
const manifest=read('maps/manifest.json')
for(const key of ['icebreaker','terminal']){
 const name=titles[key],world=Object.values(atlas.maps).find(w=>w.normalizedName===key)
 const files=await unpack(Uint8Array.from(readFileSync('maps/'+key+'-v3.bin')).buffer,key)
 const json=file=>JSON.parse(new TextDecoder().decode(files.get(file)))
 const meta=json('v3_meta.json'),play=json('v3_play.json')
 if(meta.map!==key||play.map!==key||!meta.buildings.length)throw Error('Missing native areas: '+key)
 const buildings=meta.buildings.map(b=>{
  const levels=b.floor_y.map((floor_y,i)=>({ordinal:b.ordinals[i],floor_y,ceiling_y:b.ceiling_y[i],
   label:b.labels[i],footprint:b.level_footprints?.[i]?.length?b.level_footprints[i]:b.footprint}))
  const suffix=meta.buildings.length>1?' '+b.building_id:''
  return {building_id:b.key,footprint:b.footprint,name:name+suffix,name_en:key[0].toUpperCase()+key.slice(1)+suffix,levels}
 })
 const [x,z,u,v]=box(play.extent.clip.flat(2))
 const data={key,author:'Northline',features:[],labels:[],heights:[],bounds:[[u,z],[x,v]],sections:{schema_version:2,buildings}}
 const cfg={frame:[Math.floor(x),Math.floor(z),Math.ceil(u),Math.ceil(v)],scale:1,generic:true,links:[],fords:[],portals:[],stairs:[],landings:[]}
 const sites=sitesOf(data)
 const locate=p=>{
  if(sites.length===1)return {...p,bid:sites[0].id,floor:matchLevel(sites[0],p.y,undefined,p)}
  const {bid,floor}=spawnLevel(sites,p)
  return {...p,bid:bid??0,floor}
 }
 const pois=[...world.locks.map(l=>({...locate(l.position),type:'lock',keyId:l.key,name:names[l.key]||'锁房'})),
  ...compileExits(key,world.extracts,names).map(locate)]
 const loot=compileLoot(data,world,atlas.lootContainers,names)
 loot.points=loot.points.map(locate)
 const {pos,yaw}=play.spawns.find(s=>s.role==='pmc')
 const spawn=locate({x:pos[0],y:pos[1],z:pos[2],yaw:yaw*Math.PI/180})
 const packet={data,cfg,pois,marks:[],raidDuration:world.raidDuration,lootCounts:loot.counts,spawn}
 const entry={key,name,scene:world.scenePath.split('/').at(-1),nativeOnly:true,features:0,stairs:0,points:0,nodes:0}
 manifest.maps=manifest.maps.filter(m=>m.key!==key).concat(entry)
 save('maps/'+key+'.json',packet)
 save('maps/'+key+'.loot.json',loot)
 console.log(key,buildings.length,'areas',pois.length,'POIs',loot.points.length,'loot')
}
save('maps/manifest.json',manifest)
