const project='RoB8080/northline-tarkov'
export const repository='https://github.com/'+project
export const latest=repository+'/releases/latest'
export const downloads=['Northline-Setup.exe','northline.exe','SHA256SUMS.txt'].map(name=>({name,url:latest+'/download/'+name}))
export async function releaseInfo(signal:AbortSignal){
 try{
  const res=await fetch('https://api.github.com/repos/'+project+'/releases/latest',{credentials:'omit',referrerPolicy:'no-referrer',signal})
  if(!res.ok)return
  const {tag_name:tag,published_at:date}=await res.json()
  if(typeof tag!=='string'||typeof date!=='string'||!Number.isFinite(Date.parse(date)))return
  const version=tag.match(/\d+\.\d+\.\d+(?:-[\w.-]+)?/)?.[0]
  if(version)return {tag,version,date:new Date(date),unsigned:/unsigned/i.test(tag)}
 }catch{/* Anonymous API requests may be rate limited. Direct links are independent. */}
}
