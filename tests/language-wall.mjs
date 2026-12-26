import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {geometry} from '../ui/geometry.ts'
import {readLocale,locale,uiText,setLocale,subscribe,taskName} from '../ui/i18n.ts'
import {readFileSync} from 'node:fs'
test('tier compilation, legacy aliases and one shared wall range',()=>{
 const source=`
from scripts.lab import wall_layer
from xml.etree.ElementTree import Element
import json
rows=[]
for layer in ('low_wall','half_wall','mid_wall','full_wall'):
 f={'baseY':0}
 wall_layer(Element('g',{'data-layer':layer}),f)
 rows.append(f)
print(json.dumps(rows))
`
 const job=spawnSync(process.env.PYTHON||'python',['-B','-c',source],{encoding:'utf8'})
 assert.equal(job.status,0,job.stderr)
 const features=JSON.parse(job.stdout)
 assert.equal(features[1].kind,'low_wall')
 features.push({kind:'half_wall',baseY:0},{kind:'full_wall',baseY:0,topY:4.1})
 const rows=[]
 const mesh=geometry(features.map(f=>({...f,level:1,group:'Survey/walls',rings:[[[0,0],[1,0],[1,1],[0,1],[0,0]]]})),r=>rows.push(r))
 const {position,tint}=mesh.attributes
 assert.deepEqual(mesh.userData.terrain.wallRanges,[[0,position.count]])
 for(const [i,h] of [.68,.68,1.4,2.8,.68,4.1].entries()){
  const {start,count}=rows[i]
  assert.ok(Math.abs(Math.max(...Array.from({length:count},(_,j)=>position.getY(start+j)))-h)<.001)
  assert.deepEqual(tint.array.slice(start*3,(start+count)*3),tint.array.slice(0,count*3))
 }
 mesh.dispose()
})
test('English switches back without changing saved tag values or quest IDs',()=>{
 const seen=[]
 const off=subscribe(()=>seen.push(locale()))
 setLocale('en')
 assert.equal(uiText('地图纠错'),'Map issue')
 assert.deepEqual(['展开 独立任务','武器与弹药','游戏截图','PMC 阵营','PMC 等级','Fence 声望'].map(uiText),
  ['Show standalone','Weapons','Screenshots','PMC faction','PMC level','Fence rep'])
 assert.equal(uiText('战术地图'),'Tactical Map')
 assert.equal(uiText('D2'),'D2')
 for(const t of JSON.parse(readFileSync('maps/tasks.json'))){
  const name=taskName(t.id,t.name)
  assert.ok(name&&!/[一-龥]/.test(name),name)
 }
 setLocale(readLocale(null));off()
 assert.equal(uiText('地图纠错'),'地图纠错')
 assert.deepEqual(seen,['en','zh-CN'])
})