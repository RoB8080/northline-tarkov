import {forceOf} from '../ui/hostiles.ts'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const root=process.argv[2],manifest=readFileSync(join(root,'manifest.json'))
assert.equal(createHash('sha256').update(manifest).digest('hex'),'3ca2b6a45d46ab5846fb652cd9aced820ae657326e9d3402d9afd752291a351f')
const result={}
for(const mode of ['regular','pve','pvp-season']){
 const data=readFileSync(join(root,mode,'maps.json'))
 assert.ok(manifest.toString().includes(createHash('sha256').update(data).digest('hex')))
 result[mode]={}
 for(const {normalizedName,bosses} of Object.values(JSON.parse(data).data.maps)){
  const points=new Map()
  for(const b of bosses){
   if(!forceOf(b.mob,mode)||!(b.spawnChance>0))continue
   for(const loc of b.spawnLocations??[])for(const {x,y,z} of loc.positions??[]){
    if(![x,y,z].every(Number.isFinite))continue
    const key=[x,y,z].join('/')
    if(!points.has(key))points.set(key,{x,y,z,names:new Set()})
    points.get(key).names.add(b.mob)
   }
  }
  result[mode][normalizedName]=Array.from(points.values(),({x,y,z,names})=>[x,y,z,[...names].join(' / ')])
 }
}
writeFileSync('maps/boss-spawns.json',JSON.stringify(result))
