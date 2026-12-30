import {createHash,verify} from 'node:crypto'
import {readFileSync,readdirSync,writeFileSync,mkdtempSync,unlinkSync,rmdirSync,existsSync} from 'node:fs'
import {resolve} from 'node:path'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'

const cli=fileURLToPath(new URL('../node_modules/@tauri-apps/cli/tauri.js',import.meta.url))
const unpack=s=>Buffer.from(s,'base64').toString('utf8').trim().split(/\r?\n/)
export function verifyInstaller(bytes,signature,pubkey,version){
 const key=Buffer.from(unpack(pubkey)[1],'base64')
 const [,encoded,line,global]=unpack(signature)
 const sig=Buffer.from(encoded,'base64'),comment=line.slice('trusted comment: '.length)
 const publicKey={format:'der',type:'spki',key:Buffer.concat([Buffer.from('302a300506032b6570032100','hex'),key.subarray(10)])}
 if(key.length!==42||sig.length!==74||sig.toString('ascii',0,2)!=='ED'||!key.subarray(2,10).equals(sig.subarray(2,10))||
    !line.startsWith('trusted comment: ')||!comment.split('\t').includes('version:'+version)||
    !verify(null,createHash('blake2b512').update(bytes).digest(),publicKey,sig.subarray(10))||
    !verify(null,Buffer.concat([sig.subarray(10),Buffer.from(comment)]),publicKey,Buffer.from(global,'base64')))
  throw Error('Installer signature, version or configured public key mismatch')
}

export function signedInstaller(target,features='custom-protocol,slim-maps',resources){
 const {version,plugins,productName}=JSON.parse(readFileSync('src-tauri/tauri.conf.json'))
 const env={...process.env,CARGO_TARGET_DIR:target}
 const key=env.TAURI_SIGNING_PRIVATE_KEY_PATH
 if(!key&&!env.TAURI_SIGNING_PRIVATE_KEY)throw Error('Configure TAURI_SIGNING_PRIVATE_KEY_PATH or TAURI_SIGNING_PRIVATE_KEY')
 const clean={...env}
 delete clean.NORTHLINE_STORE_KEY
 for(const k of Object.keys(clean))if(k.startsWith('TAURI_SIGNING_'))delete clean[k]
 // Sign separately so the version is bound to the trusted comment. Never log signing input.
 const args=['bundle','--ci','--bundles','nsis','--features',features,'--config',JSON.stringify({bundle:{createUpdaterArtifacts:false,resources}})]
 if(spawnSync(process.execPath,[cli,...args],{env:clean,stdio:'inherit'}).status!==0)throw Error('NSIS build failed')
 const dir=resolve(target,'release/bundle/nsis')
 const files=readdirSync(dir).filter(n=>n===productName+'_'+version+'_x64-setup.exe')
 if(files.length!==1)throw Error('Expected one x64 NSIS installer for '+version)
 const file=resolve(dir,files[0])
 return sign(file,version,plugins.updater.pubkey,env)
}
function sign(file,version,key,env){
 const sign=['signer','sign','--app-version',version]
 if(!env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD)sign.push('-p','')
 const r=spawnSync(process.execPath,[cli,...sign,file],{env,stdio:'pipe',timeout:120000})
 if(r.status!==0)throw Error('Installer signing failed. Check signing key and password.')
 const bytes=readFileSync(file),signature=readFileSync(file+'.sig','utf8').trim()
 verifyInstaller(bytes,signature,key,version)
 return {version,bytes,signature}
}

// Bind channel and app version in minisign's authenticated comment.
export function signedPortable(kind,bytes,target){
 if(!['slim','store','embedded'].includes(kind)||bytes.toString('ascii',0,2)!=='MZ')throw Error('Invalid portable executable')
 const {version,plugins}=JSON.parse(readFileSync('src-tauri/tauri.conf.json'))
 const dir=mkdtempSync(resolve(target,'portable-'))
 const file=resolve(dir,'portable-'+kind+'.exe')
 try{
  writeFileSync(file,bytes,{flag:'wx'})
  const result=sign(file,version,plugins.updater.pubkey,process.env)
  if(!unpack(result.signature)[2].split('\t').includes('file:portable-'+kind+'.exe'))throw Error('Incorrect channel')
  return result
 }finally{
  for(const p of [file,file+'.sig'])if(existsSync(p))unlinkSync(p)
  rmdirSync(dir)
 }
}
