import {uiText} from './i18n'
import {useState} from 'react'
import {Shield,RefreshCw,Users,Radio} from 'lucide-react'
import {Button} from './components/ui/button'
import {TraderAvatar} from './TraderAvatar'
const traders=['Prapor','Therapist','Skier','Peacekeeper','Mechanic','Ragman','Jaeger','Ref']
import type {Log} from './types'
import type {identity,Game,Side,Profile} from './profile'
export function ProfilePage({game,choose,value:v,save,identity:i,log,sync}:{game:Game;choose:(g:Game)=>void;value:Profile;save:(v:Profile)=>void;identity:ReturnType<typeof identity>;log:Log;sync:()=>Promise<void>}){
 const [feedback,note]=useState('')
 const [pending,busy]=useState(false)
 return <main className="consolePage scroll"><div className="accountGrid">
 <div><section><h2><Shield/>{uiText("基础档案")} <small>{i.side}</small></h2>
 <label>{uiText("游戏模式")}</label><div className="seg">{(['PvE','PvP'] as Game[]).map(g=><Button key={g} aria-pressed={game===g} onClick={()=>choose(g)}>{g}</Button>)}</div>
 <label>{uiText("PMC 阵营")}</label><div className="seg sides">{(['自动探测','BEAR','USEC','全部'] as Side[]).map(side=><Button key={side} aria-pressed={v.side===side} onClick={()=>save({...v,side})}>{uiText(side)}</Button>)}</div>
 <div className="evidence">{uiText("专属任务")} <b>BEAR {i.bear}</b><b>USEC {i.usec}</b>{uiText(!!i.bear&&!!i.usec&&'记录冲突')}</div>
 <div className="numbers"><label>{uiText("PMC 等级")}<input aria-label={uiText("PMC 等级")} type="number" min="1" max="100" placeholder={uiText("未设")} value={v.pmc??''} onChange={e=>save({...v,pmc:e.target.value?Math.min(100,Math.max(1,Math.trunc(e.target.valueAsNumber))):undefined})}/></label>
 <label>{uiText("Fence 声望")}<input aria-label={uiText("Fence 声望")} type="number" step="any" key={game} placeholder={uiText("未设")} defaultValue={v.standing} onChange={e=>save({...v,standing:e.target.value?e.target.valueAsNumber:undefined})}/></label></div>
 </section>
 <section><h2><Radio/>{uiText("日志进度")} <small>{uiText(log.at?'已同步':'未接入')}</small></h2>
 {log.at?<><time>{new Date(log.at).toLocaleString('zh-CN',{hour12:false})}</time>
 <div className="totals">{[['命中任务',i.count],['已完成',log.done.length],['进行中',log.active.length]].map(([text,n])=><div key={text}><b>{uiText(n)}</b>{uiText(text)}</div>)}</div>
 <Button className="resync" disabled={pending} onClick={async()=>{busy(true);try{await sync();note('已刷新')}catch{note('同步失败')}finally{busy(false)}}}><RefreshCw/>{uiText(pending?'同步中':'同步日志')} <span role="status">{feedback}</span></Button></>:<p>{uiText("当前日志源仅含 PvE 快照")}</p>}
 </section></div>
 <section className="merchantSheet"><h2><Users/>{uiText("商人好感等级")} <span className="batchLL"><Button onClick={()=>save({...v,ll:Object.fromEntries(traders.map(name=>[name,4]))})}>{uiText("全设 LL4")}</Button><Button disabled={!Object.keys(v.ll).length} onClick={()=>save({...v,ll:{}})}>{uiText("清空")}</Button></span></h2><div className="merchantGrid">
 {traders.map(name=><div className="traderRow" key={name}><TraderAvatar name={name}/><strong>{uiText(name)}</strong><div className="seg">{[1,2,3,4].map(n=><Button key={n} aria-label={uiText(name+' LL'+n)} aria-pressed={v.ll[name]===n} onClick={()=>{const ll={...v.ll};if(ll[name]===n)delete ll[name];else ll[name]=n;save({...v,ll})}}>LL{uiText(n)}</Button>)}</div></div>)}
 </div></section></div></main>
}
