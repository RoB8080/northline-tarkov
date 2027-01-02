import {localeKey,preferredLocale} from './locale.ts'
import {activeMode,modes,type Game} from './profile.ts'
import {mapDefaults,mapLayoutKey} from './map-layout.ts'
import {restore,type Placement} from './overlay-kit/layout.ts'

// These lists are part of the v1 wire format. Never derive bit positions from UI order.
const exits=['pmc','scav','shared','unknown','transit']
const layers=[...exits,'exit-zones','lock','spawn-pmc','spawn-scav','spawn-boss','spawn-raider','spawn-rogue','spawn-cultist','spawn-black','spawn-af','spawn-untar','hide-mine','hide-sniper','vegetation','no-peel','ai-nav','hide-doors','hide-task-pins']
const categories=['safe','jacket','computer','weapon','medical','tools','cache','drawer','bags','other','loose']
const styles=['fog','slate','walnut'],tones=['night','charcoal','grey','mist']
const sides=['right','left','float'] as const
const keys={
 game:'northline.game',language:localeKey,layers:'northline.map.v1.layers',loot:'northline.map.v1.loot',
 btr:'northline.map.v1.btr',dock:'northline.mapLayout.v1',layout:mapLayoutKey,
 coating:'northline.coating.v1',boundary:'northline.boundary.v1'
}
type Display={
 pois:string[];trail:boolean;cutRadius:number;loot:string[];btr:boolean;dock:boolean;layout:Placement
 winter:boolean;boundary:{style:string;summer:string;winter:string}
}
export type Settings={game:Game;language:'zh-CN'|'en';display?:Display}
const doc=/^doc:[a-f0-9]{24}$/
function select(raw:unknown,allowed:string[],fallback:string[]){
 return Array.isArray(raw)?allowed.filter(id=>raw.includes(id)):fallback
}
function choice(raw:unknown,allowed:string[],fallback:string){
 return typeof raw==='string'&&allowed.includes(raw)?raw:fallback
}
// Never enumerate browser storage. Only these settings, with validated values,
// may cross devices. Exclude query strings, file paths, handles and recent pins.
export function readSettings(store:Pick<Storage,'getItem'>):Settings{
 function read(key:string){
  try{return JSON.parse(store.getItem(key)??'null')}catch{return null}
 }
 const p=read(keys.layers),b=read(keys.boundary)
 const docs=Array.isArray(p?.pois)?p.pois.filter((id:unknown)=>typeof id==='string'&&doc.test(id)):[]
 return {
  game:activeMode(store.getItem(keys.game)),language:preferredLocale(store),
  display:{
   pois:[...select(p?.pois,layers,exits),...new Set<string>(docs)],trail:p?.trail!==false,
   cutRadius:Number.isInteger(p?.cutRadius)?Math.min(25,Math.max(18,p.cutRadius)):20,
   loot:select(read(keys.loot)?.enabled,categories,[]),btr:read(keys.btr)!==false,
   dock:read(keys.dock)?.filterDockOpen===true,layout:restore(store.getItem(keys.layout),mapDefaults),
   winter:store.getItem(keys.coating)==='winter',
   boundary:{style:choice(b?.style,styles,'fog'),summer:choice(b?.summer,tones,'night'),winter:choice(b?.winter,tones,'mist')}
  }
 }
}
export function settingsUpdates(value:Settings){
 const result=new Map<string,string>([[keys.game,value.game],[keys.language,value.language]])
 const d=value.display
 if(d){
  result.set(keys.layers,JSON.stringify({pois:d.pois,trail:d.trail,cutRadius:d.cutRadius}))
  result.set(keys.loot,JSON.stringify({enabled:d.loot}))
  result.set(keys.btr,JSON.stringify(d.btr))
  result.set(keys.dock,JSON.stringify({filterDockOpen:d.dock}))
  result.set(keys.layout,JSON.stringify(d.layout))
  result.set(keys.coating,d.winter?'winter':'summer')
  result.set(keys.boundary,JSON.stringify(d.boundary))
 }
 return result
}
function mask(list:string[],selected:string[]){
 return list.reduce((n,id,i)=>selected.includes(id)?n|(1<<i):n,0)
}
function checked(list:string[],n:number){
 if(n>=2**list.length)throw Error('invalid')
 return list.filter((_,i)=>n&(1<<i))
}
export function packSettings(s:Settings){
 const result=[modes.indexOf(s.game),Number(s.language==='en')]
 const d=s.display
 if(!d)return result
 const {layout,boundary:b}=d
 const flags=Number(d.trail)|Number(d.btr)<<1|Number(d.dock)<<2|Number(d.winter)<<3|(d.cutRadius-18)<<4
 const palette=styles.indexOf(b.style)|tones.indexOf(b.summer)<<2|tones.indexOf(b.winter)<<4
 const poi=mask(layers,d.pois),loot=mask(categories,d.loot)
 result.push(flags,palette,poi&255,poi>>8&255,poi>>16,loot&255,loot>>8,sides.indexOf(layout.side))
 if(layout.x||layout.y){
  result[2]|=128
  const coords=new DataView(new ArrayBuffer(16))
  coords.setFloat64(0,layout.x);coords.setFloat64(8,layout.y)
  result.push(...new Uint8Array(coords.buffer))
 }
 for(const id of d.pois)if(doc.test(id)){
  for(let i=4;i<id.length;i+=2)result.push(parseInt(id.slice(i,i+2),16))
 }
 return result
}
export function unpackSettings(bytes:Uint8Array):Settings{
 const [game,en,f,p,a,b,c,lo,hi,side]=bytes
 if(bytes.length<2||game>=modes.length||en>1)throw Error('invalid')
 const result:Settings={game:modes[game],language:en?'en':'zh-CN'}
 if(bytes.length===2)return result
 const at=f&128?26:10
 if(bytes.length<at||(bytes.length-at)%12||side>2||p>=64||(p&3)===3)throw Error('invalid')
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.length)
 const x=f&128?view.getFloat64(10):0,y=f&128?view.getFloat64(18):0
 if(!Number.isFinite(x)||!Number.isFinite(y))throw Error('invalid')
 const pois=checked(layers,a|b<<8|c<<16)
 for(let i=at;i<bytes.length;i+=12)pois.push('doc:'+Array.from(bytes.subarray(i,i+12),n=>n.toString(16).padStart(2,'0')).join(''))
 result.display={pois,trail:!!(f&1),btr:!!(f&2),dock:!!(f&4),winter:!!(f&8),cutRadius:18+(f>>4&7),
  loot:checked(categories,lo|hi<<8),layout:{side:sides[side],x,y},
  boundary:{style:styles[p&3],summer:tones[p>>2&3],winter:tones[p>>4&3]}}
 return result
}
