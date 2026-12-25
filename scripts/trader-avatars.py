"""Fetch all journal portraits in one batch. Existing assets stay offline by default."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlparse
import hashlib, json, subprocess, sys

root = Path(__file__).resolve().parents[1]
folder = root / 'public/traders'
manifest = folder / 'manifest.json'
folder.mkdir(exist_ok=True)
names = {t['trader'] for t in json.loads((root / 'maps/tasks.json').read_bytes())}
cache = json.loads(manifest.read_bytes()) if manifest.exists() else {}

def fetch(url):
    origin = urlparse(url)
    if origin.scheme != 'https' or origin.hostname not in {'assets.tarkov.dev','json.tarkov.dev'}:
        raise ValueError('Unexpected trader asset host')
    return subprocess.check_output(['curl.exe','--fail','-sS','-L','--proto','=https',
                                    '--max-time','40','--retry','2','-A','Northline/1.0',url])

def digest(data):
    return hashlib.sha256(data).hexdigest()

if '--refresh' not in sys.argv and set(cache)==names and all(
        (folder / a['file']).is_file() and digest((folder / a['file']).read_bytes())==a['sha256']
        for a in cache.values()):
    print('Verified offline:', len(cache))
    sys.exit(0)
source = 'https://json.tarkov.dev/pve/traders'
meta = root / '.local/trader-source.json'
if not meta.exists() or '--refresh' in sys.argv:
    meta.parent.mkdir(exist_ok=True)
    meta.write_bytes(fetch(source))
raw = json.loads(meta.read_bytes())
d = raw['data']
traders = d.get('traders',d) if isinstance(d,dict) else d
if isinstance(traders,dict):
    traders = list(traders.values())
lookup = {t['id'][:8]:t for t in traders}
ids = {'Prapor':'54cb50c7','Therapist':'54cb5777','Fence':'579dc571','Skier':'58330581',
       'Peacekeeper':'5935c25f','Mechanic':'5a7c2eca','Ragman':'5ac3b934','Jaeger':'5c0647fd',
       'Lightkeeper':'638f541a','Ref':'6617beea','BTR Driver':'656f0f98'}
def download(name):
    trader = lookup[ids[name]]
    url = trader.get('imageLink') or trader.get('image4xLink')
    if not url: raise ValueError((name,list(trader)))
    data = fetch(url)
    if data[:4]==b'RIFF' and data[8:12]==b'WEBP': ext='.webp'
    else: raise ValueError(name+' invalid image')
    filename = name.lower().replace(' ','-')+ext
    print(name,filename,len(data))
    return name,dict(file=filename,url=url,sha256=digest(data)),data
with ThreadPoolExecutor(max_workers=5) as pool:
    batch = list(pool.map(download,sorted(names)))
if len(set(info['sha256'] for _,info,_ in batch))!=len(names):
    raise ValueError('Duplicate portraits')
for _,info,data in batch:
    (folder / info['file']).write_bytes(data)
manifest.write_text(json.dumps({n:i for n,i,_ in batch},indent=2)+'\n',encoding='utf8')
