// DP1 operates on integer bit patterns, including the signs and exponents
// of coordinates. Never round-trip through floating point.
export function layout(parts,size){
 const table=new Int32Array(parts.length*6)
 let end=0,k=0
 function section(offset,count,width){
  if(!Number.isSafeInteger(offset)||offset<end||offset%width||
     !Number.isSafeInteger(count)||count<0||count>(size-offset)/width)throw Error('Invalid DP1 section')
  end=offset+count*width
 }
 for(const p of parts){
  const {position_offset:x,normal_offset:n,vertex_count:v,index_offset:i,index_count:c,index_type:type}=p
  const w=type==='uint16'?2:type==='uint32'?4:0
  if(!w||!Number.isSafeInteger(v))throw Error('Invalid DP1 layout')
  section(x,3*v,4)
  if(n!=null)section(n,3*v,2)
  section(i,c,w)
  table.set([x,n??-1,v,i,c,w],k);k+=6
 }
 return table
}

export function restore(data,table){
 const bytes=new Uint8Array(data)
 let scratch=new Uint8Array(0)
 function section(at,count,stride,width){
  // Preserve padding. A single reusable scratch span avoids duplicating
  // the entire model, which can have thousands of independent prototypes.
  const size=count*stride*width
  if(scratch.length<size)scratch=new Uint8Array(size)
  scratch.set(bytes.subarray(at,at+size))
  const dst=width===4?new Uint32Array(data,at,count*stride):new Uint16Array(data,at,count*stride)
  for(let lane=0;lane<stride;lane++){
   let prev=0,k=lane*count*width
   for(let j=0,p=lane;j<count;j++,p+=stride,k++){
    let u=scratch[k]|scratch[k+count]<<8
    if(width===4)u|=scratch[k+2*count]<<16|scratch[k+3*count]<<24
    prev=(prev+((u>>>1)^-(u&1)))|0
    dst[p]=prev
   }
  }
 }
 for(let i=0;i<table.length;i+=6){
  section(table[i],table[i+2],3,4)
  if(table[i+1]>=0)section(table[i+1],table[i+2],3,2)
  section(table[i+3],table[i+4],1,table[i+5])
 }
}

export async function expand({blob,input,size,hash,name},table){
 const source=input?new ReadableStream({start(c){c.enqueue(input);c.close()}}):blob.stream()
 const stream=source.pipeThrough(new DecompressionStream('gzip'))
 const dest=new Uint8Array(size)
 let at=0
 for await(const part of stream){
  if(part.length>size-at)throw Error('Scene entry length')
  dest.set(part,at);at+=part.length
 }
 if(at!==size)throw Error('Scene entry length')
 if(table)restore(dest.buffer,await table)
 const digest=await crypto.subtle.digest('SHA-256',dest)
 if(Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('')!==hash)throw Error('Scene checksum failed '+name)
 return dest.buffer
}
