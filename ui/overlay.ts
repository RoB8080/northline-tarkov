import {paintRaid,paintVehicle} from './raid-paint'
import {locale,uiText} from './i18n'
import {spotKey,type RaidMarks} from './raid-marks'
import {across,levelTag,shorten,type Emphasis} from './marker-level'
import {bossPortrait} from './boss-icons'
import {pixelRatio} from './performance.ts'
import {hitGrid,measure,winterIcon} from './overlay-cache'
import {markerAtlas,stamp} from './marker-atlas'
import {projectLoot} from './loot-projection'
import {clusterTasks,taskFootprint,type TaskProjection,type TaskSource} from './task-clusters'
import {estimate,left,type Layer} from './btr'
import {formatTime} from './raid-clock'
import type {LootLevels} from './loot-levels'
import type {LootMotion,Chip} from './loot-motion'
import {iconSize,documentBadge} from './icon-layout'
import {documentTile} from './document-icons'
import {mapSprite} from './sprites'
import type {Badge} from './extracts'
import {beacon} from './model'
import {groups,type Match,type Cluster,type Needs} from './loot'
import type {Actor} from './types'
import type {board} from './scene'

type Anchor=TaskSource&import('./zones').Target&{local?:boolean;preview?:boolean;priority?:boolean;total?:number;tint?:string;uid?:string;bid?:number;highlighted?:boolean;floor_label?:string;icon?:string;matched?:number;mixed?:boolean;y?:number|null;station?:number;badge?:Badge;x:number;z:number;floor?:number;type:string;label:string;title:string}
export type Hit={ghost?:boolean;tag?:string;sx:number;sy:number;w:number;h:number;anchor?:Anchor;group?:Cluster;alpha?:number}
export type Exclusion={left:number;right:number;top:number;bottom:number}
type Engine=ReturnType<typeof board>
// Choose the nearest free vertical slot before displacing a label a full row.
const labelOffsets=[0,...Array.from({length:16},(_,i)=>[-6*(i+1),6*(i+1)]).flat()]
const padX=7,padY=4,gap=5
const iconHalf=iconSize/2+padX,chipHalf=iconSize/2+padY
const countWidth=(count:number)=>6+6*('×'+count).length
const countFont='bold 12px monospace'
// Use the exact same extents for collision checks, hit testing and painting.
// Round outwards to whole CSS pixels so a 1px border never steals text space.
function badgeWidths(ctx:CanvasRenderingContext2D){
 const widths=new Map<number,number>()
 return (count:number)=>{
  if(count<=1)return iconSize/2+2
  const cached=widths.get(count)
  if(cached!==undefined)return cached
  const text=measure(ctx,'×'+count)
  const width=Math.ceil((gap+Math.max(text.width,text.actualBoundingBoxRight))/2)+iconHalf
  widths.set(count,width)
  return width
 }
}
export function describe(hit:Hit,required:Needs,en=false){
 const c=hit.group
 if(hit.anchor?.members)return hit.anchor.title+'\n'+(en?'Locations ':'点位数 ')+hit.anchor.members.length
 if(!c)return hit.anchor?.title||''
 const pins=new Map<string,string>()
 const names=new Map<string,number>(),items=new Map<string,string>()
 for(const p of c.points){
  names.set(p.name,(names.get(p.name)||0)+p.count)
  for(const i of p.pinned)pins.set(i.itemId,i.name)
  for(const i of p.items)items.set(i.itemId,i.name)
 }
 const title=c.points.length===1?c.points[0].name:groups[c.group]
 const label=([id,n]:[string,string])=>n+(required.has(id)?required.get(id)?' [FIR]':' [任务]':'')
 const first=!pins.size?'':c.group!=='loose'?(en?'\nWiki container':'\nWiki 容器'):(en?'\nPinned  ':'\n已钉选  ')+[...pins].map(label).join(en?', ':'、')
 const list=c.group==='loose'?[...items].filter(([id])=>!pins.has(id)).sort(([a],[b])=>Number(required.has(b))-Number(required.has(a))).map(label):
  [...names].map(([n,count])=>n+' ×'+count)
 const limit=c.points.length===1?list.length:8
 return title+(c.count>1?' ×'+c.count:'')+first+
  (list.length&&(c.group==='loose'||names.size>1)?'\n'+list.slice(0,limit).join('、')+(list.length>limit?' 等 '+list.length+' 种':''):'')
}

export function paint(ctx:CanvasRenderingContext2D,engine:Engine,anchors:Anchor[],loot:Match[],player:Actor|null,mode:string,floor:number,radius:number,blocks:Exclusion[],motion:LootMotion,t:number,reduce:boolean,levels:LootLevels,range:number,btr?:Layer,mini=false,winter=false,cuts?:ReadonlyMap<number,number>,fx?:Emphasis,marks?:RaidMarks){
 const {size:{x:width,y:height},project}=engine
 const ratio=pixelRatio(devicePixelRatio,mini),canvas=ctx.canvas
 if(canvas.width!==Math.round(width*ratio)||canvas.height!==Math.round(height*ratio)){
  canvas.width=Math.round(width*ratio);canvas.height=Math.round(height*ratio)
 }
 ctx.setTransform(ratio,0,0,ratio,0,0)
 const leaders:number[][]=[]
 ctx.textBaseline='middle';ctx.textAlign='center'
 ctx.font='bold 12px "Microsoft YaHei UI",sans-serif'
 const {hits,add,nearby}=hitGrid<Hit>(),rings:Hit[]=[]
 function ramp(t:number){
  return t<=0?0:t>=1?1:t*t*(3-2*t)
 }
 const actor=player?project(player.x,player.h,player.z):null
 // Keep the marker legible at radar scale, even on pale roofs and quest rings.
 const ahead=mini&&player?project(player.x+Math.sin(player.yaw??0),player.h,player.z+Math.cos(player.yaw??0)):null
 function crowded(sx:number,sy:number,w:number,h:number){
  if(sx<w||sy<h||sx>width-w||sy>height-h)return true
  for(const b of blocks)if(sx+w>b.left-3&&sx-w<b.right+3&&sy+h>b.top-3&&sy-h<b.bottom+3)return true
  if(actor&&Math.abs(sx-actor[0])<w+14&&Math.abs(sy-actor[1])<h+14)return true
  return nearby(sx,sy,w+2,h+12).some(t=>(t.alpha??1)>.5&&Math.abs(t.sx-sx)<w+t.w+2&&Math.abs(t.sy-sy)<h+t.h+(t.anchor?.uid?12:2))
 }
 const projected:TaskProjection<Anchor>[]=[]
 const groups=new Map<Anchor,{rows:TaskProjection<Anchor>[];priority:boolean}>()
 for(const a of anchors)if(a.goal){
  const level=a.goal.floor
  const marker=beacon(level,range,engine.surfaceY(level,a.x,a.z,a.y??undefined)+.04)
  const [sx,sy]=project(a.x,marker.tip,a.z),[bx,by]=project(a.x,marker.base,a.z)
  const row={sx,sy,bx,by,point:a.goal,anchor:a}
  if(sx>=0&&sy>=0&&sx<=width&&sy<=height)projected.push(row)
  else groups.set(a,{rows:[row],priority:!!a.priority})
 }
 for(const g of clusterTasks(projected,cuts,mode==='A'?floor:undefined))groups.set(g.rows[0].anchor,g)
 // Reserve task and exit boxes before allocating space for loot.
 function place(a:Anchor){
  const task=a.type==='task'||a.type==='highlight'
  const group=groups.get(a),rows=group?.rows
  if(task&&!rows)return
  const cluster=rows&&rows.length>1?taskFootprint(rows.length):null
  if(cluster&&rows)a={...a,members:rows.map(r=>r.point),priority:group?.priority}
  // Keep every original world ring interactive, even if its label is displaced.
  if(rows)for(const {bx:sx,by:sy} of rows){
   if(sx>=0&&sy>=0&&sx<=width&&sy<=height)rings.push({sx,sy,w:11,h:11,anchor:a})
  }
  const [x,y]=rows?[rows[0].sx,rows[0].sy]:project(a.x,a.station&&engine.native?engine.native.height(a.x,a.z)+.55:(a.type==='transit'||a.type==='seasonal'||a.type==='lock')&&a.y!=null?a.y:engine.surfaceY(a.floor??1,a.x,a.z,a.y??undefined)+.4,a.z)
  if(x<0||x>width||y<0||y>height)return
  if(task&&!cluster)a={...a,label:shorten(a.label,s=>measure(ctx,s).width+(a.preview?16:0))}
  const badge=a.type==='seasonal'&&documentBadge(a.matched)
  const w=cluster?cluster.w:a.type==='spawn-boss'?15:a.type==='seasonal'?(badge?badge.x+badge.w:iconSize/2+2):a.station?(btr?.sight?38:14):a.badge||a.type==='transit'?15:a.label?Math.ceil(measure(ctx,a.label).width/2)+padX+(a.preview?8:0):12
  const h=cluster?cluster.h:task?11:a.type==='spawn-boss'?15:a.type==='seasonal'?12:a.type==='site'?10:a.badge||a.type==='transit'?15:12
  const stopOffset=a.station&&btr?.sight?.stop===a.station&&range<180?Math.min(88,3200/range):0
  const sx=Math.round(x+stopOffset),sy=Math.round(y)-(task?h:0)
  if(stopOffset)leaders.push([sx,sy,sy,x])
  // Floor signs often share a small room with an exit. Keep the exit fixed
  // and give the sign the same vertical escape slots as other POIs.
  const floorSign=a.type==='site'&&a.local
  for(const dy of task?labelOffsets:a.type==='seasonal'?(a.mixed&&loot.length?[34,-34,62,-62,90,-90,0]:[0,26,-26,52,-52,78,-78,104,-104]):(floorSign||a.type==='extract'||a.type==='transit')?[0,-33,33,-66,66]:[0]){
   if(task&&(sy+dy<h||sy+dy>height-h))continue
   if(!a.station&&crowded(sx,sy+dy,w,h))continue
   if(task&&dy)leaders.push([sx,sy+h,sy+dy+(dy<0?h:-h)])
   if(dy&&(floorSign||a.badge||a.station||a.type==='seasonal'||a.type==='transit')){
    leaders.push([sx,sy,sy+dy])
   }
   // Keep surveyed pins in place. A neutral leader identifies a road snap,
   // never a drivable extension of the patrol route.
   if(a.station&&btr&&!engine.native){
    const leg=btr.roads.find(l=>l.from===a.station||l.to===a.station)
    const node=leg&&(leg.from===a.station?leg.path[0]:leg.path.at(-1))
    if(node&&Math.hypot(node[0]-a.x,node[1]-a.z)>3){
     const [u,v]=project(node[0],engine.surfaceY(1,node[0],node[1])+.28,node[1])
     if(Number.isFinite(u+v))leaders.push([sx,sy,v,u])
    }
   }
   add({sx,sy:sy+dy,w,h,anchor:a});break
  }
 }
 if(btr)for(const stop of btr.data.stops){

  place({...stop,station:stop.id,floor:1,type:'btr',label:'',title:uiText(stop.name)+(btr.data.reserved?(locale()==='en'?' / Reserved':' / 预留'):locale()==='en'?' / Right-click to calibrate BTR':' / 右键校准 BTR')})
 }
 for(const a of anchors)if(a.type==='lock'&&a.highlighted)place(a)
 for(const a of anchors)if(a.type==='task'||a.type==='highlight'||a.type==='extract'||a.type==='transit'||a.type==='seasonal')place(a)
 for(const a of anchors)if((a.type==='lock'&&!a.highlighted)||a.type==='stairs'||a.type.startsWith('spawn-')||a.type==='mine')place(a)
 const start=performance.now()
 const {clusters,level,changed,rebuilt,revision}=levels.select(loot,range,height,"D",floor,player,radius)
 const clusterMs=performance.now()-start
 ctx.save()
 ctx.font=countFont;ctx.textAlign='left'
 const halfWidth=badgeWidths(ctx)
 let points=0
 const visible=projectLoot(engine,clusters)
 const chips:Chip[]=[]
 for(let i=0;i<visible.count;i++){
  const c=clusters[visible.indices[i]],sx=visible.xs[i],sy=visible.ys[i]
  const badge=c.pinned&&c.count>1
  const w=badge?6+countWidth(c.count):halfWidth(c.count),h=badge?15:c.count>1?chipHalf:12
  points+=c.points.length
  // Occlusion affects alpha only. Never snap the anchor to another row,
  // move members across groups, or drop children from an offscreen parent.
  let alpha=Math.min(1,(sx-w)/12,(width-sx-w)/12,(sy-h)/12,(height-sy-h)/12)
  function avoid(dx:number,dy:number){
   alpha=Math.min(alpha,ramp((Math.max(dx,dy)+2)/11))
  }
  if(actor)avoid(Math.abs(sx-actor[0])-w-14,Math.abs(sy-actor[1])-h-14)
  for(const b of blocks){
   if(alpha<=0)break
   avoid(Math.max(b.left-sx,sx-b.right)-w,Math.max(b.top-sy,sy-b.bottom)-h)
  }
  if(alpha>0)for(const m of nearby(sx,sy,w+9,h+9)){
   const dx=Math.abs(sx-m.sx)-w-m.w,dy=Math.abs(sy-m.sy)-h-m.h
   if(dx>=9||dy>=9)continue
   const overlap=ramp((9-Math.max(dx,dy))/10)
   alpha=Math.min(alpha,1-overlap*ramp((m.alpha??1)*2.5))
   if(alpha<=0)break
  }
  const chip={sx:Math.round(sx*ratio)/ratio,sy:Math.round(sy*ratio)/ratio,w,h,group:c,alpha:Math.max(0,alpha)}
  // Keep split/merge destinations even when fully hidden. They cannot
  // occlude a later chip or receive a pointer event.
  chips.push(chip)
  if(alpha>0)add(chip)
 }
 ctx.restore()
 for(const a of anchors)if(a.type==='site'&&(engine.native?.visible(a,cuts)??!a.local))place(a)
 const focus=hits.some(m=>m.anchor?.type==='highlight')
 const source=(h:Hit)=>h.anchor??h.group?.points[0]
 const order=(h:Hit)=>{
  const a=h.anchor
  if(h.ghost)return 0
  return a?.uid?5:a?.badge||a?.station||a?.type==='seasonal'||a?.type==='transit'?4:a?.tint?3:2
 }
 const floors=new Map(engine.sites.map(s=>[s.id,s.levels]))
 for(const h of [...hits,...rings]){
  const p=source(h)
  h.ghost=across(p,cuts,mode==='A'?floor:undefined)
  if(p?.bid&&p.floor)h.tag=floors.get(p.bid)?.find(l=>l.ordinal===p.floor)?.label||levelTag(p.floor)
 }
 const arrows:number[][]=[]
 if(btr?.route&&!mini&&![...cuts?.values()??[]].some(f=>f<0)){
  for(const [[x,y,z],[X,Y,Z]] of engine.patrolArrows()){
   const [a,b]=project(x,y,z),[u,v]=project(X,Y,Z)
   if(u<0||v<0||crowded(a,b,15,15)||Math.hypot(u-a,v-b)<.1)continue
   if(arrows.some(([px,py])=>(px-a)**2+(py-b)**2<112**2))continue
   arrows.push([a,b,Math.atan2(v-b,u-a)])
  }
 }
 const fixed=hits.filter(m=>m.anchor).sort((a,b)=>order(a)-order(b))

 motion.layout(chips,t,reduce||rebuilt,changed)
 const atlas=markerAtlas(ctx,ratio)
 function body(ctx:CanvasRenderingContext2D,{w,h,anchor:a,group:g}:Hit,sx:number,sy:number){
  function icon(tile:HTMLCanvasElement,x:number,y:number,w:number,h:number){
   if(!winter)return ctx.drawImage(tile,x,y,w,h)
   ctx.save();ctx.shadowColor='rgba(12,15,20,0.90)';ctx.shadowBlur=3*ratio
   ctx.drawImage(tile,x,y,w,h);ctx.restore()
  }
  const type=a?.type||g!.group,pin=type==='highlight',site=type==='site'
  if(a?.members){
   const n=a.members.length,bw=taskFootprint(n).width
   icon(mapSprite('needs'),sx-iconSize/2,sy-iconSize/2,iconSize,iconSize)
   ctx.save()
   ctx.font='600 10px monospace';ctx.textAlign='center';ctx.textBaseline='middle'
   ctx.fillStyle='#101418f2'
   ctx.beginPath();ctx.roundRect(sx+5,sy-17,bw,14,3);ctx.fill()
   ctx.fillStyle='#ffda7a'
   ctx.fillText('×'+n,sx+5+bw/2,sy-10)
   if(a.priority||a.preview){
    ctx.font='bold 13px system-ui';ctx.fillStyle='#ffda7a';ctx.shadowColor='#101418';ctx.shadowBlur=3
    ctx.fillText(a.priority?'★':'?',sx-11,sy-12)
   }
   ctx.restore()
   return
  }
  if(type==='mine'){
   ctx.save();ctx.fillStyle='#ff503a';ctx.strokeStyle='#101518';ctx.lineWidth=2
   ctx.beginPath();ctx.arc(sx,sy,4,0,2*Math.PI);ctx.fill();ctx.stroke();ctx.restore();return
  }
  if(type.startsWith('spawn-')){
   ctx.save();ctx.shadowBlur=4;ctx.shadowColor='#111519'
   if(a?.tint){ctx.strokeStyle=a.tint;ctx.lineWidth=2;ctx.beginPath();ctx.arc(sx,sy,13,0,Math.PI*2);ctx.stroke()}
   const portrait=type==='spawn-boss'&&bossPortrait(a?.icon)
   if(portrait){
    ctx.beginPath();ctx.arc(sx,sy,14,0,2*Math.PI);ctx.fillStyle='#fa9073';ctx.fill()
    ctx.strokeStyle='#17191c';ctx.lineWidth=1.5;ctx.stroke()
    ctx.shadowBlur=0;ctx.drawImage(portrait,sx-12,sy-12,24,24)
   }else icon(mapSprite(type==='spawn-scav'||type==='spawn-pmc'?type:'spawn-boss'),sx-11,sy-11,22,22)
   ctx.restore();return
  }
  const exit=type==='seasonal'?documentTile(a?.icon):type==='transit'?mapSprite('transit'):a?.badge&&mapSprite(a.badge)
  if(exit){
   const size=type==='seasonal'?iconSize:30
   icon(exit,sx-size/2,sy-size/2,size,size)
   const badge=a?.type==='seasonal'&&documentBadge(a.matched)
   if(badge){
    const {x,y,w,h,text}=badge
    ctx.save()
    ctx.fillStyle='#101214'
    ctx.beginPath();ctx.roundRect(sx+x,sy+y,w,h,3);ctx.fill()
    ctx.font='bold 10px system-ui';ctx.textAlign='center';ctx.textBaseline='middle'
    ctx.fillStyle='#f2d299';ctx.fillText(text,sx+x+w/2,sy+y+h/2)
    ctx.restore()
   }
   return
  }
  const tile=g?mapSprite(g.needed&&!g.pinned?'needs':g.group):type==='lock'?mapSprite(type):null
  if(tile&&(!g||g.count===1||g.pinned)){
   if(a?.highlighted){
    ctx.save();ctx.beginPath();ctx.arc(sx,sy,13,0,Math.PI*2)
    ctx.fillStyle='#161810dd';ctx.fill();ctx.strokeStyle='#f1ca80';ctx.lineWidth=1.6;ctx.stroke();ctx.restore()
   }
   icon(tile,sx-iconSize/2,sy-iconSize/2,iconSize,iconSize)
   if(g&&g.count>1){
    ctx.save()
    ctx.font='600 10px monospace';ctx.textAlign='center';ctx.textBaseline='middle'
    const text='×'+g.count,bw=countWidth(g.count),x=sx+6,y=sy-15
    ctx.fillStyle='rgba(20,22,24,.92)'
    ctx.beginPath();ctx.roundRect(x,y,bw,13,3);ctx.fill()
    ctx.fillStyle='#F2EFE9';ctx.fillText(text,x+bw/2,y+7)
    ctx.restore()
   }
   return
  }
  const ink=a?.preview?'#5ec2e6':pin?'#181710':g?(g.needed?'#ffcf54':type==='medical'?'#ffac90':type==='loose'?'#c3d4df':'#ecd4a4'):
   type==='extract'?'#b6e092':type==='task'?'#ffce5b':site?'#f2ecdf':'#ecc896'
  ctx.fillStyle=a?.preview?'#0d2029fa':pin?'#ffda7a':site?'#131411ce':g?.needed?'#48391a':'#111510f2'
  if(g){ctx.beginPath();ctx.roundRect(sx-w+.5,sy-h+.5,w*2-1,h*2-1,10);ctx.fill()}
  else ctx.fillRect(sx-w,sy-h,w*2,h*2)
  ctx.strokeStyle=ink
  if(!site){
   const alpha=ctx.globalAlpha
   ctx.globalAlpha=alpha*(g&&!g.needed ? .65 : .92)
   if(g)ctx.stroke()
   else ctx.strokeRect(sx-w+.5,sy-h+.5,w*2-1,h*2-1)
   ctx.globalAlpha=alpha
  }
  ctx.fillStyle=ink
  if(a?.preview){
   ctx.beginPath();ctx.ellipse(sx-w+11,sy,5,3,0,0,Math.PI*2);ctx.stroke()
   ctx.beginPath();ctx.arc(sx-w+11,sy,1.5,0,Math.PI*2);ctx.fill()
  }
  if(a?.label)ctx.fillText(a.label,sx+(a.preview?7:0),sy+.5)
  else if(g&&tile){
   const left=sx-w+padX
   icon(tile,left,sy-iconSize/2,iconSize,iconSize)
   ctx.save();ctx.font=countFont;ctx.textAlign='left'
   ctx.fillText('×'+g.count,left+iconSize+gap,sy+.5)
   ctx.restore()
  }
 }
 // Artwork may arrive asynchronously after the fallback has been cached.
 function drawBody(hit:Hit,hover:boolean,u:number){
  const {anchor:a,group:g,sx,sy,w,h,ghost}=hit
  if(g&&!ghost&&!winter&&g.count===1){
   ctx.drawImage(mapSprite(g.needed&&!g.pinned?'needs':g.group),sx-iconSize/2,sy-iconSize/2,iconSize,iconSize)
   return
  }
  function render(c:CanvasRenderingContext2D){
   if(ghost){
    const scale=.88+(hover ? .10*u : 0)
    c.scale(scale,scale)
    c.globalAlpha*=.45+(hover ? .4*u : 0)
    c.filter='saturate(.35)'
    c.shadowColor='#0e101273';c.shadowBlur=2
   }
   body(c,hit,0,0)
  }
  if(hover&&ghost){
   ctx.save();ctx.translate(sx,sy);render(ctx);ctx.restore()
   return
  }
  const loaded=a?.type==='spawn-boss'?!!bossPortrait(a.icon):a?.type==='seasonal'&&documentTile(a.icon)!==mapSprite('loose')
  const id=g?g.group+'/'+g.count+'/'+Number(g.pinned)+'/'+Number(g.needed):
   [a!.type,a!.badge,a!.icon,loaded,a!.tint,a!.members?.length,a!.priority,a!.preview,a!.matched,a!.highlighted,a!.label].join('/')
  const key=(winter?'w':'s')+(ghost?'g':'n')+w+'/'+h+'/'+id
  stamp(ctx,atlas,key,sx,sy,w+14,h+15,render)
 }
 // Reuse the projected layout on tween-only frames. No DOM measurements,
 // terrain redraw or projection work is required once the camera stops.
 function redraw(now:number){
  let animating=false
  function draw(hit:Hit){
   const {sx,sy,w,h,anchor:a}=hit,p=source(hit)
   const hover=!!fx?.hover&&fx.hover===(a?.goal??a??hit.group)
   const u=hover&&!reduce?Math.min(1,Math.max(0,(now-fx!.since)/120)):1
   if(hover&&u<1)animating=true
   const pulse=fx?.pulse
   const elapsed=pulse&&p?.x===pulse.x&&p.z===pulse.z&&!reduce?now-pulse.t:Infinity
   const alpha=ctx.globalAlpha
   if(a?.badge&&marks?.excluded.includes(spotKey(a)))ctx.globalAlpha=.35
   if(!hit.ghost&&elapsed<160)ctx.globalAlpha*=.45+.55*Math.max(0,elapsed/160)
   drawBody(hit,hover,u)
   if(ctx.globalAlpha!==alpha)ctx.globalAlpha=alpha
   if(!a?.members&&a?.total&&a.total>1){
    ctx.save();ctx.fillStyle='#141618';ctx.strokeStyle='#d4af6a';ctx.font='700 10px monospace'
    ctx.beginPath();ctx.roundRect(sx+w-6,sy-h-8,22,14,4);ctx.fill();ctx.stroke()
    ctx.fillStyle='#d4af6a';ctx.fillText('+'+(a.total-1),sx+w+5,sy-h-1);ctx.restore()
   }
   if(p?.bid&&p.floor&&(hit.ghost||a?.uid)){
    const tag=hit.tag??levelTag(p.floor)
    const stacked=a?.type==='seasonal'&&(a.matched??0)>1
    const muted=hit.ghost&&!hover
    const x=Math.round(a?.members?sx:sx+w+2),y=Math.round(a?.members?sy+10:sy+h-12+(a?.uid?8:stacked?14:0))
    stamp(ctx,atlas,'floor/'+Number(muted)+'/'+Number(!!a?.members)+'/'+tag,x,y,Math.max(42,tag.length*10+10),18,c=>{
     c.font='700 9px monospace'
     const bw=Math.max(18,Math.ceil(measure(c,tag).width)+6),left=(a?.members?Math.round(-bw/2):-bw)+.5
     if(muted)c.globalAlpha=.88
     c.fillStyle='#141618e6';c.strokeStyle=muted?'#94a3b86b':'#D4AF6A';c.lineWidth=1
     c.beginPath();c.roundRect(left,.5,bw,14,3);c.fill();c.stroke()
     c.fillStyle='#DCE1E7';c.fillText(tag,left+bw/2,8)
    })
   }
   // A direct jump may already be at its destination. Keep the overlay awake
   // until the delayed arrival pulse starts, without redrawing WebGL.
   if(elapsed<0)animating=true
   if(elapsed>=0&&elapsed<450){
    animating=true;ctx.save();ctx.globalAlpha=1-elapsed/450
    ctx.strokeStyle='#d4af6a';ctx.beginPath();ctx.arc(sx,sy,14+elapsed/20,0,2*Math.PI);ctx.stroke();ctx.restore()
   }
  }

  const {poses,moving,splits,merges,pulses}=motion.sample(now)
  const interactive=fixed.slice()
  ctx.clearRect(0,0,width,height)
  if(arrows.length){
   ctx.save()
   ctx.lineJoin='round';ctx.lineCap='round'
   for(const [x,y,angle] of arrows){
    ctx.save();ctx.translate(x,y);ctx.rotate(angle)
    ctx.beginPath();ctx.moveTo(-4,-4);ctx.lineTo(2,0);ctx.lineTo(-4,4)
    ctx.strokeStyle='#121519';ctx.lineWidth=4;ctx.stroke()
    ctx.strokeStyle='#bcecff';ctx.lineWidth=2;ctx.stroke()
    ctx.restore()
   }
   ctx.restore()
  }
  ctx.strokeStyle='#dfdcc9ad'
  for(const [x,y,end,u] of leaders){
   ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(u??x,end);ctx.stroke()
   if(u!=null){ctx.beginPath();ctx.arc(u,end,3,0,2*Math.PI);ctx.stroke()}
  }
  for(const m of fixed)if(m.ghost)draw(m)
  for(const {chip,x,y,opacity,scale,ghost} of poses){
   const fade=(chip.alpha??1)*opacity
   if(fade<=0)continue
   const transformed=x!==chip.sx||y!==chip.sy||scale!==1
   if(transformed){
    ctx.save()
    ctx.translate(x,y);ctx.scale(scale,scale);ctx.translate(-chip.sx,-chip.sy)
   }
   if(fade!==1)ctx.globalAlpha=fade
   draw(chip)
   if(transformed)ctx.restore()
   else if(fade!==1)ctx.globalAlpha=1
   if(!ghost&&fade>.35)interactive.push(transformed?{...chip,sx:x,sy:y,w:chip.w*scale,h:chip.h*scale}:chip)
  }
  // Task and extraction labels stay in front even while chips converge.
  const state=btr&&estimate(btr,now)
  const upcoming=new Set(state?[...state.eta.keys()].slice(0,3):[])
  const vehicle=state&&!(mode==='A'&&floor<1)&&![...cuts?.values()??[]].some(f=>f<0)?project(state.x,(state.y??engine.surfaceY(1,state.x,state.z))+3.25,state.z):null
  const inView=!!vehicle&&vehicle[0]>=0&&vehicle[1]>=0&&vehicle[0]<=width&&vehicle[1]<=height
  for(const hit of fixed){
   if(hit.ghost||hit.anchor?.type==='task'||hit.anchor?.type==='highlight')continue
   const id=hit.anchor?.station
   if(!btr||!id){draw(hit);continue}
   const {sx,sy}=hit
   const eta=state?.eta.get(id)

   ctx.save()

   const near=vehicle&&Math.abs(vehicle[0]-sx)<49&&Math.abs(vehicle[1]-sy)<22
   const showEta=eta!==undefined&&upcoming.has(id)&&!near
   const x=sx
   if(winter)winterIcon(ctx,mapSprite('btr'),x-9,sy-9,18,ratio)
   else ctx.drawImage(mapSprite('btr'),x-9,sy-9,18,18)
   ctx.fillStyle='#fff';ctx.font='bold 10px system-ui';ctx.fillText(String(id),x,sy)
   if(showEta){
    ctx.font=countFont
    ctx.fillStyle='#081719ee';ctx.fillRect(sx+15,sy-9,44,18)
    ctx.fillStyle='#a8efff';ctx.fillText(formatTime(eta),sx+37,sy+1)
   }
   ctx.restore()
  }
  for(const hit of fixed)if(!hit.ghost&&(hit.anchor?.type==='task'||hit.anchor?.type==='highlight'))draw(hit)
  if(fx?.leaving?.length&&!reduce){
   const fade=Math.max(0,1-(now-(fx.exit??0))/140)
   if(fade>0){
    animating=true
    for(const m of fx.leaving){
     ctx.save();ctx.globalAlpha=fade
     ctx.translate(m.sx,m.sy);ctx.scale(.85+.15*fade,.85+.15*fade);ctx.translate(-m.sx,-m.sy)
     draw(m);ctx.restore()
    }
   }else fx.leaving=[]
  }
  if(actor&&ahead){
   ctx.save()
   ctx.translate(actor[0],actor[1])
   ctx.rotate(Math.atan2(ahead[0]-actor[0],actor[1]-ahead[1]))
   ctx.drawImage(mapSprite('player'),-13,-13,26,26)
   ctx.restore()
  }
  if(marks)paintRaid(ctx,engine,marks,interactive)
  if(inView&&vehicle&&state&&btr)paintVehicle(ctx,vehicle,state,btr,now)
  const drive=inView&&!!state&&!state.stale&&!state.waiting&&!!btr?.data.native
  const nextBtr=state&&btr?.clock?.paused===undefined&&left(btr?.clock??null,now)>0?
   (state.waiting||reduce||!inView||state.stale?1000:33):0
  interactive.sort((a,b)=>order(b)-order(a));interactive.push(...rings)
  return {hits:interactive,moving:moving||animating,splits,merges,pulses,nextBtr,drive}
 }
 return {redraw,focus,points,clusters:clusters.length,clusterMs,level,revision}
}
