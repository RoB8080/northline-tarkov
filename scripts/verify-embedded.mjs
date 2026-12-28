import {readFileSync,readdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {brotliDecompressSync} from 'node:zlib'
import {createHash} from 'node:crypto'

const sha=data=>createHash('sha256').update(data).digest('hex')
// Verify against the actual linked codegen blobs, not just dist or a size threshold.
export function verifyEmbedded(exe,stage){
 const binary=readFileSync(exe)
 const deps=readFileSync(exe.replace(/\.exe$/,'.d'),'utf8').split('\n')[0]
 const compressed=deps.replaceAll('\\ ','\0').split(' ').filter(p=>p.includes('tauri-codegen-assets')).map(p=>p.replaceAll('\0',' ').trim())
 const payloads=new Set()
 let html=''
 for(const path of compressed){
  const blob=readFileSync(path)
  if(!binary.includes(blob))throw Error('Missing linked resource '+path)
  const data=brotliDecompressSync(blob)
  if(path.endsWith('.html'))html=data.toString()
  payloads.add(sha(data))
 }
 let count=0
 for(const file of readdirSync(stage,{recursive:true,withFileTypes:true})){
  if(!file.isFile())continue
  const full=resolve(file.parentPath,file.name)
  const name=full.slice(resolve(stage).length+1).replaceAll('\\','/')
  const data=readFileSync(full)
  if(!binary.includes(Buffer.from('/'+name)))throw Error('Missing resource path '+name)
  if(name==='index.html'){
   if(!html.includes('id="root"')||![...data.toString().matchAll(/(?:href|src)="([^"]+)"/g)].every(m=>html.includes(m[1])))throw Error('HTML entry mismatch')
  }else if(!payloads.has(sha(data)))throw Error('Payload mismatch '+name)
  count++
 }
 console.log('Verified embedded resources:',count)
}
