import {Resvg} from '@resvg/resvg-js'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'

const logo=readFileSync('public/logo.svg')
const dir='src-tauri/icons/'
mkdirSync(dir,{recursive:true})
writeFileSync(dir+'icon.svg',logo)
const png=size=>new Resvg(logo,{fitTo:{mode:'width',value:size},font:{loadSystemFonts:false}}).render().asPng()
const sizes=[16,24,32,48,64,128,256]
const header=Buffer.alloc(6+16*sizes.length)
header.writeUInt16LE(1,2)
header.writeUInt16LE(sizes.length,4)
let offset=header.length
const frames=sizes.map((size,i)=>{
 const data=png(size),row=6+16*i
 header[row]=header[row+1]=size%256
 header.writeUInt16LE(1,row+4)
 header.writeUInt16LE(32,row+6)
 header.writeUInt32LE(data.length,row+8)
 header.writeUInt32LE(offset,row+12)
 offset+=data.length
 writeFileSync(dir+(size===256?'128x128@2x':size+'x'+size)+'.png',data)
 return data
})
writeFileSync(dir+'icon.png',png(1024))
const ico=Buffer.concat([header,...frames])
writeFileSync(dir+'icon.ico',ico)
writeFileSync('src-tauri/icon.ico',ico)
writeFileSync('public/favicon.ico',ico)
