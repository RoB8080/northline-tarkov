"""Single opt-in network stage. All compilation is local."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import json, re, subprocess, urllib.parse
root=Path("sources")
repo='the-hideout/tarkov-dev-svg-maps'
def fetch(job):
    name,url,header=job
    path=root/name
    if path.is_file():return True
    path.parent.mkdir(parents=True,exist_ok=True)
    part=path.with_suffix('.partial')
    result=subprocess.run(['curl.exe','-fsL','--max-time','28','--retry','1','--max-filesize','33554432','-A','Mozilla/5.0 Northline/0.3','-o',str(part),url])
    if result.returncode or not part.exists():return False
    data=part.read_bytes()
    if header not in data[:4096] or b'<!ENTITY' in data:return False
    if name.endswith('.json'):json.loads(data)
    part.replace(path)
    return True
def batch(jobs):
    with ThreadPoolExecutor(8) as pool:
        print(len(jobs),sum(pool.map(fetch,jobs)),flush=True)
if __name__=='__main__':
    base='https://assets.tarkov.dev/maps/'
    batch([('atlas-'+k+'.svg',base+'svg/'+k+'.svg',b'<svg') for k in ('Factory','Interchange','Shoreline','Reserve')]+[
        ('svg-tree.json',f'https://api.github.com/repos/{repo}/git/trees/main?recursive=1',b'"tree"'),
        ('regions-meta.json','https://raw.githubusercontent.com/the-hideout/tarkov-dev/main/src/data/maps.json',b'normalizedName')])
    tree=root/'svg-tree.json'
    entries=[f['path'] for f in json.loads(tree.read_bytes())['tree'] if f['path'].endswith('.svg')] if tree.exists() else []
    print(entries[:30])
    jobs=[]
    for k in ('Factory','Interchange','Shoreline','Reserve','Lab','Labyrinth'):
        candidates=[e for e in entries if re.fullmatch('(the)?'+k+'s?',re.sub('[^a-zA-Z]','',Path(e).stem),re.I)]
        if candidates:
            jobs.append(('atlas-'+k+'.svg',f'https://raw.githubusercontent.com/{repo}/main/'+urllib.parse.quote(min(candidates,key=len)),b'<svg'))
        elif k.startswith('Lab'):
            jobs.append(('atlas-'+k+'.svg',base+'svg/'+k+'.svg',b'<svg'))
    batch(jobs)
    jobs=[]
    for key,layers,z,n in [('Lab',['labs_v4/1st','labs_v4/2nd','labs_v4/technical'],3,8),('Labyrinth',['labyrinth/main'],3,8)]:
        # Tile projection remains the canonical fallback until SVG bounds are published.
        for layer in layers:
            for x in range(n):
                for y in range(n):
                    file=f'{layer}/{z}/{x}/{y}.png'
                    jobs.append(('tiles/'+file,base+file,b'\x89PNG'))
    batch(jobs)

