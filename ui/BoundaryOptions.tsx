import {useSyncExternalStore} from 'react'
import {boundary,setBoundary,subscribeBoundary,tones,type Boundary,type Tone} from './boundary'

const styles:[Boundary['style'],string,string][]=[
 ['fog','迷雾渐变','Fog fade'],['slate','哑光岩灰','Matte slate'],['walnut','黑胡桃木','Walnut']
]
const palette:[Tone,string,string][]=[
 ['night','夜蓝','Night'],['charcoal','炭灰','Coal'],['grey','中灰','Grey'],['mist','浅灰','Mist']
]
export function BoundaryOptions({english,winter}:{english:boolean;winter:boolean}){
 const current=useSyncExternalStore(subscribeBoundary,boundary)
 const season=winter?'winter':'summer'
 return <div className="boundaryOptions">
  <div role="group" aria-labelledby="boundary-style">
   <span id="boundary-style">{english?'Boundary style':'边界样式'}</span>
   {styles.map(([style,cn,en])=><button key={style} type="button" data-boundary={style}
    aria-pressed={style===current.style} onClick={()=>setBoundary({style})}>{english?en:cn}</button>)}
  </div>
  <div role="group" aria-labelledby="boundary-tone">
   <span id="boundary-tone">{english?'Background':'背景色调'}</span>
   {palette.map(([tone,cn,en])=><button key={tone} type="button" data-tone={tone}
    aria-pressed={tone===current[season]} onClick={()=>setBoundary({[season]:tone})}>
    <i aria-hidden="true" style={{backgroundColor:tones[tone]}}/>{english?en:cn}</button>)}
  </div>
 </div>
}
