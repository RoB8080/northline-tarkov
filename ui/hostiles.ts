export const factions={
 boss:['Boss','Boss','#E0524B'],
 raider:['掠夺者','Raiders','#D98A3C'],
 rogue:['游荡者','Rogues','#5EA3C9'],
 cultist:['邪教徒','Cultists','#9B72CF'],
 black:['黑狐','Black Division','#E6EAF0'],
 af:['守军','AF','#B7C29A'],
 untar:['赛季 UNTAR','Seasonal UNTAR','#38A3E8']
} as const
export type Faction=keyof typeof factions
export type Hostile=[number,number,number,string]
export const forceKeys=Object.keys(factions) as Faction[]
const roles:Record<string,Faction>={
 bossBully:'boss',bossKnight:'boss',bossTagilla:'boss',bossSanitar:'boss',bossZryachiy:'boss',
 bossPartisan:'boss',bossBoar:'boss',bossGluhar:'boss',bossKojaniy:'boss',bossKolontay:'boss',
 bossKilla:'boss',bossTagillaAgro:'boss',bossWedge:'boss',bossWedgeLab:'boss',bossBullyBlackDiv:'boss',
 bossPovadyr:'boss',followerPovadyr:'boss',
 Sentry:'af',vsRF:'af',vsRFSniper:'af',PmcBot:'raider',ExUsec:'rogue',exUsecFree:'rogue',sectantPriest:'cultist',
 blackDivision:'black',pmcBotBlackDiv:'black',
 untarPatrolman:'untar',untarQRF:'untar',untarSecurity:'untar',untarSniper:'untar'
}
export function forceOf(id:string,mode:string){
 const k=Object.hasOwn(roles,id)?roles[id]:undefined
 return k==='untar'&&mode!=='pvp-season'?undefined:k
}
// A location may be shared by multiple roles. Keep the surveyed XYZ as its identity.
export function forceRows(rows:Hostile[],mode:string){
 const result=Object.fromEntries(forceKeys.map(k=>[k,0])) as Record<Faction,number>
 const groups=rows.map(([x,y,z,ids])=>{
  const byType=new Map<Faction,string[]>()
  for(const id of ids.split(' / ')){
   const k=forceOf(id,mode)
   if(!k)continue
   if(!byType.has(k)){result[k]++;byType.set(k,[])}
   byType.get(k)!.push(id)
  }
  return {x,y,z,byType}
 })
 return {counts:result,groups}
}
