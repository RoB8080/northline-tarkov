import './item-art.css'
import {useState} from 'react'
import {Box,Coins,Component,Crosshair,FileText,KeyRound,Pill,Utensils,Wrench} from 'lucide-react'
import {photo,type Entry} from './item-index'

export function Art({item}:{item:Pick<Entry,'id'|'icon'> & Partial<Pick<Entry,'category'|'group'>>}){
 const [missing,fail]=useState(false)
 const kind=item.category?item.category[1]+' '+item.group?.[1]:'documents'
 const Icon=/medic|pill|injector|trauma/i.test(kind)?Pill:/key/i.test(kind)?KeyRound:/ammo|weapon|magazine/i.test(kind)?Crosshair:/electronic|energy/i.test(kind)?Component:/food|drink/i.test(kind)?Utensils:/tool|material/i.test(kind)?Wrench:/cash|money|valuable/i.test(kind)?Coins:/documents|notes/i.test(kind)?FileText:Box
 return <span className="itemArt" aria-hidden="true"><Icon/>{!missing&&<img alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" src={photo(item)} onError={()=>fail(true)} onLoad={e=>e.currentTarget.classList.add('loaded')}/>}</span>
}
