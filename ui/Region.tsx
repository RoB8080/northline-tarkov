import {Select} from '@base-ui/react/select'
import {Button} from './components/ui/button'
import {usePopup} from './components/ui/layers'
import './region.css'
import {useEffect,useRef} from 'react'
import {ChevronDown,Check} from 'lucide-react'
import {primaryMap,mapModes,primaryEntries,modeLabel} from './map-modes'
import type {MapEntry} from './types'
import {webEdition} from './platform/native'
import {intent} from './preheat'
import {sceneKey,warmMap} from './v3/runtime.mjs'
import {uiText} from './i18n'

export function regionName(entries:MapEntry[],key:string,en:boolean){
 const id=primaryMap(key)
 if(id==='factory')return en?'Factory':'工厂'
 if(id==='end-of-the-line'&&en)return 'End of the Line'
 return uiText(entries.find(m=>m.key===id)?.name??id)
}

export function Region({current,entries,en,open}:{current:string;entries:MapEntry[];en:boolean;open:(k:string)=>void}){
 const picker=useRef<HTMLDivElement>(null)
 const hover=useRef(intent()).current
 const popup=usePopup(hover.cancel)
 useEffect(()=>hover.cancel,[hover,current])
 const base=primaryMap(current),modes=mapModes(base)
 const maps=primaryEntries(entries).map(m=>({value:m.key,label:regionName(entries,m.key,en)}))
 const label=en?'Map':'地图'
 function preheat(key:string|undefined){
  if(webEdition||!key||key===base){hover.cancel();return}
  hover.hint(()=>{
   const native=sceneKey(primaryMap(key))
   if(native)warmMap(native)
  })
 }
 return <>
  <div ref={picker} className="regionPicker">
   <Select.Root<string> {...popup} modal={false} value={base} items={maps} onItemHighlighted={preheat}
    onValueChange={key=>{if(key&&key!==base)open(key)}}>
    <Select.Trigger id="region" className="mapCapsule" aria-controls={popup.open?'region-list':undefined} aria-label={label+' / '+regionName(entries,base,en)}>
     <strong>{regionName(entries,base,en)}</strong><ChevronDown/>
    </Select.Trigger>
    {/* The map layout manager positions this portal alongside the other drawers. */}
    <Select.Portal container={picker} data-dropdown="" hidden={!popup.open} className="regionMenu">
     <Select.Positioner alignItemWithTrigger={false} style={{position:'static',transform:'none'}}>
      <Select.Popup finalFocus={false} data-slot="select-popup" className="regionSurface">
       <Select.List id="region-list" hidden={!popup.open} className="scroll" aria-label={label} onPointerLeave={hover.cancel}>
        {maps.map(({value,label})=><Select.Item key={value} value={value} label={label} data-map={value}
         className="nlOption" onFocus={()=>preheat(value)}>
         <Select.ItemText>{label}</Select.ItemText>
         <Select.ItemIndicator><Check size={16}/></Select.ItemIndicator>
        </Select.Item>)}
       </Select.List>
      </Select.Popup>
     </Select.Positioner>
    </Select.Portal>
   </Select.Root>
  </div>
  {modes.length>1&&<div className="regionMode" role="group" aria-label={en?'Map mode':'地图模式'}>
   {modes.map(id=><Button key={id} variant="ghost" data-mode={id} aria-pressed={id===current} onClick={()=>{if(id!==current)open(id)}}>{modeLabel(id,en)}</Button>)}
  </div>}
 </>
}
