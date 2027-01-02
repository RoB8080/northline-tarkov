export function requirements(tasks){
 const rows=[]
 for(const task of tasks){
  const found=task.goals.filter(o=>o.type==='findItem'&&o.itemIds?.length)
  const ref=o=>o&&({id:o.id,optional:!!o.optional})
  function add(find,give){
   const o=give??find
   rows.push({taskId:task.id,kind:'item',itemIds:o.itemIds,count:o.count,consumeCount:give?.count??0,
    foundInRaid:!!(give?.fir||find?.fir),find:ref(find),give:ref(give)})
  }
  for(const give of task.goals.filter(o=>o.type==='giveItem'&&o.itemIds?.length)){
   const i=found.findIndex(o=>o.count===give.count&&o.itemIds.length===give.itemIds.length&&o.itemIds.every(id=>give.itemIds.includes(id)))
   add(i<0?undefined:found.splice(i,1)[0],give)
  }
  for(const find of found)add(find)
  // A placement consumes one choice per objective, even when multiple sites accept the same item.
  const placed=new Set()
  for(const goal of task.goals){
   if(goal.type!=='plantItem'||!goal.itemIds?.length||placed.has(goal.id))continue
   placed.add(goal.id)
   rows.push({taskId:task.id,kind:'item',itemIds:[...new Set(goal.itemIds)],count:goal.count,
    consumeCount:goal.count,foundInRaid:!!goal.fir,plant:ref(goal)})
  }
 }
 return rows
}
