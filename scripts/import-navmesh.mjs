// node scripts/import-navmesh.mjs <delivery directory> <manifest SHA-256>
import {readFile,writeFile,rename} from 'node:fs/promises'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {navEntry,unpackNavMesh} from '../ui/v3/nav-codec.mjs'

const [root,expected]=process.argv.slice(2)
const sha=b=>createHash('sha256').update(b).digest('hex')
const file='navmesh_manifest.json'
const source=await readFile(join(root,file))
if(sha(source)!==expected)throw Error('Navigation manifest checksum mismatch')
const manifest=JSON.parse(source)
const scenes=await readFile('maps/v3-manifest.json')
const revision=sha(scenes)
const out={schema:'NNV1',version:revision,maps:{}}
const assets=new Map()
const ids=Object.keys(JSON.parse(scenes).maps)
if(manifest.version!==revision||Object.keys(manifest.maps).sort().join(' ')!==[...ids].sort().join(' '))throw Error('Navigation scene set mismatch')
for(const id of ids){
 const row=manifest.maps[id]
 const flat=row?.detail===true
 const e=flat?row:row?.detail
 const name=id+'_v3_navmesh.bin.gz'
 if(e?.file!==(flat?name:'detail/'+name))throw Error('Missing navigation '+id)
 manifest.maps[id]={...e,file:name}
 out.maps[id]=navEntry(manifest,id,revision)
 const bytes=await readFile(join(root,e.file))
 await unpackNavMesh(bytes,e)
 assets.set(name,bytes)
}
console.log(assets.size,'maps, bytes:',Array.from(assets.values()).reduce((sum,b)=>sum+b.length,0))
assets.set(file,JSON.stringify(out,null,2)+'\n')
for(const [name,bytes] of assets){
 const path=join('maps',name)
 await writeFile(path+'.tmp',bytes)
 await rename(path+'.tmp',path)
}
