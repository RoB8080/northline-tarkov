// A double-clickable local demo. Only contains the projected map and filtered objective snapshot.
import {readFileSync as read, writeFileSync as write, mkdirSync} from 'node:fs'
const text=name=>read('web/'+name,'utf8')
const data=body=>'data:text/javascript;base64,'+Buffer.from(body).toString('base64')
const bundle={}
for(const file of ['model.js','vendor/three.core.min.js','vendor/three.module.min.js','navigation.js','scene.js']){
 const source=text(file).replaceAll('./three.core.min.js','north:vendor/three.core.min.js')
    .replaceAll('./vendor/three.module.min.js','north:vendor/three.module.min.js').replaceAll('./navigation.js','north:navigation.js').replaceAll('./model.js','north:model.js')
 bundle['north:'+file]=data(source)
}
const snap=Object.fromEntries(['tasks','customs','index','route'].map(k=>[k,JSON.parse(text('data/'+k+'.json'))]))
const app=text('app.js').replaceAll('./scene.js','north:scene.js').replaceAll('./navigation.js','north:navigation.js').replaceAll('./model.js','north:model.js')
 .replace(/const read=async file=>[\s\S]*?\n}/,'const embedded='+JSON.stringify(snap).replaceAll('<','\\u003c')+'; const read=async file=>embedded[file]')
const html=text('index.html').replace('<link rel="stylesheet" href="style.css">','<style>'+text('style.css')+'</style>')
 .replace('<script type="module" src="app.js"></script>',()=>'<script type="importmap">'+JSON.stringify({imports:bundle})+'</script><script type="module">'+app+'</script>')
mkdirSync('preview',{recursive:true})
write('preview/Northline.html',html+'\n<!-- Three.js\n'+text('vendor/LICENSE')+'\n-->')
