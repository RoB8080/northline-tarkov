import {createHash} from 'node:crypto'
import {catalogue,offlineMarks} from './scripts/map-distribution.mjs'
import {mapHmr} from './scripts/map-hmr.ts'
import {qaServer} from './scripts/qa-server.ts'
import {defineConfig,loadEnv,type Connect} from 'vite'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'

// NNV1 signs the gzip bytes too. Don't let the static server add Content-Encoding.
function rawNavigation(root:string):Connect.NextHandleFunction{
 return async(req,res,next)=>{
  const file=req.url?.match(/^\/maps\/([a-z0-9_]+_v3_navmesh\.bin\.gz)$/)?.[1]
  if(!file||req.method!=='GET')return next()
  try{
   const bytes=await readFile(join(root,'maps',file))
   res.writeHead(200,{'Content-Type':'application/octet-stream','Cache-Control':'no-store'})
   res.end(bytes)
  }catch{res.statusCode=404;res.end()}
 }
}
import tailwind from '@tailwindcss/vite'
import {renameSync,mkdirSync,readdirSync,cpSync,readFileSync,writeFileSync,existsSync} from 'node:fs'
import {progress} from './scripts/sync.ts'
import {raidReader} from './scripts/raid-log.ts'
const app=JSON.parse(readFileSync('src-tauri/tauri.conf.json','utf8'))
const minutes=JSON.parse(readFileSync('maps/raid-minutes.json','utf8'))
function feedbackURL(){
 if(['1','true','yes'].includes(process.env.NORTHLINE_OFFLINE||''))return ''
 const cdn=process.env.NORTHLINE_CDN_BASE?.replace(/\/+$/,'')
 try{
  const url=new URL(process.env.NORTHLINE_FEEDBACK_ENDPOINT??(cdn?cdn+'/api/feedback':''))
  if(url.username||url.password||url.hash||url.search||!url.pathname.endsWith('/api/feedback'))return ''
  if(['127.0.0.1','localhost','[::1]'].includes(url.hostname)&&['http:','https:'].includes(url.protocol))return url.href
  return url.protocol==='https:'&&url.hostname.includes('.')&&!/placeholder|^your[.-]|(^|\.)example\.(com|net|org)$|\.(test|example|invalid|local)$/.test(url.hostname)?url.href:''
 }catch{return ''}
}
export default defineConfig({define:{__ISSUES__:JSON.stringify(app.plugins.updater.endpoints.find((s:string)=>s.startsWith("https://github.com/"))!.split("/releases/")[0]+"/issues/"),__FEEDBACK__:JSON.stringify(feedbackURL()),__PRODUCT_NAME__:JSON.stringify(app.productName),__APP_VERSION__:JSON.stringify(app.version),__RAID_MINUTES__:JSON.stringify(minutes)},base:'./',server:{host:'127.0.0.1',watch:{ignored:['**/maps/**','**/.qa-annotations/**','**/.local/**','**/preview/**','**/sources/**','**/src-tauri/**']},fs:{deny:['**/.qa-annotations/**','**/.env*','**/.git/**','**/.local/**','**/sources/**','**/preview/**','**/src-tauri/**','**/tests/**','**/scripts/**','**/*.{pem,crt,key,log}']}},
 plugins:[tailwind(),{
  name:'static-pages',apply:(_,env)=>env.mode==='web',
  config(){
   const base=(loadEnv('web',process.cwd()).VITE_PACKS_BASE_URL||'/packs').replace(/\/+$/,'')+'/'
   const url=new URL(base,'https://pages.invalid')
   if(url.username||url.password||url.search||url.hash||base.includes('\\')||(!/^\/(?!\/)|^https:\/\//.test(base)&&!(url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname))))throw Error('Expected HTTPS packs directory')
   const packs=catalogue('maps')
   const digest=createHash('sha256').update(JSON.stringify(packs)).digest('hex')
   return {build:{outDir:'dist-web',rollupOptions:{input:['index.html','home.html']},emptyOutDir:true,copyPublicDir:false},define:{__FEEDBACK__:'""',__WEB_PACKS__:JSON.stringify({base,version:packs.version,digest})}}
  },
  transformIndexHtml:{order:'pre',handler:html=>html.replace('/ui/main.tsx','/ui/platform/boot.ts').replace('<head>','<head><base href="/">')},
  writeBundle(){
   // Pages resolves /app via app.html. A top-level 404 disables its SPA fallback.
   renameSync('dist-web/index.html','dist-web/app.html')
   renameSync('dist-web/home.html','dist-web/index.html')
   writeFileSync('dist-web/404.html','')
   const packs=catalogue('maps')
   mkdirSync('dist-web/maps',{recursive:true})
   for(const dir of ['catalog','tarkov-icons','textures','traders','favicon.ico','logo.svg']){
    cpSync('public/'+dir,'dist-web/'+dir,{recursive:true})
   }
   writeFileSync('dist-web/packs.json',JSON.stringify(packs))
   // Allowlist global indices. Large scene files live only on R2.
   for(const name of ['manifest','tasks','boss-spawns','transit'])cpSync('maps/'+name+'.json','dist-web/maps/'+name+'.json')
   for(const pack of Object.values(packs.maps))for(const key of pack.keys){
    const marks=offlineMarks(JSON.parse(readFileSync('maps/'+key+'.json','utf8')))
    if(marks)writeFileSync('dist-web/maps/'+key+'.json',marks)
   }
  }
 },{
  name:'external-game-data',enforce:'pre',apply:(_,env)=>env.mode==='store',
  config(){return {publicDir:false,build:{outDir:'.local/iso-shell',emptyOutDir:true}}},
  transformIndexHtml:{order:'pre',handler:html=>html.replace('/ui/main.tsx','/ui/store-boot.ts')},
  transform(code,id){
   if(!id.endsWith('.ts'))return
   return code.replace(/import (\w+) from '[^']*\/((?:loot-tables|content-en|objective-text|seasonal-s1)\.json)' with \{type:'json'\}/g,
    (_,variable,name)=>'const '+variable+'=globalThis.__storeTables["'+name+'"]')
  },
  closeBundle(){
   // Tauri calls the resource interceptor after asset lookup. Reserve empty routes only.
   for(const [dir,files] of Object.entries({
    maps:readdirSync('maps').filter(n=>/^[a-z0-9_-]+\.(?:json|loot\.json|(?:relief\.)?bin(?:\.gz)?)$/.test(n)&&n!=='progress.json'),
    catalog:['shared.pack','regular.pack','pve.pack','pvp-season.pack'],
    data:['content-en.json','objective-text.json','loot-tables.json','seasonal-s1.json']
   })){
    mkdirSync('.local/iso-shell/'+dir,{recursive:true})
    for(const name of files)writeFileSync('.local/iso-shell/'+dir+'/'+name,'')
   }
   cpSync('public','.local/iso-shell',{recursive:true,filter:f=>!/[\\/]catalog$/.test(f)})
  }
 },{
  name:'local-atlas',
  transformIndexHtml(html){return html.replace(/<title>.*?<\/title>/,()=>'<title>'+app.productName+'</title>')},
  configurePreviewServer(server){
   server.middlewares.use(rawNavigation(join(server.config.root,server.config.build.outDir)))
  },
  configureServer(server){
   server.middlewares.use(rawNavigation(server.config.root))
   mapHmr(server)
   const docs=new Set<string>(JSON.parse(readFileSync('overrides/document-ids.json','utf8')))
   const portraits=new Set('reshala glukhar killa tagilla shturman sanitar knight zryachiy kaban kollontay partisan'.split(' '))
   for(const boss of [false,true])server.middlewares.use(boss?'/__dev/boss-portrait':'/__dev/document-icon',async(req,res)=>{
    const id=req.url?.slice(1)??''
    if(req.method!=='GET'||!(boss?portraits:docs).has(id)){res.statusCode=404;res.end();return}
    try{
     const png=boss&&id!=='reshala'
     const url=png?'https://tarkov.dev/images/bosses/'+id+'-portrait.png':'https://assets.tarkov.dev/'+id+(boss?'-portrait.webp':'-base-image.webp?v=1400')
     const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(6000)})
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
     if(png?body.toString('ascii',1,4)!=='PNG':body.toString('ascii',0,4)!=='RIFF'||body.toString('ascii',8,12)!=='WEBP')throw Error()
     res.setHeader('Content-Type',png?'image/png':'image/webp')
     res.setHeader('Cache-Control','no-store')
     res.end(body)
    }catch{res.statusCode=502;res.end()}
   })
   const ids=JSON.parse(readFileSync('maps/manifest.json','utf8')).maps.map((m:{key:string})=>m.key)
   server.middlewares.use('/__dev/qa-annotations',qaServer(server.config.root,new Set(ids)))
   const readClock=raidReader(minutes),readPvp=raidReader(minutes,undefined,"PvP"),readRegular=raidReader(minutes,undefined,"regular"),readSeason=raidReader(minutes,undefined,"pvp-season")
   server.middlewares.use('/maps/raid-clock.json',async(req,res)=>{
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Content-Type','application/json')
    const mode=new URL(req.url||"/","http://localhost").searchParams.get("mode")
    const reader=mode==="pvp-season"?readSeason:mode==="regular"?readRegular:mode==="PvP"?readPvp:readClock
    try{res.end(JSON.stringify(await reader()))}
    catch{res.statusCode=503;res.end('null')}
   })
   server.middlewares.use('/maps/progress.json',(_,res,next)=>{
   try{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(progress()))}catch{next()}
  })},
  writeBundle(options){if(options.dir?.replaceAll('\\','/').match(/\/(iso-shell|dist-web)$/))return;cpSync('maps','dist/maps',{recursive:true,filter:file=>!/[\\/](?:progress\.json|the-lab(?:yrinth)?\.-?\d+\.webp)$/i.test(file)})
   writeFileSync('dist/packs.json',JSON.stringify(catalogue('dist/maps')))
   writeFileSync('dist/maps/progress.json', JSON.stringify({at:'',active:[],done:[],objectives:[]}))}
 }],build:{target:'es2022',reportCompressedSize:false,rollupOptions:{onwarn(warn,notify){if(warn.code!=='MODULE_LEVEL_DIRECTIVE')notify(warn)},output:{manualChunks:{three:['three']}}}}})
