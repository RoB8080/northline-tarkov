import {crc32,deflateRawSync} from 'node:zlib'
import {openSync,closeSync,writeFileSync} from 'node:fs'

// Deterministic ZIP32, stored map entries, UTF-8 names. Only one map file in memory at a time.
export function zip(path,entries){
 const fd=openSync(path,'w'),directory=[]
 let offset=0
 function append(data){
  offset+=data.length
  if(offset>=0xffffffff)throw Error('ZIP64 required')
  writeFileSync(fd,data)
 }
 try{
  for(const [name,load] of entries){
   const bytes=load(),filename=Buffer.from(name)
   const payload=name.endsWith(".exe")?deflateRawSync(bytes,{level:9}):bytes
   const common=Buffer.alloc(26)
   common.writeUInt16LE(20,0)
   common.writeUInt16LE(0x800,2)
   common.writeUInt16LE(payload===bytes?0:8,4)
   common.writeUInt16LE(33,8) // 1980-01-01
   common.writeUInt32LE(crc32(bytes),10)
   common.writeUInt32LE(payload.length,14)
   common.writeUInt32LE(bytes.length,18)
   common.writeUInt16LE(filename.length,22)
   const central=Buffer.alloc(46)
   central.writeUInt32LE(0x02014b50)
   central.writeUInt16LE(20,4)
   common.copy(central,6)
   central.writeUInt32LE(offset,42)
   directory.push(central,filename)
   append(Buffer.from([80,75,3,4]))
   append(common)
   append(filename)
   append(payload)
  }
  const start=offset
  for(const record of directory)append(record)
  const end=Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(directory.length/2,8)
  end.writeUInt16LE(directory.length/2,10)
  end.writeUInt32LE(offset-start,12)
  end.writeUInt32LE(start,16)
  append(end)
 }finally{closeSync(fd)}
}
