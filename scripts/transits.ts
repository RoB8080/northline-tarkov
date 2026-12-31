import atlas from '../maps/transit.json' with {type:'json'}
import phrases from '../ui/objective-text.json' with {type:'json'}
import type {Task,TransitEdge} from '../ui/types.ts'

type World={id:string;normalizedName:string;transits?:{id:string;map:string}[]}
type Objective=Task['goals'][number]
const labels=new Map<string,string>()
const norm=(s:string)=>s.toLowerCase().trim().replace(/^the /,'')
for(const [id,m] of Object.entries(atlas.maps)){
 for(const n of [m.name_en,m.name_zh,m.name_zh.replace(/^塔科夫/,'')])labels.set(norm(n),id)
}
const points=[...atlas.points,...atlas.variant_points]
const text=phrases as Record<string,string[]>

// Disconnected, cyclic or branching evidence is never linearized by source order.
export function uniqueChain(edges:TransitEdge[]){
 const next=new Map<string,string>(),dest=new Set<string>()
 for(const {from,to} of edges){
  if(next.get(from)===to)continue
  if(next.has(from)||dest.has(to))return
  next.set(from,to);dest.add(to)
 }
 const roots=[...next.keys()].filter(k=>!dest.has(k))
 if(roots.length!==1)return
 const chain=[roots[0]]
 while(next.has(chain.at(-1)!))chain.push(next.get(chain.at(-1)!)!)
 if(chain.length===next.size+1)return chain
}

export function transitEdge(g:Objective,words:string[],worlds:World[],failed=false):TransitEdge|undefined{
 if(g.type!=='extract')return
 const status=g.exitStatus??[]
 const exclusive=status.length===1&&status[0]==='marathon Name'
 if(status.length&&!exclusive)return
 const zh=words[0]??'',en=words[1]??''
 const a=/从(.+?)转移到([^（(，。]+)/.exec(zh)
 const b=/use the transit from (.+?) to ([^(.]+)/i.exec(en)
 const route=(m:RegExpExecArray|null)=>m&&[labels.get(norm(m[1])),labels.get(norm(m[2]))]
 const cn=route(a),eng=route(b)
 if(cn&&eng&&cn.some((s,i)=>s&&eng[i]&&s!==eng[i]))return
 const from=eng?.[0]??cn?.[0]??(g.maps.length===1?g.maps[0]:undefined)
 if(!from||g.maps.length&&!g.maps.includes(from))return
 const byMap=atlas.by_map as Record<string,string[]>
 const world=worlds.find(w=>w.normalizedName===from)
 const candidates=points.filter(p=>byMap[from]?.includes(p.id)&&p.target_map_id&&
  (!world?.transits||world.transits.some(t=>p.id.endsWith(':'+t.id)&&worlds.some(w=>w.id===t.map&&w.normalizedName===p.target_map_id))))
 const exit=g.exitName?.match(/_TRANSIT_(\d+)$/i)?.[1]
 const named=exit?candidates.find(p=>p.id.endsWith(':'+exit)):undefined
 const to=eng?.[1]??cn?.[1]??named?.target_map_id
 if(!to||from===to||(!exclusive&&!(cn?.[0]&&cn[1]&&eng?.[0]&&eng[1])))return
 // Keep an explicitly different destination (e.g. a dark instance) visible as a conflict.
 const exact=candidates.filter(p=>p.target_map_id===to)
 const variants=candidates.filter(p=>p.target_map_id?.startsWith(to+'-'))
 const matches=named?[named]:exact.length?exact:variants.length===1?variants:[]
 const target=matches[0]?.target_map_id
 return {from,to,source:exclusive?'marathon':'text',
  ...(matches.length?{pointIds:matches.map(p=>p.id)}:{}),
  ...(target&&target!==to?{pointTarget:target}:{}),
  ...(failed||/in (?:one|a single|the same) raid|(?:单次|同场|同一)战局/i.test(zh+' '+en)?{sameRaid:true}:{})}
}

export function compileTransits(tasks:Task[],worlds:World[]=[]){
 for(const t of tasks){
  delete t.transitChain
  const edges:TransitEdge[]=[]
  const failed=t.failConditions?.some(f=>f.type==='extract'&&!f.optional&&!f.exitName&&
   Array.isArray(f.maps)&&!f.maps.length&&['ExpBonusSurvived','ExpBonusRunner','ExpBonusKilled'].every(s=>f.exitStatus?.includes(s)))
  for(const g of t.goals){
   delete g.transit
   if(g.type!=='extract')continue
   const edge=transitEdge(g,text[g.id]??[],worlds,failed)
   if(edge){g.transit=edge;if(!g.optional)edges.push(edge)}
  }
  const chain=uniqueChain(edges)
  if(chain)t.transitChain=chain
 }
}
