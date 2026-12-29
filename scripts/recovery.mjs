import {supportLinks,bolt} from '../ui/support-links.ts'
import {readFileSync} from 'node:fs'
const labels={
 customs:['海关','Customs'],factory:['工厂','Factory'],ground_zero:['中心区','Ground Zero'],interchange:['立交桥','Interchange'],
 lighthouse:['灯塔','Lighthouse'],reserve:['储备站','Reserve'],shoreline:['海岸线','Shoreline'],streets:['塔科夫街区','Streets of Tarkov'],
 labs:['实验室','The Lab'],labyrinth:['迷宫','The Labyrinth'],woods:['森林','Woods'],end_of_line:['终点站','End of the Line'],
 terminal:['码头','Terminal'],icebreaker:['破冰船','Icebreaker']
}
const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll('\u00b7',' ')
const t=(zh,en)=>'<span lang="zh">'+escape(zh)+'</span><span lang="en">'+escape(en)+'</span>'
const shortVersion=s=>escape(/^[a-f0-9]{20,}$/.test(s)?s.slice(0,10):s)
const mb=a=>(a.bytes/1e6).toFixed(1)+' MB'
export function mirror(l){
 return /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/releases\/?$/.test(l.github)&&/^[a-f0-9]{20}$/.test(l.release)?l.github.replace(/\/$/,'')+'/download/cdn-'+l.release+'/Northline-maps.zip':''
}
function url(a){
 if(/^packs\/archives\/[a-f0-9]{64}\.zip$/.test(a.path))return a.path
 if(!/^(?:releases\/)?(?:[a-f0-9]{20}\/)?[a-zA-Z0-9_-]+\.(exe|zip)$/.test(a.path))throw Error('Invalid download path')
 return a.path
}
function copy(a,short=false){
 if(!/^[a-f0-9]{64}$/.test(a.sha256))throw Error('Invalid checksum')
 const c='<button type="button" data-copy="'+a.sha256+'" title="'+a.sha256+'">'+(short?a.sha256.slice(0,8)+'… ': '')+t('复制','Copy')+'</button>'
 return short?c:'<div class="hash"><code>SHA-256　'+a.sha256+'</code>'+c+'</div>'
}
export function recovery(latest,previous=null,remote=false){
 const logo=readFileSync(new URL('../public/logo.svg',import.meta.url),'utf8')
 const github=/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/releases\/?$/.test(latest.github)?latest.github:'https://github.com/search?q=northline-tarkov'
 const notes=latest.notes?String(latest.notes).split('\n').filter(Boolean).slice(0,5).map(s=>'<li>'+escape(s)+'</li>').join(''):
 [['切图时按需下载，暂停后可继续','Download on demand and resume paused transfers'],
 ['支持单图更新与离线导入','Update individual maps or import them offline'],
 ['可清理旧版本与未完成下载','Remove old versions and unfinished downloads']].map(pair=>'<li>'+t(...pair)+'</li>').join('')
 return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Northline Desktop</title>
<style>
*{box-sizing:border-box}html[lang=en] [lang=zh],html[lang=zh-CN] [lang=en]{display:none}
body{margin:0;color:#ebebea;font:14px/1.55 system-ui,"Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums;background:#0e1012;background-image:linear-gradient(#ffffff04 1px,transparent 1px),linear-gradient(90deg,#ffffff04 1px,transparent 1px);background-size:32px 32px}
main{width:min(920px,94%);margin:auto}header,.row,footer,.hash,.entry,nav{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
header,footer{padding:22px 0}header strong{letter-spacing:.16em}header small{display:block;font-size:9px;letter-spacing:.14em}svg{width:43px;height:43px}nav{margin-left:auto}
a,button,summary{cursor:pointer;color:#d4af6a;text-decoration:none}button,.btn{font:inherit;font-size:13px;display:inline-flex;align-items:center;gap:5px;border:1px solid #46423b;color:#ebd6b2;background:#1b1e21;padding:7px 13px;border-radius:4px;white-space:nowrap}
button:hover,.btn:hover{border-color:#d4af6a}button:active,.btn:active{transform:scale(.97)}button.ok{color:#96d49d;border-color:#6fa876}
section{background:#15181c;border:1px solid #2a2e33;padding:22px 26px;margin-bottom:16px;border-radius:6px}
.hero{border-top:2px solid #d4af6a}.restore{border-left:3px solid #d99b4e}h1,h2{margin:0;font-size:20px}h1{font-size:27px}
small,li,p,footer,.row{color:#aeb4bd}h1,h2{color:#f2efe9}b{color:#ddbc82;font:14px monospace}.tag{background:#302a20;border:1px solid #594b32;padding:2px 7px;border-radius:4px}
.primary{background:#d4af6a;color:#15181c;font-weight:700;padding:11px 22px}.actions{margin:16px 0}
.hash{background:#0e1012;border:1px solid #2a2e33;padding:7px 10px 7px 14px;margin:12px 0;flex-wrap:nowrap}
code{font-size:13px;word-break:break-all;color:#c9cbd0}.hash button,.row nav,footer a{margin-left:auto}ul,ol{margin:12px 0 0;padding-left:20px}li::marker{color:#d4af6a}
.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:24px}.entry{border-top:1px solid #30353b;gap:7px;padding:8px 0;flex-wrap:nowrap;font-size:13px}
.entry small{margin-left:auto;white-space:nowrap;font-size:12px}.entry button,.entry .btn{padding:5px 8px;font-size:12px}.entry button{font-family:monospace}
@media(max-width:880px){details code{display:block;font-size:12px;word-break:normal;overflow-wrap:anywhere}.grid{grid-template-columns:1fr}.entry{font-size:12px}section{padding:16px}.row nav{margin-left:0}nav,.row,header{gap:8px}.hash{align-items:start}h1{font-size:21px}h2{font-size:17px}button,.btn{padding:6px 8px;font-size:12px}.entry button{font-size:11px}.primary{padding:9px 12px}header strong{font-size:12px}header small{font-size:8px}svg{width:32px}header{padding:12px 0}code{font-size:12px}}
@media(prefers-reduced-motion:no-preference){button,.btn{transition:transform .14s cubic-bezier(.22,1,.36,1)}}
footer .support{display:inline-flex;align-items:center;gap:5px;color:#dec18a}footer .support svg{width:16px;height:16px}
</style><main><header>${logo}<strong>NORTHLINE<small>FIELD OPERATIONS</small></strong><nav><button id="lang">中 / EN</button><a class="btn" href="${github}">GitHub Releases</a></nav></header>
<section class="hero"><div class="row"><h1>Northline Desktop</h1><b class="tag">${latest.appVersion?escape('v'+latest.appVersion):shortVersion(latest.release)}</b>${escape(latest.date||'')}　Windows 10/11 x64</div>
<div class="row actions"><a class="btn primary" href="${url((latest.setup??latest.exe))}" download>${latest.setup?t('下载安装版（支持自动更新）','Installer (auto-update)'):t('下载桌面版','Download desktop')}　${mb((latest.setup??latest.exe))}</a><a class="btn" href="${url(latest.zip)}" download>${t('便携 ZIP（需手动替换）','Portable ZIP (manual update)')}　${mb(latest.zip)}</a></div>
${copy((latest.setup??latest.exe))}<ul>${notes}</ul></section>
<section class="restore"><div class="row"><h2>${t('故障恢复','Recovery')}</h2>${previous?`<b class="tag">${shortVersion(previous.release)}</b><nav><a class="btn" href="${url((previous.setup??previous.exe))}" download>${t('下载上一稳定版','Previous release')}　${mb((previous.setup??previous.exe))}</a></nav>`:t('暂无上一稳定版','No previous release yet')}</div>
${previous?copy((previous.setup??previous.exe)):''}
<details><summary>${t('无法加载地图？　查看恢复步骤','Map unavailable? Recovery steps')}</summary>
<ol><li>${t('退出应用，保留 NorthlineData 用户数据目录和本地进度。','Close Northline. Keep NorthlineData and local progress intact.')}</li><li>${t('仅清理地图缓存','Clear only the map cache')} <code>%LOCALAPPDATA%\\Northline\\maps</code></li><li>${t('重新打开，按需下载或导入下方地图包。','Reopen the app and download or import maps below.')}</li></ol></details></section>
<section><div class="row"><h2>${t('离线地图包','Offline map packs')}</h2><nav><a href="packs/manifest.json">manifest.json</a><a href="SHA256SUMS">SHA256SUMS</a><a class="btn" href="${remote&&mirror(latest)||url(latest.all)}" download>${t('全部地图','All maps')}　${mb(latest.all)}</a></nav></div>
<p>${t('设置 → 地图数据包 → 导入本地包，直接选择 ZIP。','Settings → Map packages → Import. Select the ZIP directly.')}</p>
<div class="grid">${Object.entries(latest.maps).map(([id,a])=>`<div class="entry"><strong>${t(...(labels[id]||[id,id]))}</strong><small>${mb(a)}</small>${copy(a,true)}<a class="btn" href="${url(a)}" download>${t('下载','Download')}</a></div>`).join('')}</div></section>
<footer>${t('请将下载文件的 SHA-256 与清单核对。','Verify downloaded files against SHA256SUMS.')}${supportLinks.map(({id,href,zh,en})=>'<a class="support" rel="noreferrer" href="'+href+'">'+(id==='afdian'?'<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="'+bolt+'"/></svg>':'')+t(zh,en)+'</a>').join('')}<a href="${github}">GitHub Releases ↗</a></footer></main>
<script>
const lang=document.getElementById('lang')
lang.onclick=()=>document.documentElement.lang=document.documentElement.lang==='en'?'zh-CN':'en'
for(const b of document.querySelectorAll('[data-copy]')){
 const original=b.innerHTML
 b.onclick=async()=>{
  try{await navigator.clipboard.writeText(b.dataset.copy)}
  catch{
   const a=document.createElement('textarea');a.value=b.dataset.copy;document.body.append(a);a.select()
   const ok=document.execCommand('copy');a.remove();if(!ok){window.prompt('SHA-256',b.dataset.copy);return}
  }
  b.classList.add('ok');b.textContent=document.documentElement.lang==='en'?'Copied':'已复制'
  clearTimeout(b.timer);b.timer=setTimeout(()=>{b.innerHTML=original;b.classList.remove('ok')},1500)
 }
}
</script></html>`
}
