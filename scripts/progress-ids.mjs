// npm catalog refreshes must never renumber IDs already used by NL: codes.
import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
const file='ui/progress-ids.json'
const prior=existsSync(file)?JSON.parse(readFileSync(file,'utf8')):[]
const ids=new Set(prior)
const catalog=name=>JSON.parse(gunzipSync(readFileSync('public/catalog/'+name+'.pack')))
const {stations,items}=catalog('shared')
const next=[...Object.keys(stations),...Object.keys(items)]
for(const mode of ['pve','regular','pvp-season']){
 for(const task of catalog(mode).tasks){
  next.push(task.id,task.trader)
  for(const goal of task.goals)if(goal.id)next.push(goal.id,task.id+':'+goal.id)
 }
}
for(const id of next.filter(Boolean).sort())ids.add(id)
writeFileSync(file,JSON.stringify([...ids],null,1)+'\n')
