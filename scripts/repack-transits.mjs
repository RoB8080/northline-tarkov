// Offline incremental rebuild from the shipped mode objectives and transit atlas.
import {readFileSync} from 'node:fs'
import {gzipSync,gunzipSync} from 'node:zlib'
import {compileTransits} from './transits.ts'
import {save} from './sync.ts'
for(const mode of ['pve','regular','pvp-season']){
 const file='public/catalog/'+mode+'.pack'
 const pack=JSON.parse(gunzipSync(readFileSync(file)))
 compileTransits(pack.tasks)
 save(file,gzipSync(JSON.stringify(pack),{level:9}))
 if(mode==='pve')save('maps/tasks.json',pack.tasks)
 console.log(mode,pack.tasks.filter(t=>t.transitChain).length,'chains')
}
