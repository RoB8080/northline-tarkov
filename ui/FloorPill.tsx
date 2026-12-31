import {Building2,LocateFixed} from 'lucide-react'
import {Select} from './components/ui/select'
import {deckTitle} from './map-copy'
import {undergroundOnly,type Site,type Slicer} from './sections'

type Props={
 ctrl:Slicer;scene:string;en:boolean;follow:boolean;replay:boolean;indoors:boolean
 toggle:(on:boolean)=>void
 choose:(ordinal:number)=>void
 refresh:()=>void
}

export function FloorPill({ctrl,scene,en,follow,replay,indoors,toggle,choose,refresh}:Props){
 const site=ctrl.active
 const title=(b:Site)=>en?b.en:b.name
 const toggleLabel=indoors?(en?'Show exteriors only':'仅看外立面'):(en?'Show interiors':'显示室内')
 const resumeLabel=en?'Resume auto':'恢复自动'
 const shown=replay||indoors
 return <div className="localFloors" data-strip={replay?undefined:''} data-exterior={!shown?'':undefined} data-count={shown?ctrl.cuts.size:0}>
  {!replay&&<button className="indoorSwitch" title={toggleLabel} aria-label={toggleLabel} aria-pressed={indoors} onClick={()=>toggle(!indoors)}><Building2 size={15}/><span>{indoors?(en?'Inside':'室内'):(en?'Exterior':'外观')}</span></button>}
  {site&&<>
   {follow&&ctrl.auto.size>1?<Select className="buildingPicker" label={en?'Building':'建筑'} value={String(site.id)}
    options={ctrl.sites.filter(s=>ctrl.auto.has(s.id)).map(s=>({value:String(s.id),label:title(s)}))}
    onChange={id=>{ctrl.preferred=Number(id);refresh()}}/>:<strong title={title(site)}>{title(site)}</strong>}
   {follow&&<small>{ctrl.manual.size?(en?'Manual':'手动'):ctrl.auto.size>1?(en?`Following (${ctrl.auto.size})`:`跟随 ${ctrl.auto.size} 栋`):(en?'Following':'自动跟随')}</small>}
   <div className="floorLevels">
    {follow&&undergroundOnly(site)&&<button aria-pressed={shown&&!ctrl.cuts.has(site.id)} onClick={()=>{ctrl.surface();toggle(true)}}>{en?'Surface':'地面'}</button>}
    {site.levels.filter(l=>follow||replay||!l.openApron&&!l.connector).reverse().map(l=>
     <button key={l.ordinal} title={deckTitle(scene,l.ordinal,en)||undefined}
      aria-pressed={shown&&ctrl.cuts.get(site.id)===l.ordinal} onClick={()=>choose(l.ordinal)}>
      {l.subsurface?'B'+(-l.ordinal):l.ordinal===1.5?(en?'M':'夹层'):l.label}
     </button>)}
   </div>
   {follow&&ctrl.manual.size>0&&<button title={resumeLabel} aria-label={resumeLabel} onClick={()=>{ctrl.reset();refresh()}}><LocateFixed size={15}/></button>}
  </>}
 </div>
}
