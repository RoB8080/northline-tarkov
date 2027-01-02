import {PreviewCard} from '@base-ui/react/preview-card'
import {ArrowUpRight,MapPinned,Wrench} from 'lucide-react'
import type {ReactElement,ReactNode} from 'react'
import {Button} from './components/ui/button'
import {useLocale} from './Language'
import {FirBadge} from './FirBadge'
import {Art} from './ItemArt'
import type {ItemKind,TaskPin} from './types'
import type {Entry} from './item-index'
import './item-hover.css'

export type ItemSource={name:string;count?:number}
export type ItemContext={material?:boolean;kind?:ItemKind;inMapPickup?:boolean;location?:TaskPin&{map:string};sources?:ItemSource[]}
type Part=ItemContext&{id:string;name?:string;count:number;tool?:boolean;output?:boolean;functional?:boolean}
type Details={
 name:string;item?:Entry;price?:{avg:number|null;low:number|null;sell:number|null}
 unit?:number|null;vendor?:boolean;direct?:{name:string;minTraderLevel:number};needs?:string[];fir?:number;inspect:()=>void;map?:()=>void
}
export function ItemHoverTrigger({children,...part}:Part&{children:ReactElement}){
 return <PreviewCard.Trigger payload={part} render={children} delay={190} closeDelay={240}/>
}

// Share a single floating surface, even when a board has thousands of triggers.
export function ItemHoverCard({details,children,hidden}:{details:(part:Part)=>Details;children:ReactNode;hidden?:boolean}){
 return <PreviewCard.Root<Part>>{({payload})=><>
  {children}
  {payload&&!hidden&&<PreviewCard.Portal>
   <PreviewCard.Positioner className="nlPosition" side="right" sideOffset={6} collisionPadding={10}>
    <PreviewCard.Popup className="itemPreview"><Summary part={payload} info={details(payload)}/></PreviewCard.Popup>
   </PreviewCard.Positioner>
  </PreviewCard.Portal>}
 </>}</PreviewCard.Root>
}
const cash=(n?:number|null)=>n==null?'--':'₽'+Math.round(n).toLocaleString('en-US')
function Summary({part,info}:{part:Part;info:Details}){
 const en=useLocale()==='en'
 const {name,price,unit,needs,fir,inspect,map,direct}=info
 const subtotal=direct?direct.name+' LL'+direct.minTraderLevel:
  part.output&&unit!=null?(info.vendor?(en?'Trader total':'回收小计'):(en?'Flea net':'跳蚤净得')):
  info.vendor?(en?'Opportunity cost':'机会成本估算'):(en?'Subtotal':'小计')
 return <>
  <div className="ipHead"><Art key={part.id} item={info.item??{id:part.id}}/><strong>{name}</strong></div>
  {part.kind==='quest'?<div className="ipQuest">
   <strong>{en?'Task Inventory / Not tradable':'任务物品栏 / 不可交易'}</strong>
   {part.inMapPickup&&<span>{en?'Found on map':'本图获取'}</span>}
  </div>:<>
  <dl>{[[en?'Flea avg':'跳蚤均价',cash(price?.avg)],[en?'Low':'跳蚤低价',cash(price?.low)],[en?'Trader':'商人回收',cash(price?.sell)]].map(([label,v])=>
   <div key={label}><dt>{label}</dt><dd>{v}</dd></div>)}</dl>
  <div className="ipTotal">×{part.count}
   {part.functional&&<span>{en?'Functional':'需完好'}</span>}
   {part.tool?<><Wrench size={13}/>{en?'Tool kept':'工具不消耗'}</>:<b>{subtotal}　{cash(unit==null?null:unit*part.count)}</b>}
  </div>
  </>}
  {!!part.sources?.length&&<section>
   <strong>{en?'Required by':'来源任务'}</strong>
   {part.sources.map(({name,count},i)=><div key={i}>{name}{count?' ×'+count:''}</div>)}
  </section>}
  {part.kind!=='quest'&&!!needs?.length&&<section>
   <strong>{en?'Keep for':'需留'}{!!fir&&<FirBadge count={fir}/>}</strong>
   {needs.map((s,i)=><div key={i}>{s}</div>)}
  </section>}
  <div className="ipActions">
   <Button size="sm" variant="ghost" onClick={inspect}>{en?'Item details':'物品详情'}<ArrowUpRight size={14}/></Button>
   {map&&<Button size="sm" variant="secondary" onClick={map}><MapPinned size={14}/>{en?'View on map':'地图查看'}</Button>}
  </div>
 </>
}
