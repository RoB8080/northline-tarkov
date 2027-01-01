import type {ClockRow} from '../raid-clock.ts'
export function clockRow(line:string,file:string):ClockRow|undefined{
 const m=/^([\d .:-]{23})\|[^|]*\|[^|]*\|(application|output|backend)\|(.+)$/.exec(line)
 if(!m||m[2]!==file)return
 const [,stamp,channel,msg]=m
 if(channel==='backend'&&msg.includes('userMatchOver')||channel==='application'&&msg.startsWith('Disconnected'))return [stamp,'end','']
 if(channel==='application'){
  if(msg.startsWith('Matching with group id'))return [stamp,'matching','']
  if(msg.startsWith('MatchingCompleted'))return [stamp,'matched','']
  if(msg.startsWith('Transit reconnect'))return [stamp,'transit','']
  if(msg.startsWith('TRACE-NetworkGameCreate')&&msg.includes('RaidMode: Online'))return [stamp,'online','']
  if(msg.startsWith('Session mode: '))return [stamp,'mode',msg.slice(14).trim()]
  const scene=/^scene preset path:maps\/([\w.-]+\.bundle|factory4_(?:day|night)|sandbox(?:_high)?)(?=\s|$)/i.exec(msg)
  if(scene)return [stamp,'scene',scene[1]]
  if(msg.startsWith('GameStarted:'))return [stamp,'start',/real:([0-9.]+)/.exec(msg)?.[1]??'']
  if(msg.startsWith('PrepareSelectedProfileLocally'))return [stamp,'profile','']
 }else if(channel==='output'&&msg.startsWith('GameTimer ')){
  return [stamp,'timer',msg.slice(10,330)]
 }else if(channel==='backend'&&msg.startsWith('<--- Response HTTPS')){
  if(msg.includes('/client/match/local/start'))return [stamp,'local','']
  if(msg.includes('/client/match/local/end'))return [stamp,'end','']
  if(msg.includes('/client/game/profile/list'))return [stamp,'list','']
 }
}
