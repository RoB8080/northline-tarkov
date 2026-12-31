// Keep guide text independent of the thumbnail budget. Cache failures must not
// prevent a visit, even in a private WebView or on a full disk.
const day=86400000
export const ttl=7*day
type Store='articles'|'pictures'
type Entry<T>={time:number;size:number;data:T}
export type Cache<T>={get:(key:string)=>Promise<Entry<T>|undefined>;put:(key:string,item:Entry<T>)=>Promise<void>}
let connection:Promise<IDBDatabase>|undefined
function db(){
 if(!connection){
  connection=new Promise<IDBDatabase>((resolve,reject)=>{
   const req=indexedDB.open('northline.wiki',1)
   req.onupgradeneeded=()=>{
    for(const store of ['articles','pictures'])req.result.createObjectStore(store).createIndex('time','time')
   }
   req.onsuccess=()=>{
    req.result.onversionchange=()=>{req.result.close();connection=undefined}
    resolve(req.result)
   }
   req.onerror=req.onblocked=()=>reject(Error('cache unavailable'))
  })
  connection.catch(()=>{connection=undefined})
 }
 return connection
}
export function storage<T>(name:Store):Cache<T>{
 return {
  async get(key){
   const base=await db()
   return new Promise((resolve,reject)=>{
    const req=base.transaction(name).objectStore(name).get(key)
    req.onsuccess=()=>resolve(req.result)
    req.onerror=()=>reject(req.error)
   })
  },
  async put(key,item){
   const base=await db()
   return new Promise<void>((resolve,reject)=>{
    const tx=base.transaction(name,'readwrite'),store=tx.objectStore(name)
    tx.oncomplete=()=>resolve()
    tx.onabort=()=>reject(tx.error)
    store.put(item,key)
    // Prune in the same transaction. IndexedDB blobs are handles, not decoded bitmaps.
    const req=store.index('time').openCursor(null,'prev')
    let count=0,bytes=0
    const articles=name==='articles'
    req.onsuccess=()=>{
     const cur=req.result
     if(!cur)return
     const {time,size}=cur.value
     if(!Number.isFinite(size)||size<=0||time>Date.now()||Date.now()-time>30*day||
       count>=(articles?128:400)||bytes+size>(articles?8:80)*1024*1024)cur.delete()
     else{count++;bytes+=size}
     cur.continue()
    }
   })
  }
 }
}

// Schema changes should not strand offline readers. Check the old key only
// after the current entry and network have both failed, without promoting it.
export async function legacyCopy<T>(cache:Cache<T>,key:string,valid:(data:T)=>boolean){
 const saved=await cache.get(key).catch(()=>undefined)
 const age=saved?Date.now()-saved.time:Infinity
 if(saved&&age>=0&&age<=30*day&&valid(saved.data))return {data:saved.data,source:'stale' as const}
}

export async function cached<T>(cache:Cache<T>,key:string,refresh:boolean,load:()=>Promise<T>,
 valid:(data:T)=>boolean,size:(data:T)=>number){
 const saved=await cache.get(key).catch(()=>undefined)
 const age=saved?Date.now()-saved.time:Infinity
 const old=saved&&age>=0&&age<=30*day&&valid(saved.data)?saved.data:undefined
 if(!refresh&&old!==undefined&&age<ttl)return {data:old,source:'cache' as const}
 try{
  const data=await load()
  if(!valid(data))throw Error('invalid response')
  await cache.put(key,{data,size:size(data),time:Date.now()}).catch(()=>{})
  return {data,source:'online' as const}
 }catch(error){
  if(old!==undefined)return {data:old,source:'stale' as const}
  throw error
 }
}
