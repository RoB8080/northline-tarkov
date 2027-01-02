// Run separately with node --use-env-proxy scripts/loot-wiki.mjs [--offline].
// Only IDs and revision metadata are shipped. Raw API responses stay in the local cache.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
const cache='.local/loot-wiki/'
const api='https://escapefromtarkov.fandom.com/api.php'
async function query(params){
 const url=api+'?'+new URLSearchParams({action:'query',format:'json',formatversion:'2',...params})
 const path=cache+encodeURIComponent(params.pageids||params.cmcontinue||'category')+'.json'
 if(process.argv.includes('--offline'))return JSON.parse(readFileSync(path))
 const res=await fetch(url,{signal:AbortSignal.timeout(30000)})
 if(!res.ok)throw Error('Wiki HTTP '+res.status)
 const data=await res.json()
 if(!data.query)throw Error('Invalid response')
 writeFileSync(path,JSON.stringify(data))
 return data
}
export function parsePage(page){
 const {pageid,title}=page,{revid,timestamp,slots}=page.revisions[0]
 const text=slots.main.content.replace(/<!--[\s\S]*?-->/g,'')
 const box=text.match(/\{\{Infobox[^\n]*\n([\s\S]*?)^\s*\}\}/im)?.[1]
 const id=box?.match(/^\s*\|\s*node\s*=\s*([0-9a-f]{24})\s*$/im)?.[1]?.toLowerCase()
 const section=text.split(/^==\s*Loot Table\s*==\s*$/im)[1]?.split(/^==[^=]/m)[0]??''
 const items=[...new Set(Array.from(section.matchAll(/\{\{\s*([\da-f]{24})\s*\}\}/gi),m=>m[1].toLowerCase()))].sort()
 return {id,pageid,title,revid,timestamp,items,weight:null}
}
async function sync(){
 mkdirSync(cache,{recursive:true})
 const templates=JSON.parse(readFileSync(process.argv.find(s=>s.startsWith('--source='))?.slice(9)??'sources/atlas-pve.json')).data.lootContainers
 const idsInUse=new Set(Object.keys(templates))
 for(const {key} of JSON.parse(readFileSync('maps/manifest.json')).maps){
  const loot=JSON.parse(readFileSync('maps/'+key+'.loot.json'))
  for(const p of [...loot.points,...Object.values(loot.containersByMode??{}).flatMap(d=>d.add)])if(p.templateId)idsInUse.add(p.templateId)
 }
 const tables=Object.fromEntries([...idsInUse].sort().map(id=>[id,null]))
 const ids=[]
 let next={}
 do{
  const data=await query({list:'categorymembers',cmtitle:'Category:Loot Containers',cmnamespace:0,cmlimit:500,...next})
  ids.push(...data.query.categorymembers.map(p=>p.pageid))
  next=data.continue
 }while(next)
 for(let i=0;i<ids.length;i+=10){
  const {query:{pages}}=await query({prop:'revisions',pageids:ids.slice(i,i+10).join('|'),rvprop:'ids|timestamp|content',rvslots:'main'})
  for(const page of pages){
   const {id,...row}=parsePage(page)
   if(id&&Object.hasOwn(tables,id)&&row.items.length){
    assert(!tables[id],'Duplicate template '+id)
    tables[id]=row
   }
  }
 }
 const rows=Object.values(tables).filter(Boolean)
 console.log(ids.length,rows.length,Object.keys(tables).length,new Set(rows.flatMap(r=>r.items)).size)
 assert(rows.length>=30,'Incomplete Wiki snapshot')
 const counts={}
 for(const {key} of JSON.parse(readFileSync('maps/manifest.json')).maps){
  const row=counts[key]={}
  for(const p of JSON.parse(readFileSync('maps/'+key+'.loot.json')).points){
   if(p.group==='loose')continue
   assert(Object.hasOwn(tables,p.templateId),'Missing template ID')
   row[p.templateId]=(row[p.templateId]??0)+1
  }
 }
 writeFileSync('ui/loot-tables.json',JSON.stringify({tables,counts})+'\n')
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await sync()
