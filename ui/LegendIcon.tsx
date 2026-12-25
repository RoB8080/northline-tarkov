import {iconURL,type IconKey} from './sprites'

export function LegendIcon({name}:{name:IconKey}){
 return <img className="legendIcon" data-symbol={name} src={iconURL(name)} alt="" draggable={false}/>
}
