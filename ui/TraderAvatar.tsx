import {memo} from 'react'
import {traders} from './questGraph'

const files=new Map(traders.map(name=>[name,'./traders/'+name.toLowerCase().replaceAll(' ','-')+'.webp']))
export const TraderAvatar=memo(function TraderAvatar({name}:{name:string}){
 const src=files.get(name)
 return <span className="traderAvatar" aria-hidden="true" data-initial={name.charAt(0).toUpperCase()||'?'}>
  {src&&<img key={src} src={src} alt="" draggable={false} width={24} height={24}
   onError={e=>{e.currentTarget.hidden=true}}/>}
 </span>
})
