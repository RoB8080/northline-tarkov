import {Ellipsis,LoaderCircle,Pause,Play,RefreshCw,Trash2,X} from 'lucide-react'
import {Button} from './components/ui/button'
import {Popover} from './components/ui/popover'
import {fraction,mb,packMessage,phase,removable,telemetry,type MapRow,type Transfer} from './packs'

export type Removal={key:string;cmd:'pack_delete'|'pack_clean';size:number;name:string}
type CardProps={
 row:MapRow
 name:string
 en:boolean
 transfer?:Transfer
 configured:boolean
 busy:boolean
 blocked:boolean
 confirm?:Removal
 ask:(action?:Removal)=>void
 remove:(action:Removal)=>void
 download:()=>void
 stop:(mode:'pause'|'restart'|'cancel')=>void
}

export function transferring(t?:Transfer){
 return !!t&&!['paused','ready','error'].includes(t.state??'')
}

export function PackageCard({row:r,name,en,transfer,configured,busy,blocked,confirm,ask,remove,download,stop}:CardProps){
 const tr=(zh:string,english:string)=>en?english:zh
 const p:Transfer|undefined=r.local?undefined:transfer??(r.partial?{state:'paused',bytes:r.partial,total:r.bytes}:undefined)
 const state=p?(p.state??'downloading'):r.local?'local':r.update?'update':r.ready?'cached':r.size?'error':'idle'
 const active=transferring(p)
 const label=p?phase(p,en):r.local?tr('外部只读','Read-only'):r.update?tr('有更新','Update available'):
  r.builtin?tr('内置','Built-in'):r.ready?tr('已就绪','Ready'):r.size?tr('待修复','Repair needed'):tr('未下载','Not installed')
 const action=state==='paused'?tr('继续','Resume'):state==='error'?tr('重试','Retry'):state==='update'?tr('更新','Update'):
  state==='idle'?tr('下载','Download'):null
 const partial=state==='paused'||(state==='error'&&!!p?.bytes)
 const canDelete=!r.local&&!active&&(removable(r)||partial)
 const redownload=!r.local&&configured&&state==='cached'
 const maintenance=(canDelete&&!blocked)||(redownload&&!busy)
 const removeLabel=partial?tr('清除断点','Clear partial'):tr('删除','Delete')
 const size=partial?(p?.bytes??0):(r.stored??r.size)+(r.partial??0)
 const more=tr('更多操作','More actions')+' '+name
 const retry=state==='retrying'
 const metrics=p?.error?packMessage(p.error,en):p&&!['ready','queued','connecting'].includes(state)
  ?telemetry(state==='downloading'?p:{...p,speed:0},en):mb(r.size+(r.partial??0)||r.bytes)
 return <article className="packCard" data-state={state}>
  <div className="packTitle"><strong>{name}</strong>
   {maintenance&&!confirm&&<Popover label={more} align="end" className="packMenu"
    trigger={<Button variant="ghost" className="packMore" aria-label={more}><Ellipsis size={18}/></Button>}>
    {redownload&&<Button variant="ghost" disabled={busy} onClick={download}><RefreshCw/>{tr('重下','Redownload')}</Button>}
    {canDelete&&<Button variant="ghost" data-danger="" disabled={blocked}
     onClick={()=>ask({key:r.key,name:removeLabel,size,cmd:partial?'pack_clean':'pack_delete'})}><Trash2/>{removeLabel}</Button>}
   </Popover>}
  </div>
  {confirm&&!r.local?<div className="packConfirm" role="group" aria-label={confirm.name+' '+name}
    onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();ask()}}}>
   <span>{r.builtin&&confirm.cmd==='pack_delete'?tr('删除缓存','Delete cached files'):confirm.name} {mb(confirm.size)}{tr('？','?')}</span>
   <div className="packConfirmButtons">
    <Button variant="secondary" autoFocus onClick={()=>ask()}>{tr('取消','Cancel')}</Button>
    <Button variant="danger" disabled={blocked} onClick={()=>remove(confirm)}>{tr('确认删除','Confirm deletion')}</Button>
   </div>
  </div>:<div className="packDetails">
   <div className="packStatus">
    <span>{state==='connecting'&&<LoaderCircle className="packSpin"/>}{label}
     {state==='downloading'&&p?.resumed&&<small>{tr('续传','Resumed')}</small>}
    </span>
    <span className="packSize">{metrics}</span>
   </div>
   {active?<div className="packControls">
    <Button variant="ghost" disabled={state!=='downloading'&&!retry} aria-label={retry?tr('立即重试','Retry now'):tr('暂停','Pause')}
     onClick={()=>stop(retry?'restart':'pause')}>{retry?<RefreshCw/>:<Pause/>}</Button>
    <Button variant="ghost" disabled={['verifying','installing','importing'].includes(state)} aria-label={tr('取消','Cancel')} onClick={()=>stop('cancel')}><X/></Button>
   </div>:action&&<Button variant={state==='update'?'primary':'secondary'} aria-label={action+' '+name} disabled={busy||!configured} onClick={download}>
    {state==='paused'&&<Play/>}{action}
   </Button>}
   {p&&(active||state==='paused')&&<div className="packTrack" role="progressbar" aria-label={name} aria-valuenow={Math.floor(fraction(p)*100)}>
    <i style={{transform:'scaleX('+fraction(p)+')'}}/>
   </div>}
  </div>}
 </article>
}
