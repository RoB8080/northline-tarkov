import stable from './progress-ids.json' with {type:'json'}
import {modes,type Side} from './profile.ts'
import {emptySnapshot,type Snapshot} from './portable-progress.ts'

// Wire v1. IDs are permanent zero-based indices; append with scripts/progress-ids.mjs.
// Local IDs start above the reserved catalog range, never at the current table length.
const overflow=1<<20, limit=1024*1024
const known=new Map(stable.map((id,i)=>[id,i]))
const sides:Side[]=['自动探测','BEAR','USEC','全部']
const states=['active','done','pending'] as const
const logs=['active','done','failed','objectives'] as const
const utf8=new TextEncoder(),text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true})
function check(ok:unknown):asserts ok{if(!ok)throw Error('invalid')}
function valid(id:string){
 check(id&&id!=='__proto__'&&id!=='constructor'&&id!=='prototype'&&id.length<=512)
 return id
}
function uint(n:number){
 check(Number.isInteger(n)&&n>=0&&n<=0xffffffff)
 const out=[]
 while(n>=128){out.push((n&127)|128);n>>>=7}
 return [...out,n]
}
class Reader{
 bytes:Uint8Array
 pos=0
 constructor(bytes:Uint8Array){this.bytes=bytes}
 get more(){return this.pos<this.bytes.length}
 take(n:number){
  const start=this.pos
  this.pos+=n
  check(this.pos<=this.bytes.length)
  return this.bytes.subarray(start,this.pos)
 }
 byte(){check(this.more);return this.bytes[this.pos++]}
 uint(){
  let n=0
  for(let shift=0;shift<=28;shift+=7){
   const b=this.byte()
   n+=(b&127)*2**shift
   if(b<128){check(n<=0xffffffff&&(!shift||b));return n}
  }
  throw Error('invalid')
 }
}
export function tlv(snapshot:Snapshot){
 const blocks:number[]=[]
 const extras=new Map<string,number>()
 function index(id:string){
  const k=known.get(valid(id))
  if(k!==undefined)return k
  if(!extras.has(id))extras.set(id,overflow+extras.size)
  return extras.get(id)!
 }
 function add(tag:number,body:number[]){
  check(blocks.length+body.length<=limit)
  blocks.push(tag,...uint(body.length))
  for(const b of body)blocks.push(b)
 }
 function pairs(tag:number,dict:Record<string,number>,includeEmpty=false){
  if(includeEmpty||Object.keys(dict).length)add(tag,Object.keys(dict).sort().flatMap(id=>[...uint(index(id)),...uint(dict[id])]))
 }
 if(snapshot.game!=='pve'||snapshot.language==='en')add(1,[modes.indexOf(snapshot.game),Number(snapshot.language==='en')])
 for(const [i,m] of modes.entries()){
  const base=16*(i+1),{profile:p,state:s,hideout}=snapshot.profiles[m]
  const flags=sides.indexOf(p.side)|(p.pmc===undefined?0:4)|(p.standing===undefined?0:8)
  if(flags){
   const bytes=[flags]
   if(p.pmc!==undefined)bytes.push(...uint(p.pmc))
   if(p.standing!==undefined){
    const f=new DataView(new ArrayBuffer(8))
    f.setFloat64(0,p.standing)
    bytes.push(...new Uint8Array(f.buffer))
   }
   add(base,bytes)
  }
  pairs(base+1,p.ll)
  pairs(base+2,hideout)
  // Delta-code sorted IDs per state; ordered checklists keep their exact original order.
  states.forEach((state,k)=>{
   const ids=Object.keys(s.tasks).filter(id=>s.tasks[id]===state).sort().map(index).sort((a,b)=>a-b)
   if(ids.length)add(base+3+k,ids.flatMap((n,j)=>uint(n-(ids[j-1]??0))))
  })
  if(s.skip.length)add(base+6,s.skip.flatMap(id=>uint(index(id))))
  if(s.checked)add(base+7,s.checked.flatMap(id=>uint(index(id))))
  if(s.counts)pairs(base+8,s.counts,true)
  logs.forEach((key,k)=>{
   const ids=snapshot.evidence[m][key]
   if(ids.length)add(base+9+k,ids.flatMap(id=>uint(index(id))))
  })
 }
 if(extras.size)add(2,[...extras.keys()].flatMap(id=>{
  const bytes=utf8.encode(id)
  check(text.decode(bytes)===id)
  return [...uint(bytes.length),...bytes]
 }))
 return Uint8Array.from(blocks)
}
function unpack(bytes:Uint8Array){
 const r=new Reader(bytes),blocks=new Map<number,Reader>(),out=emptySnapshot()
 while(r.more){
  const tag=r.byte(),body=r.take(r.uint())
  if(tag!==1&&tag!==2&&(tag<16||tag>=64||tag%16>12))continue
  check(!blocks.has(tag))
  blocks.set(tag,new Reader(body))
 }
 const settings=blocks.get(1)
 if(settings){
  const game=settings.byte(),en=settings.byte()
  check(game<modes.length&&en<=1)
  out.game=modes[game];out.language=en?'en':'zh-CN'
 }
 const extra=blocks.get(2),strings:string[]=[]
 while(extra?.more)strings.push(valid(text.decode(extra.take(extra.uint()))))
 function id(n:number){return valid(n>=overflow?strings[n-overflow]:stable[n])}
 function pairs(part?:Reader){
  const value:Record<string,number>={}
  while(part?.more){
   const key=id(part.uint())
   check(!Object.hasOwn(value,key))
   value[key]=part.uint()
  }
  return value
 }
 function list(part?:Reader){
  const ids:string[]=[]
  while(part?.more){check(ids.length<65536);ids.push(id(part.uint()))}
  return ids
 }
 for(const [i,m] of modes.entries()){
  const part=(k:number)=>blocks.get(16*(i+1)+k)
  const {profile:p,state:s}=out.profiles[m],profile=part(0)
  if(profile){
   const f=profile.byte()
   check(f<16)
   p.side=sides[f&3]
   if(f&4){p.pmc=profile.uint();check(p.pmc>=1&&p.pmc<=100)}
   if(f&8){
    p.standing=new DataView(profile.take(8).slice().buffer).getFloat64(0)
    check(Number.isFinite(p.standing))
   }
  }
  p.ll=pairs(part(1))
  out.profiles[m].hideout=pairs(part(2))
  check(Object.values(out.profiles[m].hideout).every(n=>n>0))
  states.forEach((state,k)=>{
   const row=part(3+k)
   let n=0
   while(row?.more){
    const key=id(n+=row.uint())
    check(!Object.hasOwn(s.tasks,key))
    s.tasks[key]=state
   }
  })
  s.skip=list(part(6))
  if(part(7))s.checked=list(part(7))
  if(part(8))s.counts=pairs(part(8))
  const seen=new Set<string>()
  logs.forEach((key,k)=>{
   const ids=out.evidence[m][key]=list(part(9+k))
   if(key!=='objectives')for(const id of ids){check(!seen.has(id));seen.add(id)}
  })
 }
 for(const block of blocks.values())check(!block.more)
 return out
}
function crc32(data:Uint8Array){
 let n=-1
 for(const b of data){
  n^=b
  for(let i=0;i<8;i++)n=(n>>>1)^((n&1)?0xedb88320:0)
 }
 return (~n)>>>0
}
async function stream(data:Uint8Array<ArrayBuffer>,compress:boolean){
 const transform=compress?new CompressionStream('deflate-raw'):new DecompressionStream('deflate-raw')
 const reader=new Blob([data]).stream().pipeThrough(transform).getReader()
 const chunks:Uint8Array[]=[]
 let size=0
 for(;;){
  const {value,done}=await reader.read()
  if(done)break
  size+=value.length
  if(size>limit){await reader.cancel();throw Error('invalid')}
  chunks.push(value)
 }
 const bytes=new Uint8Array(size)
 let at=0
 for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.length}
 return bytes
}
function base64(data:Uint8Array){
 let raw=''
 for(let i=0;i<data.length;i+=8192)raw+=String.fromCharCode(...data.subarray(i,i+8192))
 return btoa(raw).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
}
export async function encodeProgress(snapshot:Snapshot){
 const raw=tlv(snapshot)
 check(raw.length<=limit)
 let body=raw
 if(raw.length){
  try{
   const smaller=await stream(raw,true)
   if(smaller.length<raw.length)body=smaller
  }catch{/* Older WebViews can still export uncompressed frames. */}
 }
 const frame=new Uint8Array(body.length+6)
 frame.set([1,Number(body!==raw)])
 frame.set(body,2)
 new DataView(frame.buffer).setUint32(frame.length-4,crc32(frame.subarray(0,-4)))
 return 'NL:'+base64(frame)
}
export async function decodeProgress(input:string){
 check(input.length<=limit*2)
 const code=input.trim()
 check(/^NL:[A-Za-z0-9_-]+$/.test(code))
 const frame=Uint8Array.from(atob(code.slice(3).replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))
 check(frame.length>=6&&frame.length<=limit+6&&base64(frame)===code.slice(3))
 check(new DataView(frame.buffer).getUint32(frame.length-4)===crc32(frame.subarray(0,-4)))
 if(frame[0]>1)throw Error('newer')
 check(frame[0]===1&&frame[1]<=1)
 const body=frame.subarray(2,-4)
 return unpack(frame[1]?await stream(body,false):body)
}
