// Optional local inputs. Keep the source package and staged binaries out of Git.
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'

const source=process.argv[2]||process.env.NORTHLINE_BTR_DIR
if(!source)throw Error('Usage: node scripts/stage-btr.mjs <btr-v1 directory>')
const files=[
 ['btr-routes.json','8bd1ac8495c7085ea97893f83f6f02f4b1db7698e0dca215b487af4a3a523e7f'],
 ['btr82a.glb','0c91ca9d3abfaa43fb4c1e4aa68067e8ad603f3d76d0b2214d7e3039e1926e88']
].map(([name,sha])=>{
 const bytes=readFileSync(join(source,name))
 if(createHash('sha256').update(bytes).digest('hex')!==sha)throw Error('Unexpected BTR input: '+name)
 return {name,bytes}
})
const out=new URL('../public/btr-local/',import.meta.url)
mkdirSync(out,{recursive:true})
for(const {name,bytes} of files){
 const dest=new URL(name,out)
 let same=false
 try{same=readFileSync(dest).equals(bytes)}catch(e){if(e.code!=='ENOENT')throw e}
 if(!same)writeFileSync(dest,bytes)
 console.log(name,bytes.length)
}