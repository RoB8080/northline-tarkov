import type {Game} from './profile.ts'
import type {Log} from './types.ts'

export const blank:Log={at:'',done:[],active:[],objectives:[]}
export type Sync=(()=>Promise<void>)|undefined
export type Scan={mode:Game;log:Log}

// A scan is authoritative for that mode only. A union would revive failed quests
// and completions from before a profile reset.
export function currentLog(scan:Scan|undefined,mode:Game):Log{
 return scan?.mode===mode?scan.log:blank
}
export function logLabel(log:Log,en:boolean){
 const n=log.events??0
 switch(log.status){
 case 'missing':return en?'Logs not found. Choose the Logs folder in Settings.':'未找到日志，请在右上角设置中选择 Logs 文件夹'
 case 'unreadable':return en?'Cannot read Logs. Check the folder and permissions in Settings.':'无法读取日志，请在设置中检查目录和权限'
 case 'empty':return en?'No sessions here. Select the parent Logs folder in Settings.':'未找到会话，请在设置中选择包含 log_ 子目录的 Logs 文件夹'
 case 'noMode':return en?'No sessions logged for this mode':'未检测到该模式的日志记录'
 case 'noEvents':return en?'No verified task events for this mode':'该模式暂无可核验的任务事件'
 case 'error':return en?'Scan failed. Previous progress retained.':'扫描失败，已保留上次进度'
 case 'ok':return en?n+(n===1?' task event':' task events'):n+' 条任务事件'
 default:return log.at?(en?'Imported snapshot':'已导入快照'):(en?'Scanning…':'扫描中…')
 }
}
