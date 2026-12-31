import {PageShell,PageBody,PageMain} from './PageShell'
import {Popover} from './components/ui/popover'
import {AlertDialog} from './components/ui/alert-dialog'
import {SegmentedControl} from './components/ui/tabs'
import {Field} from './components/ui/field'
import {LogSync} from './LogSync'
import type {Sync} from './log-sync'
import {uiText} from './i18n'
import {useRef} from 'react'
import {Shield,Users,Radio,Ellipsis,RotateCcw,Eraser} from 'lucide-react'
import {Button} from './components/ui/button'
import {TraderAvatar} from './TraderAvatar'
const traders=['Prapor','Therapist','Skier','Peacekeeper','Mechanic','Ragman','Jaeger','Ref']
import type {Log} from './types'
import {useLocale} from './Language'
import {modeName,modes,type identity,type Game,type Profile} from './profile'
export function ProfilePage({game,choose,reset,value:v,save,identity:i,inferred,log,sync}:{inferred:number;reset:()=>void;game:Game;choose:(g:Game)=>void;value:Profile;save:(v:Profile)=>void;identity:ReturnType<typeof identity>;log:Log;sync:Sync}){
 const en=useLocale()==='en'
 const mode=modeName(game,en)
 const more=en?'More actions':'更多操作'
 const clear=en?'Clear trader levels':'清空商人等级'
 const {roots,...summary}=log
 const standing=useRef<HTMLInputElement>(null)
 return <PageShell className="consolePage">
 <PageBody><PageMain><div className="accountGrid">
 <div className="profileStack"><section>
 <div className="accountHead"><h2><Shield/>{uiText("基础档案")}</h2>
 <Popover align="end" label={more} className="recordMenu" trigger={<Button variant="ghost" id="profile-more" aria-label={more}><Ellipsis size={18}/></Button>}>
  <AlertDialog trigger={<Button variant="ghost" id="reset-progress"><RotateCcw size={15}/>{en?'Reset progress':'重置进度'}</Button>}
   title={en?'Reset '+mode+' progress?':'重置 '+mode+' 进度？'}
   description={en?'Clear manual tasks, hideout levels, character and trader settings for '+mode+' only. Raid logs are kept.':'仅清空 '+mode+' 的手动任务、藏身处等级、角色和商人设置。保留战局日志。'}
   cancelLabel={en?'Cancel':'取消'} confirmLabel={en?'Reset progress':'确认重置'}
   onConfirm={()=>{reset();if(standing.current)standing.current.value=''}}/>
 </Popover></div>
 <label>{uiText("游戏模式")}</label><SegmentedControl className="profileModes" label={uiText("游戏模式")} value={game} onChange={choose} options={modes.map(g=>[g,modeName(g,en)])}/>
 <label>{uiText("PMC 阵营")}</label>
 <div className="factionRow">
  <SegmentedControl className="sides" label={uiText('PMC 阵营')} value={v.side==='全部'?null:v.side} onChange={side=>save({...v,side})} options={[["自动探测",en?'Auto':'自动'],['BEAR','BEAR'],['USEC','USEC']]}/>
 </div>
 <div className="sideSource">{v.side==='自动探测'?(en?'Detected from faction quests':'由阵营专属任务自动探测'):v.side==='全部'?(en?'All factions (saved setting)':'原设置保留全部阵营'):(en?'Manual selection':'手动指定')}　{uiText(i.side)}</div>
 <div className="evidence">{uiText("专属任务")} <b>BEAR {i.bear}</b><b>USEC {i.usec}</b>{uiText(!!i.bear&&!!i.usec&&'记录冲突')}</div>
 <div className="numbers"><label>{uiText("PMC 等级")}<Field aria-label={uiText("PMC 等级")} type="number" min="1" max="100" placeholder={uiText("未设")} value={v.pmc??''} onChange={e=>save({...v,pmc:e.target.value?Math.min(100,Math.max(1,Math.trunc(e.target.valueAsNumber))):undefined})}/></label>
 <label>{uiText("Fence 声望")}<Field aria-label={uiText("Fence 声望")} type="number" step="any" placeholder={uiText("未设")} ref={standing} defaultValue={v.standing} onChange={e=>save({...v,standing:e.target.value?e.target.valueAsNumber:undefined})}/></label></div>
 </section>
 <section className="progressSheet">
 <div className="accountHead"><h2><Radio/>{uiText("日志进度")} <small>{mode}</small></h2></div>
 <div className="totals">{[
  [en?'Completed':'已完成',log.done.length],
  [en?'Inferred':'推导完成',inferred],
  [en?'Active':'进行中',log.active.length],
  [en?'Failed':'失败',log.failed?.length??0]
 ].map(([text,n])=><div key={text}><b>{n}</b>{text}</div>)}</div>
 {inferred>0&&<p>{en?'Inferred from later quests, excluded from completed.':'推导完成来自后续任务，不计入已完成。'}</p>}
 {!!log.at&&<time>{en?'Latest event':'最近事件'}　{new Date(log.at).toLocaleString(en?'en-US':'zh-CN',{hour12:false})}</time>}
 <LogSync log={summary} sync={sync} place="profile"/>
 {!!roots?.length&&<details><summary>{en?'Log folders':'日志目录'}</summary>{roots.map(path=><code key={path}>{path}</code>)}</details>}
 </section></div>
 <section className="merchantSheet">
 <div className="accountHead"><h2><Users/>{uiText("商人好感等级")}</h2>
 <div className="batchLL">
  <Button variant="secondary" size="sm" onClick={()=>save({...v,ll:Object.fromEntries(traders.map(name=>[name,4]))})}>{uiText("全设 LL4")}</Button>
  <Popover align="end" label={more} className="recordMenu" trigger={<Button variant="ghost" id="trader-more" aria-label={more}><Ellipsis size={18}/></Button>}>
   <AlertDialog trigger={<Button variant="ghost" id="clear-traders" disabled={!Object.keys(v.ll).length}><Eraser size={15}/>{clear}</Button>}
    title={clear+(en?'?':'？')} description={en?'Remove saved loyalty levels for '+mode+' only. Other progress is kept.':'仅清空 '+mode+' 的商人好感等级设置，保留其他进度。'}
    cancelLabel={en?'Cancel':'取消'} confirmLabel={en?'Clear levels':'确认清空'} onConfirm={()=>save({...v,ll:{}})}/>
  </Popover>
 </div></div>
 <div className="merchantGrid">
 {traders.map(name=><div className="traderRow" key={name}><TraderAvatar name={name}/><strong>{uiText(name)}</strong><div className="loyaltyLevels">{[1,2,3,4].map(n=><Button key={n} aria-label={uiText(name+' LL'+n)} aria-pressed={v.ll[name]===n} onClick={()=>{const ll={...v.ll};if(ll[name]===n)delete ll[name];else ll[name]=n;save({...v,ll})}}>LL{uiText(n)}</Button>)}</div></div>)}
 </div></section></div></PageMain></PageBody>
 </PageShell>
}
