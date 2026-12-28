export type Transfer={bytes:number;total:number}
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
