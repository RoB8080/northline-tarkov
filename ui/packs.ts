export type Transfer={bytes:number;total:number;key?:string;state?:string;speed?:number;eta?:number;resumed?:boolean;retry?:number;error?:string}
export type MapCore={invoke:<T>(cmd:string,args?:object)=>Promise<T>;Channel?:new()=>{onmessage:(p:Transfer)=>void}}
export const mb=(n:number)=>(n/1e6).toFixed(1)+' MB'
export const transferLabel=(p:Transfer)=>mb(p.bytes)+' / '+mb(p.total)
export function packMessage(code:string,en:boolean){
 const messages:Record<string,string[]>={
  offline:['离线或未配置下载源，请将地图包放入程序旁的 maps 文件夹。','Offline or no download source. Place map files in maps beside Northline.'],
  cancel:['下载已取消','Download cancelled'],
  version:['地图版本不匹配，请更新应用。','Map version mismatch. Update Northline.'],
  hash:['文件校验失败，请重试。','Integrity check failed. Retry the download.'],
  disk:['无法访问地图缓存，请检查空间与权限。','Check free space and cache folder permissions.'],
  busy:['已有下载进行中','Download in progress'],
  network:['下载失败，请检查网络后重试。','Download failed. Check your connection and retry.']
 }
 return (messages[code]??messages.network)[Number(en)]
}
export async function ensurePack(core:MapCore|undefined,key:string,force:boolean,signal:AbortSignal,update:(p:Transfer)=>void){
 if(!core?.Channel)return
 const id=crypto.randomUUID()
 const progress=new core.Channel()
 progress.onmessage=p=>{if(!signal.aborted)update(p)}
 const stop=()=>void core.invoke('pack_cancel',{id}).catch(()=>{})
 signal.throwIfAborted()
 signal.addEventListener('abort',stop,{once:true})
 try{
  await core.invoke('pack_get',{id,key,force,progress})
  if(signal.aborted)throw 'cancel'
 }finally{signal.removeEventListener('abort',stop)}
}

export function phase(p:Transfer,en:boolean){
 const retry=p.retry??1, wait=[0,.5,1.5,3][retry]
 const text:Record<string,string[]>={
 connecting:['正在连接','Connecting'],paused:['已暂停','Paused'],queued:['等待下载','Queued'],
 verifying:['校验完整性','Verifying SHA-256'],installing:['正在安装','Installing'],importing:['导入本地包','Importing'],
 downloading:['下载中','Downloading'],retrying:['重试 '+retry+'/3　'+wait+'s','Retry '+retry+'/3　'+wait+'s'],
 ready:['最新','Current'],error:['失败','Failed']
 }
 return (text[p.state??'downloading']??text.downloading)[Number(en)]
}
export function telemetry(p:Transfer,en:boolean){
 const speed=p.speed??0
 return (p.bytes/1e6).toFixed(1)+' / '+mb(p.total)+(speed?'　'+(speed>=1e6?mb(speed):Math.round(speed/1000)+' KB')+'/s':'')+(p.eta!=null&&speed?'　'+(en?'ETA ':'剩余 ')+p.eta+'s':'')
}
export function fraction(p:Transfer){return Math.min(1,Math.max(0,p.bytes/Math.max(1,p.total)))}
