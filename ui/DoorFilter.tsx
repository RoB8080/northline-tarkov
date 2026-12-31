import {Checkbox} from './components/ui/checkbox'
import {SearchField} from './components/ui/search-field'
import {useRef,useState} from 'react'
import {ChevronDown,LocateFixed} from 'lucide-react'
import {Button} from './components/ui/button'
import {LegendIcon} from './LegendIcon'
import {type Door,type DoorGroup,type Selection,chosen,matchesKey,toggleKey} from './door-keys'
import './doors.css'

type Props={groups:DoorGroup[];keys:Selection;en:boolean;on:boolean;toggle:()=>void;expanded:boolean;
 expand:()=>void;select:(keys:Selection,p?:Door)=>void}
export function DoorFilter({groups,keys,en,on,toggle,expanded,expand,select}:Props){
 const [query,search]=useState('')
 const cursor=useRef(new Map<string,number>())
 const found=groups.filter(g=>matchesKey(g,query))
 const count=groups.filter(g=>chosen(keys,g.id)).length
 const label=en?'Filter by key':'按钥匙筛选'
 return <div className="layerGroup doorFilter">
  <div className="row poi">
   <Button aria-pressed={on} onClick={toggle}><LegendIcon name="lock"/>{en?'Locks':'锁门'}</Button>
   {!!groups.length&&<Button title={label} aria-label={label} aria-expanded={expanded} onClick={expand} className="keySummary">
    {keys===null?(en?'All':'全部'):(en?'Selected':'已选')} {count}<ChevronDown size={14}/></Button>}
  </div>
  {expanded&&!!groups.length&&<div className="keyPanel">
   <SearchField label={label} placeholder={en?'Key name or alias':'钥匙名称或简称'} value={query} onChange={search}/>
   <div className="keyActions"><span>{found.length} / {groups.length}</span>
    <Button variant="ghost" onClick={()=>select(null)}>{en?'Select all':'全选'}</Button>
    <Button variant="ghost" onClick={()=>select([])}>{en?'Clear':'清空'}</Button>
   </div>
   <div className="keyRows" role="group" aria-label={label}>
    {found.map(g=>{
     const checked=chosen(keys,g.id),n=g.doors.length
     const locate=n>1?(en?'Cycle doors':'依次定位'):(en?'Locate door':'定位锁门')
     return <div key={g.id} data-key={g.id}>
      <label title={[g.title,g.alias].filter(Boolean).join(' / ')}><Checkbox checked={checked} label={g.title} onChange={()=>select(toggleKey(groups,keys,g.id))}/><span className="keyName">{g.title}</span>{n>1&&<b>×{n}</b>}
      </label>
      <Button variant="ghost" title={locate} aria-label={locate+' '+g.title} onClick={()=>{
       const index=cursor.current.get(g.id)??0
       cursor.current.set(g.id,(index+1)%n)
       select(keys,g.doors[index])
      }}><LocateFixed size={15}/></Button>
     </div>
    })}
    {!found.length&&<p>{en?'No matches':'无匹配钥匙'}</p>}
   </div>
  </div>}
 </div>
}
