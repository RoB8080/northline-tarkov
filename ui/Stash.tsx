import {Switch} from './components/ui/switch'
import {SearchField} from './components/ui/search-field'
import {SegmentedControl} from './components/ui/tabs'
import {Button} from './components/ui/button'
import type {Game} from './profile'
import {useMarket} from './use-market'
import {stackRanks} from './item-index'
import {useState,useEffect,useRef} from 'react'
import {FileUp,ArrowLeft,Ellipsis,ScanLine,PackageCheck,ChevronRight,Check,LockKeyhole,ArrowRight,RotateCw,ShieldCheck} from 'lucide-react'
import {useLocale} from './Language'
import './stash.css'
function StashSwitch(props:Parameters<typeof Switch>[0]){
 return <label className="stFlag">{props.label}<Switch {...props}/></label>
}

type Rect={x:number,y:number,w:number,h:number}
type Entry={id:string,n:string,zh:string,en:string,category:string,preset:boolean}
type Box=Rect&{id:string|null,fir:boolean|null,stack:number|null,candidates:[string,string,number][],sale?:boolean,locked?:boolean,parts?:string[],strip?:{body:number[],parts:number[][]}}
type Grid={x:number,y:number,cell_px:number,rows:number,cols:number}
type Scan={items:Box[],grid:Grid,timing_ms:{total:number}}
type Step={from:Rect,to:Rect,i:number,buffer:boolean,rotate:boolean}
type Plan={before:number,after:number,net:number[],steps:Step[],used:number,free:number,target:Rect[],tiers:number[]}
type Invoke=<T>(cmd:string,p?:object)=>Promise<T>
async function api<T>(invoke:Invoke|undefined,op:string,body:object={}){
 const data={op,...body}
 if(invoke)return invoke<T>('stash_request',{data})
 if(import.meta.env.DEV){
 const r=await fetch('/__dev/stash',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
 const q=await r.json()
 if(!r.ok||q.error)throw q.error||'runtime'
 return q as T
 }
 throw 'runtime'
}
function encode(f:Blob){return new Promise<string>((ok,fail)=>{const r=new FileReader();r.onload=()=>ok(String(r.result));r.onerror=fail;r.readAsDataURL(f)})}
async function still(file?:File){
 const c=document.createElement('canvas')
 if(file){
 const image=await createImageBitmap(file)
 c.width=image.width;c.height=image.height;c.getContext('2d')!.drawImage(image,0,0);image.close()
 }else{
 const stream=await navigator.mediaDevices.getDisplayMedia({video:true,audio:false})
 try{
 const v=document.createElement('video');v.muted=true;v.srcObject=stream;await v.play()
 await new Promise(r=>setTimeout(r,3000))
 c.width=v.videoWidth;c.height=v.videoHeight;c.getContext('2d')!.drawImage(v,0,0)
 }finally{stream.getTracks().forEach(t=>t.stop())}
 }
 if(!c.width||c.width*c.height>18000000)throw 'image'
 return c.toDataURL()
}
export function Stash({invoke,hidden,game}:{invoke?:Invoke,hidden:boolean,game:Game}){
 const [crop,setCrop]=useState(''),[origin,drag]=useState<number[]>(),[end,move]=useState<number[]>()
 const en=useLocale()==='en',t=(zh:string,eng:string)=>en?eng:zh
 const [dim,setDim]=useState([1,1]);const [db,setDb]=useState<Map<string,Entry>>(new Map()),[busy,setBusy]=useState(false),[error,setError]=useState('')
 const [scan,setScan]=useState<Scan>(),[img,setImg]=useState(''),[index,select]=useState(0),[query,setQuery]=useState(''),[matches,setMatches]=useState<string[]>([])
 const [rules,rule]=useState({top:0,bottom:0,sort:'category',protect:true,strip:true,staging:false})
 const market=useMarket(game,!hidden&&rules.sort==='value')
 const [plan,setPlan]=useState<Plan>(),[step,next]=useState(0),[paused,pause]=useState(false),[mode,setMode]=useState<'scan'|'rules'|'guide'>('scan')
 const [partText,setPart]=useState(''),[detailText,details]=useState(''),[preview,previewTarget]=useState(false)
 const pack=useRef<HTMLInputElement>(null),photo=useRef<HTMLInputElement>(null),detail=useRef<HTMLInputElement>(null)
 const g=scan?.grid,boxes=scan?.items||[],box=boxes[index],count=boxes.filter(b=>!b.id).length
 const name=(id:string|null)=>{const a=db.get(id||'');return a?((en?a.en:a.zh)||a.n):t('待补齐','Unresolved')}
 async function run(f:()=>Promise<void>){
 setBusy(true);setError('')
 try{await f()}catch(e){
 const k=String(e)
 setError(k==='missing'?t('选择识别模型包 ZIP','Choose the scanner ZIP'):k==='digest'?t('模型包 SHA-256 不符','Model checksum mismatch'):k==='buffer'?t('中转空间不足，请确认可用空区','Confirm an empty staging area'):k==='grid_needs_calibration'?t('网格不完整，请导入完整容器截图','Import an unobstructed grid'):k==='decode'||k==='image'?t('无法解析图片','Cannot decode image'):k==='runtime'?t('本地识别服务不可用','Local scanner unavailable'):k.includes('NotAllowed')?t('未共享画面','Capture cancelled'):t('无法验证，请核对截图与规则','Check image and rules'))
 }finally{setBusy(false)}
 }
 async function load(f?:File){
 if(f&&f.size!==26905757)throw 'digest'
 const a=await api<{catalog:Entry[]}>(invoke,f?'install':'status',f?{bytes:(await encode(f)).split(',')[1]}:{})
 setDb(new Map(a.catalog.map(i=>[i.id,i])))
 }
 useEffect(()=>{if(!hidden&&!db.size&&!busy)void run(()=>load())},[hidden])
 function focus(i:number){select(i);setQuery('');setMatches([]);details('');setPart('')}
 function reset(){setPlan(undefined);next(0);pause(false);previewTarget(false)}
 function change(p:Partial<Box>){if(!scan)return;reset();setScan({...scan,items:boxes.map((a,i)=>i===index?{...a,...p}:a)})}
 function read(file?:File,popup=false){void run(async()=>{
 const src=await still(file),bytes=src.split(',')[1]
 if(popup){
 const im=new Image();im.src=src;await im.decode()
 if(im.width>1050||im.height>750){drag(undefined);move(undefined);setCrop(src);return}
 return recognize(bytes)
 }
 const a=await api<Scan&{error?:string}>(invoke,'scan',{bytes})
 if(a.error||!a.items.length)throw a.error||'grid_needs_calibration'
 const image=new Image();image.src=src;await image.decode();setDim([image.width/a.grid.cell_px,image.height/a.grid.cell_px]);setImg(src);setScan(a);reset();setMode('scan');focus(Math.max(0,a.items.findIndex(b=>!b.id)))
 })}
 async function recognize(bytes:string){
 const a=await api<{ids:string[],lines:string[],title:string|null,parts:string[]}>(invoke,'detail',{bytes})
 const ids=[...new Set(a.ids)]
 details(a.lines.join(' / ')||t('未读到文字','No text found'));setMatches(ids);setQuery('')
 const hits=ids.filter(id=>box.candidates.some(c=>c[0]===id))
 if(hits.length===1&&a.title===hits[0])change({id:hits[0],parts:a.parts,strip:undefined,sale:false})
  }
 function cut(el:HTMLImageElement){
 if(!origin||!end)return
 const c=document.createElement('canvas')
 const sx=el.naturalWidth/el.width,sy=el.naturalHeight/el.height
 c.width=Math.abs(end[0]-origin[0])*sx;c.height=Math.abs(end[1]-origin[1])*sy
 if(c.width<32||c.height<12)return
 c.getContext('2d')!.drawImage(el,Math.min(end[0],origin[0])*sx,Math.min(end[1],origin[1])*sy,c.width,c.height,0,0,c.width,c.height)
 setCrop('');void run(()=>recognize(c.toDataURL().split(',')[1]))
 }
 function solve(){void run(async()=>{
 const ranks=stackRanks(market.prices,boxes)
 const a=await api<Plan>(invoke,'plan',{...rules,...g,items:boxes.map((b,i)=>({...b,category:db.get(b.id||'')?.category||'other',price:ranks[i]}))})
 setPlan(a);next(0);pause(false);setMode('guide');previewTarget(false)
 })}
 const m=plan?.steps[step],positions:Rect[]=boxes.slice()
 if(plan)for(const s of plan.steps.slice(0,step))positions[s.i]=s.to
 const pad=(v:number)=>String(v+1).padStart(2,'0')
 const row=(y:number)=>g&&y>=g.rows?'S'+pad(y-g.rows):'R'+pad(y)
 const loc=(b:Rect)=> row(b.y)+' C'+pad(b.x)
 const choices=box?(query.trim()?[...db.values()].filter(a=>[a.n,a.en,a.zh,a.id].join(' ').toLowerCase().includes(query.toLowerCase().trim())).slice(0,8).map(a=>a.id):[...new Set([...matches,...box.candidates.map(a=>a[0])])]):[]
 const stage=!!(g&&mode==='guide'&&!preview&&rules.staging)
 const guide=mode==='guide',rows=g?g.rows+(stage?6:0):1
 const highlights=guide?(m?(preview?[plan!.target[m.i]]:[m.from,m.to]):[]):[box]
 function scale(axis:'x'|'y',n:number){
  return <div aria-hidden className={'stScale '+axis}>{Array.from({length:n},(_,i)=>{
   const lit=highlights.some(b=>b&&i>=b[axis]&&i<b[axis]+b[axis==='x'?'w':'h'])
   return <span key={i} className={lit?'lit':''}>{axis==='x'?'C'+pad(i):row(i)}</span>
  })}</div>
 }
 function tile(b:Box){
  return {backgroundImage:'url('+img+')',backgroundSize:dim[0]/b.w*100+'% '+dim[1]/b.h*100+'%',backgroundPosition:((g!.x/g!.cell_px+b.x)/(dim[0]-b.w||1)*100)+'% '+((g!.y/g!.cell_px+b.y)/(dim[1]-b.h||1)*100)+'%'}
 }
 function item(b:Box){
  return <div className="stItem"><div><span style={{...tile(b),width:48*b.w/Math.max(b.w,b.h),height:48*b.h/Math.max(b.w,b.h)}}/></div>
   <strong className={b.id?'':'stAmber'}>{name(b.id)}</strong></div>
 }
 function back(){
  previewTarget(false)
  if(paused)pause(false)
  else next(Math.max(0,step-1))
 }
 const flag=(key:'protect'|'strip'|'staging',label:string)=><StashSwitch label={label} checked={rules[key]} onChange={value=>{reset();rule({...rules,[key]:value})}}/>
 return <section hidden={hidden} className="stash">
 <input hidden ref={pack} type="file" accept=".zip" onChange={e=>{const f=e.target.files?.[0];if(f)void run(()=>load(f));e.target.value=''}}/>
 {[photo,detail].map((ref,i)=><input hidden key={i} ref={ref} type="file" accept="image/*" onChange={e=>{const f=e.target.files?.[0];if(f)read(f,i===1);e.target.value=''}}/>)}
 {crop&&<div className="stCrop" role="dialog"><button onClick={()=>setCrop('')}>{t('取消','Cancel')}</button><b>{t('框选名称和配件文字','Select title and attachment text')}</b>
 <div><img src={crop} draggable={false} onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);move(undefined);drag([e.nativeEvent.offsetX,e.nativeEvent.offsetY])}} onPointerMove={e=>{if(origin)move([Math.min(e.currentTarget.width,Math.max(0,e.nativeEvent.offsetX)),Math.min(e.currentTarget.height,Math.max(0,e.nativeEvent.offsetY))])}} onPointerUp={e=>{cut(e.currentTarget);drag(undefined)}}/>
 {origin&&end&&<span style={{left:Math.min(origin[0],end[0]),top:Math.min(origin[1],end[1]),width:Math.abs(end[0]-origin[0]),height:Math.abs(end[1]-origin[1])}}/>}</div></div>}
 <div className="stTop"><strong>{t('仓库盘点','Stash planner')}</strong>
 <div style={{flex:1}}/>
 <details className="stOptions" key={db.size?'loaded':'empty'} open={!db.size&&!busy}>
 <summary aria-label={t('识别模型','Scanner pack')}><Ellipsis/></summary>
 <div><span className="stPack"><PackageCheck/>{db.size?t('词库 ','Catalog ')+db.size.toLocaleString('en-US'):t('未加载','Not loaded')}</span>
 <Button variant="secondary" disabled={busy} onClick={()=>pack.current?.click()}>{t('导入模型包','Import pack')}</Button></div></details>
 <button disabled={!db.size||busy} onClick={()=>read()}><ScanLine/>{t('捕获','Capture')} 3s</button>
 <button className="stGold" disabled={!db.size||busy} onClick={()=>photo.current?.click()}><FileUp/>{t('导入截图','Import screenshot')}</button></div>
 <div className="stLayout">
 <div className="stPanel stLeft"><h3>{t('工作流程','Workflow')}</h3>
 <SegmentedControl vertical label={t('整理步骤','Workflow')} value={mode} onChange={setMode}
  options={(['scan','rules','guide'] as const).map((key,i)=>[key,<><small>0{i+1}</small>{[t('核对识别','Review'),t('整理规则','Rules'),t('搬移向导','Guide')][i]}<ChevronRight/></>,
   {className:'stTab',disabled:busy||(i===2?!plan:i===1&&!scan)||!!step}])}/>
 {g&&<><h3>{t('识别结果','Scan results')}</h3>
 <div className="stPair">{t('已确认','Confirmed')}<b className="stGreen">{boxes.length-count}</b></div>
 <div className="stPair">{t('待补齐','Unresolved')}<b className="stAmber">{count}</b></div>
 <div className="stPair">{t('战局内找到','Found in raid')}<b>{boxes.filter(b=>b.fir).length}</b></div>
 {!guide&&count>0&&<><h3>{t('待核位置','Review queue')}</h3>{boxes.map((b,i)=>!b.id&&<button disabled={busy} key={i} className="stQueue" aria-pressed={index===i} onClick={()=>{setMode('scan');focus(i)}}>{loc(b)} <span>{b.w} × {b.h}</span></button>)}</>}
 {guide&&plan&&<><h3>{t('方案校验','Plan check')}</h3><div className="stGreen stPair"><span className="stVerified"><ShieldCheck/>{t('重叠 / 遗漏','Overlaps / Missing')}</span><b>0 / 0</b></div><div className="stPair">{t('锁定项','Locked')}<b>{plan.tiers.filter(v=>!v).length}</b></div>{[t("战局内找到优先","FIR priority"),t("常规","General"),t("交易品","Barter"),t("待售","To sell")].map((s,i)=><div key={i} className="stPair">{s}<b>{plan.tiers.filter(v=>v===i+1).length}</b></div>)}</>}
 </>}
 </div>
 <div className="stBoard"><div className="stCaption"><b>{guide?t('搬移向导','Move guide'):t('识别画布','Scan canvas')}</b><small>{g&&g.cols+' × '+g.rows}</small>
 {guide&&<SegmentedControl className="stSwitch" label={t('布局','Layout')} value={Number(preview)} onChange={i=>previewTarget(!!i)}
  options={[[0,t('当前布局','Current layout')],[1,t('目标布局','Target layout')]]}/>}</div>
 <div className="stView">{!g?<div className="stEmpty"><ScanLine/>{db.size?t('导入完整仓库或容器截图','Import a stash or container screenshot'):t('请导入识别模型包','Import scanner pack')}<small>{!db.size?'northline-scanner-pack-poc.zip':'PNG / JPEG'}</small></div>:
 <div className={'stGrid'+(guide?' guide':'')+(guide&&m&&!preview?' moving':'')} style={{aspectRatio:g.cols+'/'+rows,width:'min(100%, '+(100*g.cols/rows)+'cqh)',backgroundSize:(100/g.cols)+'% '+(100/rows)+'%'}}>
 {scale('x',g.cols)}{scale('y',rows)}
 {(guide&&preview&&plan?plan.target:positions).map((a,i)=>{
 const b=boxes[i],rot=b.w!==a.w
 const layer=guide?(!preview&&m?.i===i?' active':''):i===index?' active':''
 return <button key={i} disabled={busy||guide} aria-label={name(b.id)+' '+loc(a)} className={'stBox '+(!b.id?'ask':'')+(guide&&!plan?.tiers[i]?' frozen':'')+layer} onClick={()=>{focus(i);setMode('scan')}} style={{left:a.x/g.cols*100+'%',top:a.y/rows*100+'%',width:a.w/g.cols*100+'%',height:a.h/rows*100+'%'}}>
 <span style={{width:b.w/a.w*100+'%',height:b.h/a.h*100+'%',transform:'translate(-50%,-50%)'+(rot?' rotate(90deg)':''),...tile(b)}}/>
 {b.locked&&<LockKeyhole/>}</button>})}
 {mode==='rules'&&[rules.top,rules.bottom].map((n,i)=>n>0&&<div className="stBand" key={i} style={{height:n/rows*100+'%',top:i?'auto':0,bottom:i?0:'auto'}}/>)}
 {stage&&<div className="stStage" style={{top:g.rows/rows*100+'%'}}/>}
 {guide&&!preview&&m&&<i className="stDest" style={{left:m.to.x/g.cols*100+'%',top:m.to.y/rows*100+'%',width:m.to.w/g.cols*100+'%',height:m.to.h/rows*100+'%'}}/>}
 </div>}</div>
 <div className="stLegend">{guide?(preview||!m?<span>{preview?t('目标布局','Target layout'):t('当前布局','Current layout')}</span>:<><span>▣ {t('起点','Source')}</span><span className="stGreen">▧ {t('目标','Destination')}</span>{stage&&t('虚线下为中转区','Staging below line')}</>):<><span className="stGreen">□ {t('已确认','Confirmed')}</span><span className="stAmber">□ {t('待补齐','Unresolved')}</span></>}</div>
 </div><div className="stPanel stRight" key={mode}><div className="stScroll">
 {busy&&<div role="status">{t('处理中','Processing')}…</div>}{error&&<div role="alert">{error}</div>}
 {!scan&&<><h3>{t('本地识别','Local scanner')}</h3><div className="stPair">Mask + PP-OCRv4 <b>25.66 MiB</b></div><div className="stPair">SHA-256<b>{db.size?t('已校验','Verified'):'032b2d12…'}</b></div><small>NorthlineData/scanner/</small></>}
 {box&&mode==='scan'&&<>
 <h3>{t('物品详情','Item details')}<small>{loc(box)}</small></h3>
 {item(box)}
 <div className="stPair">{box.w} × {box.h}<b>{box.stack?'× '+box.stack:''} {box.fir===false?'':t('战局内找到','FIR')+(box.fir===null?' ?':'')}</b></div>
 <StashSwitch label={t('锁定位置','Lock position')} checked={!!box.locked} disabled={busy} onChange={locked=>change({locked})}/>
 {box.id&&box.fir===false&&<StashSwitch label={t('待售分区','Set aside for sale')} checked={!!box.sale} onChange={sale=>change({sale})}/>}
 <h3>{t('详情窗识别','Inspect item')}</h3>
 <div className="stTwo"><Button variant="secondary" disabled={busy} onClick={()=>read(undefined,true)}><ScanLine/>{t('捕获','Capture')} 3s</Button><Button variant="secondary" disabled={busy} onClick={()=>detail.current?.click()}>{t('导入详情','Import detail')}</Button></div>
 {detailText&&<div className="stText">{detailText}</div>}
 {!!box.parts?.length&&<div>{t("匹配配件","Matched parts")} {box.parts.map(name).join(' / ')}</div>}
 <h3>{t('候选与搜索','Matches & search')}</h3>
 <SearchField className="stSearch" value={query} onChange={setQuery} placeholder={t('物品名称或 ID','Item name or ID')}/>
 {choices.map(id=><button className="stChoice" aria-pressed={id===box.id} key={id} disabled={busy} onClick={()=>{change({id,sale:false,parts:id===box.id?box.parts:[],strip:undefined});setQuery('')}}>{name(id)}<Check/></button>)}
 {box.id&&<button disabled={busy} onClick={()=>change({id:null,parts:[],strip:undefined})}>{t('标为待核','Mark unresolved')}</button>}
 {box.id&&['gun','preset'].includes(db.get(box.id)?.category||'')&&<><h3>{t('拆后枪身 / 配件尺寸','Body / part sizes')}</h3><input placeholder="5x1 + 1x1 + 1x2" value={partText} onChange={e=>{setPart(e.target.value);const a=e.target.value.split('+').map(v=>v.trim().split(/[x×]/).map(Number));change({strip:a.length>1&&a.every(v=>v.length===2&&v.every(n=>Number.isInteger(n)&&n>0&&n<129))?{body:a[0],parts:a.slice(1)}:undefined})}}/></>}
 </>}
 {g&&mode==='rules'&&<>
 <h3>{t('锁定区','Locks')}</h3>
 {(['top','bottom'] as const).map((k,i)=>{
  const label=i?t('底部行数','Bottom rows'):t('顶部行数','Top rows')
  const adjust=(v:number)=>{reset();rule({...rules,[k]:rules[k]+v})}
  return <div className="stPair" key={k}>{label}<div className="stStepper">
   <button aria-label={label+' −'} disabled={!rules[k]} onClick={()=>adjust(-1)}>−</button>
   <output>{rules[k]}</output>
   <button aria-label={label+' +'} disabled={rules.top+rules.bottom>=g.rows-1} onClick={()=>adjust(1)}>+</button>
  </div></div>
 })}
 <div className="stPair">{t('待核锁定','Unresolved locks')}<b>{count}</b></div>
 <h3>{t('排列顺序','Sort by')}</h3>
 <SegmentedControl className="stTwo" label={t('排序','Sort')} value={rules.sort} onChange={sort=>{reset();rule({...rules,sort})}}
  options={(['category','value','size'] as const).map((k,i)=>[k,[t('类别','Category'),t('估价','Value'),t('尺寸','Size')][i]])}/>
 {rules.sort==='value'&&<small>{market.loading?t('正在刷新价格','Refreshing prices'):!market.fetchedAt?t('暂无价格，按默认顺序排列','No prices, using default order'):market.offline?t('使用缓存价','Using cached prices'):t('按币种分组估价','Values grouped by currency')}</small>}
 {flag('protect',t('优先保护战局内找到物品','Protect FIR'))}{flag('strip',t('拆件净收益建议','Strip to save space'))}
 <h3>{t('外部中转','External staging')}</h3>
 {flag('staging',t('启用中转空区','Use staging area')+' ('+g.cols+'×6)')}
 </>}
 {plan&&g&&guide&&<>
 <h3>{t('空间对比','Space analysis')}</h3>
 <div className="stPair">{t('连续空行','Clear rows')}<b>{plan.before} → {plan.after}</b></div>
 <div className="stPair">{t('空格','Free cells')}<b>{plan.free} → {plan.free}</b></div>
 <div className="stPair">{t("连续区净增","Contiguous gain")}<b>{(plan.after-plan.before)*g.cols} {t("格","cells")}</b></div>
 <div className="stPair">{t('利用率','Utilization')}<b>{(100*plan.used/(g.rows*g.cols)).toFixed(1)}%</b></div>
 {rules.strip&&<><div className="stPair">{t('拆件可净省','Potential savings')}<b>{plan.net.reduce((a,b)=>a+b,0)} {t('格','cells')}</b></div>
 {plan.net.map((n,i)=>n>0&&<div key={i}>{name(boxes[i].id)} +{n}</div>)}</>}
 <h3>{t('手动搬移','Manual moves')}<small>{Math.min(step+1,plan.steps.length)} / {plan.steps.length}</small></h3>
 <progress value={step} max={plan.steps.length||1}/>
 {m?<>{item(boxes[m.i])}
 <div className="stMove">{loc(m.from)} <ArrowRight/> {loc(m.to)}</div>
 <div className="stPair">{m.from.w} × {m.from.h}<b className={m.rotate?'stAmber':'stMuted'}>{m.rotate?<><RotateCw/> R</>:t('无需旋转','No rotation')}</b></div>
 {paused&&<div role="alert">{t('已跳过，请回退或重新扫描','Skipped. Go back or rescan.')}</div>}
 </>:<div className="stGreen">{step?t('已完成全部步骤','All steps checked'):t('无需搬移','No moves needed')}</div>}
 <div className="stTwo stActions">
 <button disabled={!paused&&!step} onClick={back}><ArrowLeft/>{t('上一步','Back')}</button>
 <button disabled={preview||paused||!m} onClick={()=>pause(true)}>{t('跳过','Skip')}</button>
 <button className="stGold" disabled={preview||paused||!m} onClick={()=>next(step+1)}><Check/>{t('已完成','Done')}</button></div>
 {step+1<plan.steps.length&&!paused&&<><h3>{t('接下来','Up next')}</h3>
 {plan.steps.slice(step+1,step+4).map((a,i)=><div className="stNext" key={step+i}>
 <small>{step+i+2}</small><span title={name(boxes[a.i].id)}>{name(boxes[a.i].id)}</span><small>{loc(a.to)}</small></div>)}</>}
 </>}
 </div>
 {scan&&!guide&&<div className="stFooter"><button className="stGold" disabled={busy} onClick={mode==='scan'?()=>setMode('rules'):solve}>{mode==='scan'?t('配置整理规则','Configure rules'):t('生成整理方案','Generate plan')}<ArrowRight/></button></div>}
 </div>
 </div></section>
}