// Index only direct neighbours. Never walk the graph from an already linked wing.
export function coCut(sites){
 for(const a of sites){
  const [x,z,X,Z]=a.bounds
  const neighbours=sites.filter(b=>{
   const [u,v,U,V]=b.bounds
   return a!==b&&Math.hypot(Math.max(0,x-U,u-X),Math.max(0,z-V,v-Z))<=6
  })
  for(const floor of a.levels){
   if(floor.openApron)continue
   const links=new Map([[a.id,floor.ordinal]])
   for(const b of neighbours){
    let best=Infinity
    for(const l of b.levels){
     if(l.openApron)continue
     const d=Math.abs(l.floor_y-floor.floor_y)
     if(d<=1.8&&d<best){
      links.set(b.id,l.ordinal)
      best=d
     }
    }
   }
   if(links.size>1)floor.links=links
  }
 }
 return sites
}

// A group shares one extra RGBA texel in the existing storey table. No new
// batches or vertex attributes. Resolve producer indices before deduplication.
export function indexDecks(meta,buildings){
 const owners=new Map(buildings.map(b=>[b.id,b]))
 const first=1+Math.max(0,...owners.keys())
 const rows=new Map(),groups=new Map()
 for(const entry of meta.cut_links_v1??[]){
  if(!Array.isArray(entry)||entry.length!==3||!entry.every(Number.isSafeInteger))throw Error('Invalid deck link')
  const [n,id,i]=entry,b=owners.get(id)
  if(!meta.instances[n]||!b?.levels[i]||!Number.isFinite(b.floor_cut_y[i]))throw Error('Invalid deck reference')
  if(!rows.has(n))rows.set(n,[])
  rows.get(n).push({id,i,cut:b.floor_cut_y[i]})
 }
 for(const [n,targets] of rows){
  const key=targets.map(t=>t.id+'/'+t.i).join(',')
  if(!groups.has(key))groups.set(key,{slot:first+groups.size,targets})
  meta.instances[n].deckSlot=groups.get(key).slot
 }
 if(first+groups.size>4096)throw Error('Storey table too large')
 return {size:first+groups.size,groups:[...groups.values()]}
}

// Called after clearing/rebuilding the table, only on a change of selection.
export function selectDecks(table,groups,focus){
 for(const {slot,targets} of groups){
  let match
  for(const t of targets){
   const offset=t.id*4
   if(table[offset+3]&&table[offset+1]===t.i&&(!match||focus===t.id))match=t
  }
  if(match){
   const offset=match.id*4
   table.set([match.cut,match.id,table[offset+2],table[offset+3]],slot*4)
  }
 }
}
