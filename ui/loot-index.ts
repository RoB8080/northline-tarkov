import snapshot from './loot-tables.json' with {type:'json'}
import type {Entry} from './item-index.ts'
import type {LootPoint,Listing} from './loot.ts'

type Table={title:string;items:string[];pageid:number;revid:number;timestamp:string;weight:null}
export const tables:Record<string,Table|null>=snapshot.tables
const byItem=new Map<string,string[]>()
for(const [template,t] of Object.entries(tables))for(const id of t?.items??[]){
 const refs=byItem.get(id)??[]
 refs.push(template)
 byItem.set(id,refs)
}
export const templatesFor=(id:string)=>byItem.get(id)??[]
export const contents=(template?:string)=>template?tables[template]?.items??[]:[]
export function locations(spots:Record<string,[string,number][]>){
 const result:Record<string,[string,number,number][] >={}
 for(const [id,list] of Object.entries(spots))result[id]=list.map(([key,n])=>[key,n,0])
 for(const [id,refs] of byItem){
  const rows=result[id]??=[]
  for(const [key,counts] of Object.entries(snapshot.counts)){
   const n=refs.reduce((v,r)=>v+((counts as Record<string,number>)[r]??0),0)
   if(!n)continue
   const row=rows.find(x=>x[0]===key)
   if(row)row[2]=n
   else rows.push([key,0,n])
  }
  rows.sort((a,b)=>b[1]+b[2]-a[1]-a[2])
 }
 return result
}
export function addContainers(catalog:Map<string,Listing>,points:LootPoint[],items:Map<string,Entry>,en:boolean){
 const counts=new Map<string,number>()
 for(const p of points)if(p.templateId)counts.set(p.templateId,(counts.get(p.templateId)??0)+1)
 for(const [key,n] of counts)for(const itemId of contents(key)){
  const entry=items.get(itemId)
  if(!entry)continue
  const row=catalog.get(itemId)??{itemId,name:entry.name[en?1:0],count:0}
  row.containers=(row.containers??0)+n
  catalog.set(itemId,row)
 }
 for(const [id,row] of catalog){
  const item=items.get(id)
  if(item){
   row.name=item.name[en?1:0]
   row.aliases=[...item.name,...item.short].join(' ')
  }
 }
 return catalog
}
