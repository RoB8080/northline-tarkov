import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
const result=spawnSync(process.env.PYTHON||'python',['-B','-I',fileURLToPath(new URL('import_map_pack.py',import.meta.url)),...process.argv.slice(2)],{stdio:'inherit',windowsHide:true})
process.exitCode=result.status??1