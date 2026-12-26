import {mapHmr} from './scripts/map-hmr.ts'
import {stashDev} from './scripts/stash-dev.ts'
import {qaServer} from './scripts/qa-server.ts'
import {defineConfig} from 'vite'
import tailwind from '@tailwindcss/vite'
import {cpSync,readFileSync,writeFileSync,existsSync} from 'node:fs'
import {progress} from './scripts/sync.ts'
import {raidReader} from './scripts/raid-log.ts'
const app=JSON.parse(readFileSync('src-tauri/tauri.conf.json','utf8'))
const minutes=existsSync('sources/atlas-pve.json')?
 Object.fromEntries(Object.values(JSON.parse(readFileSync('sources/atlas-pve.json','utf8')).data.maps as Record<string,{normalizedName:string;raidDuration:number}>).map(m=>[m.normalizedName,m.raidDuration])):
 JSON.parse(readFileSync('maps/raid-minutes.json','utf8'))
export default defineConfig({define:{__PRODUCT_NAME__:JSON.stringify(app.productName),__APP_VERSION__:JSON.stringify(app.version),__RAID_MINUTES__:JSON.stringify(minutes)},base:'./',server:{host:'127.0.0.1',watch:{ignored:['**/maps/**','**/.qa-annotations/**','**/.local/**','**/preview/**','**/sources/**','**/src-tauri/**']},fs:{deny:['**/.qa-annotations/**','**/.env*','**/.git/**','**/.local/**','**/sources/**','**/preview/**','**/src-tauri/**','**/tests/**','**/scripts/**','**/*.{pem,crt,key,log}']}},
 plugins:[tailwind(),{
  name:'local-atlas',
  transformIndexHtml(html){return html.replace(/<title>.*?<\/title>/,()=>'<title>'+app.productName+'</title>')},
  configureServer(server){
   mapHmr(server)
   const docs=new Set<string>(JSON.parse(readFileSync('overrides/document-ids.json','utf8')))
   server.middlewares.use('/__dev/document-icon',async(req,res)=>{
    const id=req.url?.slice(1)??''
    if(req.method!=='GET'||!docs.has(id)){res.statusCode=404;res.end();return}
    try{
     const response=await fetch('https://assets.tarkov.dev/'+id+'-base-image.webp?v=1400',{redirect:'error',signal:AbortSignal.timeout(6000)})
     if(!response.ok||!response.body)throw Error()
     const bytes:Buffer[]=[]
     let size=0
     const reader=response.body.getReader()
     while(true){
      const {done,value:part}=await reader.read()
      if(done)break
      size+=part.length
      if(size>131072){await reader.cancel();throw Error()}
      bytes.push(Buffer.from(part))
     }
     const body=Buffer.concat(bytes)
     if(body.toString('ascii',0,4)!=='RIFF'||body.toString('ascii',8,12)!=='WEBP')throw Error()
     res.setHeader('Content-Type','image/webp')
     res.setHeader('Cache-Control','no-store')
     res.end(body)
    }catch{res.statusCode=502;res.end()}
   })
   server.middlewares.use('/__dev/stash',stashDev)
   const ids=JSON.parse(readFileSync('maps/manifest.json','utf8')).maps.map((m:{key:string})=>m.key)
   server.middlewares.use('/__dev/qa-annotations',qaServer(server.config.root,new Set(ids)))
   const readClock=raidReader(minutes),readPvp=raidReader(minutes,undefined,"PvP")
   server.middlewares.use('/maps/raid-clock.json',async(req,res)=>{
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Content-Type','application/json')
    try{res.end(JSON.stringify(await (new URL(req.url||"/","http://localhost").searchParams.get("mode")==="PvP"?readPvp:readClock)()))}
    catch{res.statusCode=503;res.end('null')}
   })
   server.middlewares.use('/maps/progress.json',(_,res,next)=>{
   try{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(progress()))}catch{next()}
  })},
  writeBundle(){cpSync('maps','dist/maps',{recursive:true,filter:file=>!/[\\/](?:progress\.json|the-lab(?:yrinth)?\.-?\d+\.webp)$/i.test(file)})
   writeFileSync('dist/maps/progress.json', JSON.stringify({at:'',active:[],done:[],objectives:[]}))}
 }],build:{target:'es2022',reportCompressedSize:false,rollupOptions:{onwarn(warn,notify){if(warn.code!=='MODULE_LEVEL_DIRECTIVE')notify(warn)},output:{manualChunks:{three:['three']}}}}})
