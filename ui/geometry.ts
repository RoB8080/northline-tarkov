import type {Feature,Vec,StairPart} from './types.ts'
import {wallCaps} from './wall-caps.ts'
import * as T from 'three'
import {deck,contains} from './model.ts'
function area(r:Vec[]) {
  return Math.abs(r.reduce((s,[x,z],i)=>{const p=r[(i+1)%r.length];return s+x*p[1]-p[0]*z},0))/2
}
// Even-odd containment preserves the cutouts in the SVG's compound room paths.
function surfaces(rings:Vec[][]) {
  const all=rings.map(r=>({r,a:area(r),holes:[] as Vec[][],depth:0})).filter(x=>x.a>.001).sort((a,b)=>b.a-a.a)
  for(let i=1;i<all.length;i++){
    const item=all[i]
    for(let j=i-1;j>=0;j--)if(contains(item.r[0],all[j].r)){
      item.depth=all[j].depth+1
      if(item.depth%2)all[j].holes.push(item.r)
      break
    }
  }
  return all.filter(a=>!(a.depth%2))
}
// Ground primitives are submitted in SVG traversal order, independent of material.
// Closed areas and stroked paths are different SVG primitives even for the same road.
const fills:Record<string,string>={
 surface_lawn:'#516947',surface_grass:'#414e37',surface_gravel:'#514c43',surface_dirt:'#67543e',surface_paving:'#505351',
 surface_asphalt:'#48535c',surface_plaza:'#6a6659',surface_rail:'#96785a',
 misc:'#585b58',chopper:'#52624c',structure:'#66655a',land:'#292c29',trees:'#2e3c31',water:'#234655',cement:'#484d4e',gravel:'#564c40',
 tarmac:'#63717d',dirt_road:'#63533f',wood:'#695443',pier:'#80664c',
 rock:'#3e4041',mountains:'#444649',plane:'#918778'
}
const strokes:Record<string,[number,string]>={
 railroad:[1.65,'#875e49'],fence:[.55,'#97a1a6'],map_border:[1.1,'#487689'],powerline:[.62,'#b49a5e']
}
function dashed(rings:Vec[][],on:number,off:number,close=false){
 const result:Vec[][]=[]
 for(const ring of rings){
  let phase=0
  for(let i=1;i<ring.length+Number(close);i++){
   const [x,z]=ring[i-1],[u,v]=ring[i%ring.length]
   const len=Math.hypot(u-x,v-z)
   const at=(d:number)=>[x+(u-x)*d/len,z+(v-z)*d/len]
   for(let d=-phase;d<len;d+=on+off){
    const a=Math.max(d,0),b=Math.min(d+on,len)
    if(b-a>.001)result.push([at(a),at(b)])
   }
   phase=(phase+len)%(on+off)
  }
 }
 return result
}
export interface Emission {index:number;start:number;count:number;style:string}
// Clip each lock triangle to the measured slab triangles, including courtyard cutouts.
// The legacy lock footprints can extend several metres past the new facade.
function triangles(rings:Vec[][],emit:(tri:Vec[])=>void){
  for(const {r,holes} of surfaces(rings)){
    const loop=(ring:Vec[])=>ring.map(([x,z])=>new T.Vector2(x,z))
    const shell=loop(r),inner=holes.map(loop)
    const faces=T.ShapeUtils.triangulateShape(shell,inner)
    const vertices=shell.concat(...inner)
    for(const tri of faces)emit(tri.map(k=>vertices[k].toArray()))
  }
}
function clipToTriangle(poly:Vec[],tri:Vec[]){
  for(let i=0;i<3&&poly.length;i++){
    const [x,z]=tri[i],[u,v]=tri[(i+1)%3]
    const cross=([a,b]:Vec)=>(u-x)*(b-z)-(v-z)*(a-x)
    const sign=Math.sign(cross(tri[(i+2)%3]))
    if(!sign)return []
    const next:Vec[]=[]
    let a=poly.at(-1)!,da=sign*cross(a)
    for(const b of poly){
      const db=sign*cross(b)
      if((da<0)!==(db<0)){
        const t=da/(da-db)
        next.push([a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])])
      }
      if(db>=0)next.push(b)
      a=b;da=db
    }
    poly=next
  }
  return poly
}
const wallSide='#717576', wallTop='#ebe4cd'

// Points are world XZ. Mirror X only when writing the final GPU vertex.
export function stairHeight(part:StairPart,p:Vec){
  if('y' in part)return part.y
  const {low:a,high:b}=part,dx=b[0]-a[0],dz=b[1]-a[1]
  const length2=dx*dx+dz*dz
  if(!length2||b[2]<=a[2])throw Error('Invalid flight axis')
  // At a bend the survey axis ends at the midpoint of a transverse edge.
  // Projecting the two corners independently would open a wedge at the joint.
  for(const paths of part.paths)for(const loop of paths){
    const i=loop.findIndex(v=>v[0]===p[0]&&v[1]===p[1])
    if(i<0)continue
    for(const j of [1,loop.length-1]){
      const q=loop[(i+j)%loop.length]
      for(const end of [a,b]){
        if(Math.hypot((p[0]+q[0])/2-end[0],(p[1]+q[1])/2-end[1])<.001)return end[2]
      }
    }
  }
  const t=Math.min(1,Math.max(0,((p[0]-a[0])*dx+(p[1]-a[1])*dz)/length2))
  return a[2]+(b[2]-a[2])*t
}

export function geometry(features:Feature[],audit?:(row:Emission)=>void) {
  const points:Vec=[],colors:Vec=[],attrs:Vec=[]
  const put=(p:Vec,h:number,c:Vec,f:number,id:number)=>{
    points.push(-p[0],h,p[1]);colors.push(...c);attrs.push(f,id)
  }
  const color=(hex:string)=>new T.Color(hex).toArray()
  function face(rings:Vec[][],y:number,c:string,f:number,id:number){
    const rgb=color(c)
    triangles(rings,tri=>{for(const p of tri)put(p,y,rgb,f,id)})
  }
  const slabs=new Map<string,Vec[][]>()
  function lockedFloor(item:Feature,y:number){
    const {bid,level}=item,key=bid+'/'+level
    let deckTriangles=slabs.get(key)
    if(!deckTriangles){
      deckTriangles=[]
      for(const floor of features)if(floor.tower&&floor.bid===bid&&floor.level===level&&floor.kind==='floor'){
        triangles(floor.rings,tri=>deckTriangles!.push(tri))
      }
      slabs.set(key,deckTriangles)
    }
    const rgb=color('#be9266')
    triangles(item.rings,lock=>{
      for(const floor of deckTriangles){
        const poly=clipToTriangle(lock,floor)
        for(let i=2;i<poly.length;i++)for(const p of [poly[0],poly[i-1],poly[i]])put(p,y+.025,rgb,level,bid)
      }
    })
  }
  function ribbon(rings:Vec[][],h:number,w:number,c:string,f:number,id:number,rise=0,minLength=.001){
    const rgb=color(c),shade=rgb.map(a=>a*.61)
    for(const ring of rings)for(let i=1;i<ring.length;i++){
      const p=ring[i-1],q=ring[i],dx=q[0]-p[0],dz=q[1]-p[1],len=Math.hypot(dx,dz)
      if(len<minLength)continue
      const offset=(v:Vec,s:number)=>[v[0]+s*dz*w/len*.5,v[1]-s*dx*w/len*.5]
      const a=offset(p,1),b=offset(p,-1),d=offset(q,1),e=offset(q,-1)
      if(w>=4 && i>1){
        const prev=ring[i-2],vx=p[0]-prev[0],vz=p[1]-prev[1],n=Math.hypot(vx,vz)
        if(n>0)for(const sign of [1,-1]){
          const edge=[p[0]+sign*vz*w/n*.5,p[1]-sign*vx*w/n*.5]
          for(const pt of [edge,p,offset(p,sign)])put(pt,h,rgb,f,id)
        }
      }
      if(rise){
        for(const [pt,y] of [[p,h],[q,h],[p,h+rise],[q,h],[q,h+rise],[p,h+rise]] as [Vec,number][])
          put(pt,y,y===h&&c!==wallSide?shade:rgb,f,id)
      } else for(const pt of [a,b,d,b,d,e])put(pt,h,rgb,f,id)
    }
  }
  let building=0
  const solidStairs:[number,number][]=[]
  const flightRanges:[number,number][]=[]
  const capTrims:number[][]=[]
  const wallRanges:[number,number][]=[]
  const landmarkRanges:[number,number][]=[]
  const cuts:[number,number,number,number][]=[]
  const surveyed=new Set(features.filter(x=>x.tower&&(x.kind==='walls'||x.kind==='full_wall')&&x.bid).map(x=>x.bid))
  const stairBodies:[number,number,number,number,number][]=[]
  const levels=new Map<number,Set<number>>()
  const footprints=new Set<string>()
  function signature(bid:number,f:number,rings:Vec[][]){return JSON.stringify([bid,f,rings])}
  for(const a of features){
    if(a.bid&&a.level){
      if(!levels.has(a.bid))levels.set(a.bid,new Set([1]))
      levels.get(a.bid)!.add(a.level)
    }
    if(a.kind==='stairs')footprints.add(signature(a.bid??0,a.level,a.rings))
  }
  const hazards:[number,number][]=[]
  const caps=wallCaps(features)
  const paint=(item:Feature)=>{
    const {kind,group,level,rings,bid=0}=item
    const k=kind==='full_wall'?'walls':kind==='half_wall'?'low_wall':kind
    const y=item.baseY??(level?deck(level)+.04:-.2),f=level||1
    const name=group.split('/')[0].toLowerCase()
    if(k==='exit_pad'){face(rings,item.exitY??-17,'#756953',-1,0);return k}
    if(group==='Surface/soil'){face(rings,y,'#39372e',f,bid);return 'land'}
    if(k==='building'&&!level){
      const id=++building
      if(surveyed.has(id)){
        face(rings,-.08,'#49463e',1,id)
        return 'building'
      }
      face(rings,-.04,'#66655a',1,id)
      ribbon(rings,0,.24,'#dad2bc',1,id)
      ribbon(rings,0,.2,'#c4bfaf',1,id,1.12)
      ribbon(rings,1.13,.29,'#fff5d7',1,id)
      return 'building'
    }
    if(k==='danger'||k==='danger_small'||/^mines?-/.test(name)){
      const mine=k==='danger_small'||name.startsWith('mine')
      const h=level?y+.1:y,start=points.length/3
      face(rings,h,mine?'#9b392e':'#912f37',f,bid)
      if(start<points.length/3)hazards.push([start,points.length/3])
      ribbon(dashed(rings,mine?2.4:4,mine?1.3:2,true),h+(level?.02:0),mine?.76:1.12,mine?'#db7051':'#cb5252',f,bid)
      return mine?'mine':'sniper'
    }
    if(/^(tunnels|passages)-/.test(name)){
      face(rings,y+.025,name.startsWith('tunnels')?'#344e56':'#466069',f,bid)
      ribbon(rings,y+.045,.35,'#83adb2',f,bid)
      return 'passage'
    }
    if(item.triangles&&(k==='deck'||k==='incline'||k==='pool')){
      const rgb=color(k==='pool'?'#204654':f<0?'#5c564e':f===1?'#736e62':'#858477')
      for(const tri of item.triangles)for(const [x,h,z] of tri)put([x,z],h,rgb,f,bid)
      return k==='incline'?'stair-parts':k
    }
    if(k==='sealed'){
      // A sealed region is a visual fill only. It never produces a floor or a route.
      face(rings,y+.035,'#595952',f,bid)
      return k
    }
    if(k==='cover'&&item.triangles){
      const leaf=item.feature==='portal_leaf'
      const cap=color(leaf?'#ac926b':wallTop),side=color(leaf?(item.state==='locked'?'#956647':'#746b5b'):wallSide)
      for(const tri of item.triangles){
        const [a,b,c]=tri
        const dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2],u=c[0]-a[0],v=c[1]-a[1],w=c[2]-a[2]
        const ny=Math.abs(dz*u-dx*w)/Math.max(1e-8,Math.hypot(dy*w-dz*v,dz*u-dx*w,dx*v-dy*u))
        const rgb=side.map((s,i)=>s+(cap[i]-s)*ny*.72)
        for(const [x,h,z] of tri)put([x,z],h===0?0:h,rgb,f,bid)
      }
      return k
    }
    if(item.profile){
      const rail=item.feature==='rail',plinth=item.feature==='plinth'
      const edge=rail?'#9da79e':plinth?'#626660':wallSide
      const patches=caps(item),top=color(rail?'#a1a795':plinth?'#969680':wallTop),side=color(edge)
      const mixed:{p:Vec;run:number[];rgb:Vec}[]=[]
      for(const run of item.profile){
        const [x,z,u,v,lo,hi]=run,start=points.length/3
        const base=rail?Math.max(lo,hi-.09):lo
        ribbon([[[x||0,z||0],[u||0,v||0]]],base,.04,edge,f,bid,hi-base,.0005)
        if(rail)continue
        for(const {tips,side:joint} of patches.get(run)??[]){
          const rgb=joint?side:top
          if(k==='walls'&&tips.some(t=>t.run[4]!==lo||t.run[5]!==hi)){
            for(const {p,run} of tips)mixed.push({p,run,rgb})
          }else for(const t of tips)put(t.p,t.run[5]||0,rgb,f,bid)
        }
        if(k==='walls'&&hi-lo>1.12&&points.length/3>start)cuts.push([start,points.length/3,lo,hi-lo-1.12])
      }
      // A transition triangle can span three different cut heights. Keep its
      // per-vertex deltas in survey millimetres, outside the uniform run ranges.
      if(mixed.length){
        const span=[points.length/3]
        for(const {p,run,rgb} of mixed){
          put(p,run[5]||0,rgb,f,bid)
          span.push(Math.max(0,Math.round((run[5]-run[4]-1.12)*1000)))
        }
        capTrims.push(span)
      }
      return k
    }
    if(k==='mid_wall'||k==='low_wall'){
      const h=k==='mid_wall'?1.40:.68
      if(item.extrudeM!=null&&item.extrudeM!==h)throw new Error('Invalid sill height')
      for(const loop of rings)ribbon([loop],y,.04,wallSide,f,bid,h)
      face(rings,y+h,wallTop,f,bid)
      return k
    }
    if(kind==='full_wall'||item.baseY!=null&&(k==='landmark'||k==='walls')){
      const wall=k==='walls',h=wall?(item.topY!=null?item.topY-y:kind==='full_wall'&&!item.tower?2.8:1.12):.38,start=points.length/3
      for(const loop of rings)ribbon([loop],y,.04,wall?wallSide:'#3c4243',f,bid,h)
      face(rings,y+h-(wall&&item.topY!=null?.008:0),wall?wallTop:'#363e42',f,bid)
      if(wall&&h>1.12)cuts.push([start,points.length/3,y,h-1.12])
      return k
    }
    if(k==='floor'&&item.baseY!=null){
      // Perimeter skirts are separate, portal-trimmed geometry.
      face(rings,y,f<0?'#5c564e':f===1?'#736e62':'#858477',f,bid)
      return k
    }
    if(item.parts?.length){
      const origin=y-item.altitude!
      for(const part of item.parts){
        const start=points.length/3
        const flight='low' in part
        const top=color(f<0?'#5c564e':f===1?'#736e62':'#858477')
        const side=color('#605c53')
        for(const paths of part.paths){
          const height=(p:Vec)=>origin+stairHeight(part,p)
          triangles(paths,tri=>{
            for(const p of tri)put(p,height(p),top,f,bid)
            for(const p of tri)put(p,height(p)-.105,side,f,bid)
          })
          for(const loop of paths)for(let i=0;i<loop.length;i++){
            const a=loop[i],b=loop[(i+1)%loop.length]
            const ha=height(a),hb=height(b)
            put(a,ha,side,f,bid);put(b,hb,side,f,bid);put(b,hb-.105,side,f,bid)
            put(b,hb-.105,side,f,bid);put(a,ha-.105,side,f,bid);put(a,ha,side,f,bid)
          }
        }
        if(flight)flightRanges.push([start,points.length/3])
      }
      return 'stair-parts'
    }
    if(k==='stairs'||k==='shaft'){
      const next=f<0?1:f+1,prev=f===1?-1:f-1
      const up=item.topY!=null||f<0||!!levels.get(bid)?.has(next)
      const down=!up&&(f>1||!!levels.get(bid)?.has(prev))
      const lower=down?prev:f,upper=item.upperLevel??(up?next:f)
      const base=item.baseY??(deck(lower)+.04),top=item.topY??(up||down?deck(upper)+.04:base+.95)
      const start=points.length/3
      const loops=rings.map(r=>r[0][0]===r.at(-1)![0]&&r[0][1]===r.at(-1)![1]?r:[...r,r[0]])
      // Identical upper landing: the storey below already owns the shaft.
      if(down&&footprints.has(signature(bid,prev,rings))){
        ribbon(loops,top+.02,.024,'#817c71',f,bid)
        return k
      }
      face(rings,item.topY==null?top:top-.008,'#797467',lower,bid)
      for(const loop of loops)for(let i=1;i<loop.length;i++){
        const p=loop[i-1],q=loop[i]
        const light=Math.abs(q[0]-p[0])>Math.abs(q[1]-p[1])
        ribbon([[p,q]],base,.04,light?'#686358':'#605c53',lower,bid,top-base)
      }
      const edge=points.length/3
      ribbon(loops,top+.012,.048,'#817c71',lower,bid)
      if(item.topY!=null)cuts.push([start,points.length/3,base,top-base-.95])
      stairBodies.push([start,edge,points.length/3,lower,upper])
      return k
    }
    if(k==='locked'&&item.baseY!=null){
      lockedFloor(item,y)
      return k
    }
    if(k==='wall'||k==='building wall'){
      ribbon(rings,y,.16,'#c7c3b6',f,bid,1.05)
      ribbon(rings,y+1.05,.22,'#f6f1db',f,bid)
      return 'wall'
    }
    if(k==='floor'||k==='floor shadow'||k==='locked'||k==='building'||k==='shadow building'){
      const lock=k==='locked'
      face(rings,y+(lock?.04:0),lock?'#be9266':level===-1?'#655e53':'#a79c85',f,bid)
      ribbon(rings,y,.1,lock?'#efaf6a':'#dbe7ee',f,bid,.94)
      ribbon(rings,y+.95,.16,lock?'#ffe7ac':'#f2fcff',f,bid)
      return k
    }
    if(/\broad_(gravel|tarmac|large|medium|small)\b/.test(k)){
      const gravel=k.includes('gravel')
      ribbon(rings,y,k.endsWith('large')?12:k.endsWith('medium')?8:5,gravel?'#685845':'#63717d',f,bid)
      return gravel?'dirt_road':'tarmac'
    }
    if(Object.hasOwn(strokes,k)){
      const [width,tint]=strokes[k]
      if(k==='railroad')ribbon(rings,y,.7,'#453d37',f,bid)
      ribbon(k==='railroad'||k==='powerline'?dashed(rings,5,3):rings,y,width,tint,f,bid)
      return k
    }
    const style=['pier','mountains','dirt_road'].includes(name)?name:k
    if(!Object.hasOwn(fills,style))throw Error(`Unmapped SVG material ${k} in ${group}`)
    if(k==='rock'&&rings.every(r=>new Set(r.map(v=>v.join(','))).size===2)){
      ribbon(rings,y,.24,fills.rock,f,bid)
      return style
    }
    face(rings,y,group==='Green'?'#516947':group==='Fountain'?'#374f50':fills[style],f,bid)
    if(k==='water')ribbon(rings,y,group==='Fountain'?.24:.85,group==='Fountain'?'#506666':'#4b7079',f,bid)
    if(style==='pier'||style==='plane')ribbon(rings,y,.42,'#b19b7a',f,bid)
    return style
  }
  // Keep the building numbering used by model(), and the original order within each pass.
  const ground=(a:Feature)=>!a.level&&a.kind!=='building'
  function emit(a:Feature,index:number){
    // Extents are for hit testing. The floor paths already exclude voids.
    if(a.navOnly||a.kind==='extent'||a.kind==='void')return
    const start=points.length/3,style=paint(a),count=points.length/3-start
    if(!count)throw Error(`No triangles for SVG element ${index}: ${a.kind} / ${a.group}`)
    if(['full_wall','low_wall','mid_wall','half_wall','walls'].includes(a.kind)){
      const last=wallRanges.at(-1)
      if(last&&last[1]===start)last[1]+=count
      else wallRanges.push([start,start+count])
    }
    if(style==='stair-parts'||style==='stairs'||style==='shaft')solidStairs.push([start,start+count])
    if(a.kind==='landmark')landmarkRanges.push([start,start+count])
    audit?.({index,start,count,style})
  }
  features.forEach((a,i)=>{if(ground(a))emit(a,i)})
  const groundVertices=points.length/3
  const measured=features.some(a=>a.tower&&a.baseY!=null&&a.altitude===a.baseY&&(['bp','gz','mall','east'].includes(a.tower)||!!a.profile))
  let legacyEnd:number|undefined
  features.forEach((a,i)=>{
    if(a.tower&&a.kind!=='extent'&&legacyEnd==null)legacyEnd=points.length/3
    if(!ground(a))emit(a,i)
  })
  const g=new T.BufferGeometry()
  g.userData.terrain={groundVertices,hazards,...(measured?{legacyEnd}:{}),...(solidStairs.length?{solidStairs}:{}),...(flightRanges.length?{flightRanges}:{}),...(wallRanges.length?{wallRanges}:{}),...(capTrims.length?{capTrims}:{}),...(cuts.length?{cuts}:{}),...(landmarkRanges.length?{landmarkRanges}:{}),...(stairBodies.length?{stairBodies}:{})}
  g.setAttribute('position',new T.Float32BufferAttribute(points,3))
  g.setAttribute('tint',new T.Float32BufferAttribute(colors,3))
  g.setAttribute('info',new T.Float32BufferAttribute(attrs,2))
  g.computeBoundingSphere()
  return g
}
