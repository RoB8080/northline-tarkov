import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
const root=process.argv[2]
if(!root)throw Error('Expected a local tarkov.dev snapshot directory')
const index={}
for(const mode of ['pve','regular','pvp-season']){
 const read=name=>JSON.parse(readFileSync(join(root,mode,name+'.json'),'utf8')).data
 const locales=[read('tasks_zh'),read('tasks_en')]
 for(const key of Object.keys(locales[0])){
  if(!/^[a-f0-9]{24} Name$/.test(key))continue
  const pair=locales.map(table=>table[key]?.trim().replaceAll('\u00b7',' '))
  if(pair.every(Boolean))index[key]??=pair
 }
 for(const task of Object.values(read('tasks').tasks)){
  for(const {id} of task.objectives){
   const pair=locales.map(table=>table[id]?.trim().replaceAll('\u00b7',' '))
   if(pair[0]===pair[1]&&index[id])pair[0]=index[id][0]
   if(!/^[a-f0-9]{24}$/.test(id)||pair.some(v=>!v)||index[id]?.some((v,i)=>v!==pair[i]))throw Error('Missing or conflicting objective '+id)
   index[id]=pair
  }
 }
}
// Some entries in the Chinese table fall back to English.
const translations={
 '6a763e19bd8de85aeadb9ae9':'穿着 Kirasa-N 或 NFM THOR CRV 防弹衣，搭乘装甲列车从灯塔撤离',
 '6a763f75f576e81b8e6b8f67':'在灯塔走私者火车站台安放第一台无线摄像机',
 '6a763f7f1ededcaf200ca692':'在灯塔走私者火车站台安放第二台无线摄像机',
 '6a763f8ad239ab959b01b406':'在灯塔通往森林的转移点安放第三台无线摄像机',
 '6a7644d7cd5859d2bae67b94':'在灯塔废弃岛村找到第一处游荡者藏匿点并用 MS2000 标记',
 '6a7644e7e4bd2d87892d3cfb':'在灯塔废弃岛村找到第二处游荡者藏匿点并用 MS2000 标记',
 '6a7644f49281c8eb4d773659':'在灯塔岩洞找到游荡者藏匿点并用 MS2000 标记',
 '6ab4f1aeeb4a3127eba52703':'消灭 PMC 干员',
 '683db86c1090d855fb0f2c23':'找到 6-STEN-140-M 军用电池'
}
for(const [id,pair] of Object.entries(index))if(pair[0]===pair[1]&&translations[id])pair[0]=translations[id]
writeFileSync('ui/objective-text.json',JSON.stringify(index,null,1)+'\n')
