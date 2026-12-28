import {navigationRevision} from './scene-revisions.mjs'
// NNV1 detail payload. Three coordinate dictionaries followed by a
// high-water-mark triangle stream. Keep world XYZ unchanged until rendering.
function requireValid(ok){
 if(!ok)throw Error('Invalid AI navigation data')
}

export function navEntry(manifest,id,revision){
 const e=manifest.maps?.[id]
 requireValid(manifest.schema==='NNV1'&&manifest.version===navigationRevision(revision,id)&&e?.detail===true&&
  /^[a-z0-9_]+$/.test(id)&&e.file===id+'_v3_navmesh.bin.gz')
 return e
}

export async function unpackNavMesh(buffer,entry){
 const check=async (data,length,hash)=>{
  requireValid(data.byteLength===length)
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',data))
  requireValid(Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('')===hash)
 }
 requireValid(entry.detail===true&&Number.isSafeInteger(entry.bytes)&&entry.bytes>=28&&entry.bytes<=64*1024*1024)
 await check(buffer,entry.gzip_bytes,entry.gzip_sha256)
 const reader=new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip')).getReader()
 const raw=new Uint8Array(entry.bytes)
 let offset=0
 try{
  for(;;){
   const {value,done}=await reader.read()
   if(done)break
   raw.set(value,offset)
   offset+=value.length
  }
 }finally{await reader.cancel()}
 requireValid(offset===entry.bytes)
 await check(raw,entry.bytes,entry.sha256)
 return decodeDetail(raw,entry)
}

export function decodeDetail(raw,entry){
 const header=new DataView(raw.buffer,raw.byteOffset,raw.length)
 let cursor=0
 function word(){
  const result=header.getUint32(cursor,true)
  cursor+=4
  return result
 }
 function delta(){
  let n=0,shift=0
  for(;;){
   const octet=raw[cursor++]
   if(octet===undefined||(shift===28&&octet>15)||(shift&&octet===0))throw Error('Invalid navigation delta')
   n|=(octet&127)<<shift
   if(octet<128)return n>>>0
   shift+=7
  }
 }
 requireValid(word()===0x31564e4e&&word()===1)
 const count=word(),faces=word()
 requireValid(count===entry.vertices&&faces===entry.triangles&&count>0&&count<=3*faces&&
  faces<=4000000&&28+3*(count+faces)<=raw.length)
 const xyz=new Float32Array(count*3)
 const bits=new Uint32Array(xyz.buffer)
 for(let axis=0;axis<3;axis++){
  const length=word()
  requireValid(length>0&&length<=count)
  const table=new Uint32Array(length)
  let sorted=0
  for(let i=0;i<length;i++){
   const step=delta()
   sorted+=step
   requireValid((i===0||step!==0)&&sorted<=0xffffffff)
   table[i]=sorted^(sorted<0x80000000?-1:0x80000000)
   requireValid((table[i]&0x7f800000)!==0x7f800000)
  }
  let row=0
  for(let i=axis;i<bits.length;i+=3){
   const d=delta()
   row+=(d>>>1)^-(d&1)
   requireValid(row>=0&&row<length)
   bits[i]=table[row]
  }
 }
 const index=count>65535?new Uint32Array(3*faces):new Uint16Array(3*faces)
 let high=0
 for(let i=0;i<index.length;i++){
  const n=delta()
  index[i]=high-n
  requireValid(n<=high&&index[i]<count)
  if(!n)high++
 }
 requireValid(high===count&&cursor===raw.length)
 return {xyz,index}
}
