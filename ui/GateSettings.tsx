import {uiText} from './i18n'
import {checks,type Levels} from './advance'
import type {Task} from './types'
export function GateBadges({task,levels}:{task:Task;levels:Levels}){
 const [pmc,...list]=checks(task,levels)
 const ll=list.filter(x=>x.label.startsWith('LL')),rep=list.find(x=>!x.label.startsWith('LL'))
 const top={label:'LL'+(task.ll||1),pass:ll.some(x=>x.pass===false)?false:ll.some(x=>x.pass===null)?null:true}
 return <span className="gateBadges" title={[pmc,...list].map(g=>g.description).join('\n')}>
 {[pmc,top,...(rep?[{...rep,label:'声望'}]:[])].map(g=><span key={g.label} data-pass={String(g.pass)}>{uiText(g.label)}</span>)}</span>
}
