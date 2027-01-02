import {recipeBreakdown,type Quotes} from './craft-plan'
import type {Catalog,Entry,Recipe} from './item-index'
import './recipe-profit.css'

type Props={recipe:Recipe;prices:Quotes;data:Catalog;byId:Map<string,Entry>;lang:0|1}
const rub=(n:number|null)=>n==null?'—':'₽'+n.toLocaleString('en-US',{maximumFractionDigits:2})

// Keep the itemized view inside the lazy tooltip, out of the craft list render.
export function RecipeProfitTip({recipe,prices,data,byId,lang}:Props){
 const t=(zh:string,en:string)=>lang?en:zh
 const name=(id:string)=>byId.get(id)?.name[lang]??data.recipes?.questNames[id]?.[lang]??id
 const {inputs,output,missing,opportunity,cost,estimate}=recipeBreakdown(recipe,prices)
 const batch=recipe.duration==null||recipe.duration>0?estimate?.batch:undefined
 function line(row:typeof output,index:number,product=false){
  const {id,count,price,total}=row
  const source=!price?t('缺报价','Missing price'):price.trader?
   product?t('商人回收','Trader resale'):t('商人回收估算','Trader estimate'):t('跳蚤','Flea')
  return <span className="quoteLine" key={index} data-source={!price?'missing':price.trader?'trader':'flea'}>
   <span>{name(id)}</span><b>{rub(total)}</b>
   <small>{source}{price&&'  '+rub(price.unit)} × {count}</small>
  </span>
 }
 return <span className="profitTip">
  <span className="quoteHeading">{t('材料成本','Material cost')}<b>{rub(cost)}</b></span>
  {inputs.map((row,index)=>row.tool?
   <span key={index} className="quoteExcluded">{name(row.id)} × {row.count}  {t('工具不消耗','Tool kept')}</span>:line(row,index))}
  {recipe.questItems?.map(id=><span key={id} className="quoteExcluded">{name(id)}  {t('任务专材，无法计价','Quest item, not valued')}</span>)}
  <span className="quoteHeading">{t('产出估值','Output value')}</span>
  {line(output,-1,true)}
  <span className="quoteHeading">{t('每批预估收益','Est. profit per batch')}
   <b data-sign={batch==null?undefined:Math.sign(batch)}>{batch==null?'—':(batch<0?'−':batch>0?'+':'')+rub(Math.abs(batch))}</b>
  </span>
  {opportunity&&<span className="quoteNote">{t('含机会成本估算，缺跳蚤价的材料按最高商人回收价计。','Includes opportunity cost at the best trader resale price when flea prices are unavailable.')}</span>}
  {!missing.length&&!recipe.questItems?.length&&batch==null&&<span>{t('无可估算的制作批次','No eligible production batch')}</span>}
  <span className="quoteExcluded">{t('未扣手续费与燃料。','Excludes fees and fuel.')}</span>
 </span>
}
