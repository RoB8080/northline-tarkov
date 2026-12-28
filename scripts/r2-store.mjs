import {createHmac} from 'node:crypto'
import {hash} from './distribution-assets.mjs'

const sign=(key,data)=>createHmac('sha256',key).update(data).digest()
const encode=s=>encodeURIComponent(s).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase())
const mime=key=>key.endsWith('.html')?'text/html; charset=utf-8':key.endsWith('.json')?'application/json':key.endsWith('.txt')?'text/plain; charset=utf-8':key.endsWith('.zip')?'application/zip':'application/octet-stream'

// Path-style S3 API. No credentials on the command line, no redirect following.
export function store(env=process.env,send=fetch){
 const {R2_ENDPOINT:endpoint,R2_BUCKET:bucket,R2_ACCESS_KEY_ID:id,R2_SECRET_ACCESS_KEY:secret,R2_REGION:region='auto'}=env
 if(!/^https:\/\/[\w.-]+(:\d+)?\/?$/.test(endpoint)||!bucket||!/^[-\w.]+$/.test(bucket)||/^\.{1,2}$/.test(bucket)||!id||!secret)throw Error('Require R2_ENDPOINT (HTTPS origin), R2_BUCKET, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY')
 const {origin,host}=new URL(endpoint)
 async function request(method,key,body,extra={},query={}){
  const date=new Date().toISOString().replace(/[-:]|\.\d{3}/g,''),day=date.slice(0,8)
  const scope=day+'/'+region+'/s3/aws4_request'
  const path='/'+bucket+'/'+key.split('/').map(encode).join('/')
  const params=Object.keys(query).sort().map(k=>k+'='+encode(query[k])).join('&')
  const digest=hash(body??'')
  const headers={host,'x-amz-content-sha256':digest,'x-amz-date':date,...extra}
  if(body)headers['x-amz-meta-sha256']=digest
  const names=Object.keys(headers).sort()
  const canonical=[method,path,params,names.map(k=>k+':'+headers[k]+'\n').join(''),names.join(';'),digest].join('\n')
  const signingKey=[day,region,'s3','aws4_request'].reduce(sign,'AWS4'+secret)
  const signature=sign(signingKey,['AWS4-HMAC-SHA256',date,scope,hash(canonical)].join('\n')).toString('hex')
  headers.authorization='AWS4-HMAC-SHA256 Credential='+id+'/'+scope+', SignedHeaders='+names.join(';')+', Signature='+signature
  const response=await send(origin+path+(params?'?'+params:''),{method,body,headers,redirect:'error',signal:AbortSignal.timeout(600000)})
  if(response.status===404&&(method==='HEAD'||method==='GET'&&key))return null
  if(!response.ok)throw Error(method+' '+key+' HTTP '+response.status)
  return response
 }
 return {
  async get(key){return (await request('GET',key))?.text()},
  async head(key){return (await request('HEAD',key))?.headers.get('x-amz-meta-sha256')},
  async put(key,data,cache){await request('PUT',key,data,{'cache-control':cache,'content-type':mime(key)})},
  async remove(key){await request('DELETE',key)},
  async list(prefix){
   const keys=[],query={'list-type':'2',prefix,'encoding-type':'url'}
   for(;;){
    const xml=await (await request('GET','',undefined,{},query)).text()
    for(const [,key] of xml.matchAll(/<Key>([^<]*)<\/Key>/g))keys.push(decodeURIComponent(key))
    if(!xml.includes('<IsTruncated>true</IsTruncated>'))return keys
    const token=xml.match(/<NextContinuationToken>([^<]+)</)?.[1]
    if(!token||query['continuation-token']===token)throw Error('Invalid pagination')
    query['continuation-token']=token.replaceAll('&amp;','&')
   }
  }
 }
}
