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
 // Reserve one list per original wall before filtering vegetation. The
 // count and ids live after the owner and deck records in the same texture.
 let size=first+groups.size
 const shells=new Map()
 for(const entry of meta.shell_cuts_v1??[]){
  if(!Array.isArray(entry)||entry.length!==3||!entry.every(Number.isSafeInteger))throw Error('Invalid shell link')
  const [n,id,i]=entry,b=owners.get(id),wall=meta.instances[n]
  const owner=meta.buildings?.[wall?.building_id-1]?.canonical_id??wall?.building_id
  if(!owner||owner===id||wall.category!=='wall'||wall.cut_role!=='structure'||
     !b?.levels[i]||!Number.isFinite(b.floor_y[i]))throw Error('Invalid shell reference')
  if(!shells.has(n))shells.set(n,{owner,targets:[]})
  shells.get(n).targets.push({id,i})
 }
 for(const [n,shell] of shells){
  meta.instances[n].shellSlot=shell.slot=size
  size+=2+shell.targets.length // count, optional original owner, linked walls
 }
 if(size>4096)throw Error('Storey table too large')
 return {size,groups:[...groups.values()],shells:[...shells.values()]}
}

// A linked instance draws once. Only the primary wall has a curved profile,
// the other selected walls use their ordinary flat rims.
export function selectShells(shells,levels,active){
 const gates=new Map()
 if(!shells.length)return gates
 const selected=new Map(levels.map(a=>[a.b.id,a]))
 for(const {slot,owner,targets} of shells){
  const ids=new Set()
  for(const {id,i} of targets)if(selected.get(id)?.i===i)ids.add(id)
  if(!ids.size)continue
  if(selected.has(owner))ids.add(owner)
  const rows=[...ids].map(id=>selected.get(id))
  const top=Math.min(...rows.map(a=>a.rim))
  const low=Math.min(...rows.map(a=>a===active?a.l.low:a.rim))
  gates.set(slot,{top,low,ids})
 }
 return gates
}

export function writeShells(table,gates){
 for(const [slot,{ids}] of gates){
  let offset=slot*4
  table[offset]=ids.size
  for(const id of ids)table[offset+=4]=id
 }
}

// Row 0 drives clipping and picking. Row 1 permits indoor paint only for
// the actual storey owner. Channels follow roadSurface: solid, road,
// water, outdoor skin. Walkable roofs and raised floors use solid.
export function writeStoreys(table,levels,offsets){
 table.fill(0)
 const paint=table.length/2
 for(const {b,l,i,rim,ord} of levels){
  if(!(b.id>0))continue
  const slot=4*b.id
  table.set([rim,i,l.y,offsets.get(l)??1],slot)
  if(l.openApron)continue
  table[paint+slot]=1
  // Underground ramps use road geometry. Surface roads never inherit
  // indoor paint just because the owning building has been cut.
  if(ord<0)table[paint+slot+1]=1
 }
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

// Keep the chosen ordinal for navigation and the aperture. The outer
// section is an existing storey, never a second selection or inferred level.
export function outerSection(row){
 if(row.ord>=0||row.b.below)return row
 const i=row.b.levels.findIndex(l=>l.ord===1)
 if(i<0)return row
 const l=row.b.levels[i]
 return {b:row.b,l,i,ord:1,rim:l.cut}
}

// Dense row 5 is indexed by aperture, independent of owner table order.
// y marks a local opening within an otherwise above-ground building.
export function writeWindows(records,width,holes,offsets){
 for(const [j,row] of holes.entries()){
  const {l}=row
  records.set([l.cut,Number(outerSection(row)!==row),l.y,offsets.get(l)??1],4*(5*width+j))
 }
}

// Row 2 combines sparse owner-indexed limits (xyz) and dense aperture -> owner (w).
// The tile bounds in rows 3 and 4 survive focus changes.
export function writeOwnerLimits(records,width,levels,holes){
 const base=8*width
 records.fill(0,base,base+4*width)
 for(const a of levels){
  if(!Number.isInteger(a.b.id)||a.b.id<=0||a.b.id>=width)throw RangeError('Invalid cut owner')
  const slot=base+4*a.b.id
  records[slot]=a.l.detail
  records[slot+2]=a.ord
 }
 for(const [j,a] of holes.entries()){
  records[base+4*a.b.id+1]=j+1
  records[base+4*j+3]=a.b.id
 }
}
