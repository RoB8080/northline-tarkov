"""Scoped public source cache. No game interaction."""
import json,sys,urllib.request,urllib.parse
from pathlib import Path
from svg_map import parse
from survey import attach_stairs

offline='--offline' in sys.argv
def source(name,url,legacy,validate):
    dst=Path('sources',name)
    if not offline:
        try:
            request=urllib.request.Request(url,headers={'User-Agent':'Northline/0.2 (local map viewer)','Accept':'*/*'})
            with urllib.request.urlopen(request,timeout=20) as req:
                data=req.read(32*1024*1024+1)
            if len(data)>32*1024*1024 or not validate(data): raise ValueError('invalid file')
            tmp=dst.with_suffix('.part')
            tmp.write_bytes(data)
            tmp.replace(dst)
            print('online',name,len(data),flush=True)
        except Exception as e:
            print('download unavailable',name,e,flush=True)
    src=dst if dst.exists() else Path('sources',legacy)
    if not src.is_file() or not validate(src.read_bytes()): raise ValueError('No valid cache for '+name)
    print('using',src,flush=True)
    return src

def main():
    import re
    meta=source('atlas-meta.json','https://raw.githubusercontent.com/the-hideout/tarkov-dev/main/src/data/maps.json','maps.json',lambda d:any(t['normalizedName']=='customs' for t in json.loads(d)))
    world=source('atlas-pve.json','https://json.tarkov.dev/pve/maps','pve-maps.json',lambda d:json.loads(d)['data']['maps'])
    catalog=json.loads(meta.read_bytes())
    ids=[sys.argv[i+1] for i,a in enumerate(sys.argv) if a=='--map']
    if not ids and '--all' not in sys.argv:raise ValueError('Pass --map <id> or --all')
    if any(k in ids for k in ('the-lab','the-labyrinth')):Path('maps').mkdir(exist_ok=True)
    built=[]
    for entry in catalog:
        key=entry['normalizedName']
        if key not in ids and '--all' not in sys.argv:continue
        layer=next((s for s in entry['maps'] if s.get('svgPath')),None)
        if key=='factory':
            from survey import survey
            plan=survey(key,[],layer)
            attach_stairs(key,plan['features'])
            Path('.local/factory.geo.json').write_text(json.dumps(plan),encoding='utf8')
            built.append(key)
            continue
        if key=='the-lab':
            from lab import laboratory
            plan=laboratory(next(m for m in entry['maps'] if m.get('tilePath')))
            attach_stairs(key,plan['features'])
            Path('.local/the-lab.geo.json').write_text(json.dumps(plan),encoding='utf8')
            built.append(key)
            continue
        if key=='the-labyrinth':
            from lab import indoors
            plan=indoors(False,[],next(m for m in entry['maps'] if m.get('tilePath')))
            attach_stairs(key,plan['features'])
            Path('.local/the-labyrinth.geo.json').write_text(json.dumps(plan),encoding='utf8')
            built.append(key)
            continue
        if not layer:
            print('No source SVG:',key);continue
        url=layer['svgPath']
        if not re.fullmatch('https://assets[.]tarkov[.]dev/maps/svg/[a-zA-Z0-9_-]+[.]svg',url) or not re.fullmatch('[a-z0-9-]+',key):raise ValueError('Unexpected source URL')
        name=url.split('/')[-1]
        try:
            svg=source('atlas-'+name,url,name,lambda d:b'<svg' in d and b'<!ENTITY' not in d)
            audit={}
            viewbox,features=parse(svg,layer,audit)
            if key=='reserve':
                from lab import indoors
                features=indoors(True,features,layer)
            if key in ('customs','shoreline','interchange','ground-zero','streets-of-tarkov'):
                from survey import survey
                features=survey(key,features,layer)
            if not any(f['kind']=='land' for f in features):raise ValueError('No land mask')
            Path('.local',key+'.geo.json').write_text(json.dumps(dict(features=attach_stairs(key,features),viewbox=viewbox,meta=layer,audit=audit),separators=(',',':')),encoding='utf8')
            built.append(key)
        except Exception as e:
            if key in ids:raise
            print('Skipped',key,e)
    if not built or set(ids)-set(built):raise ValueError('Unsupported map or unavailable SVG')
    Path('.local/downloads.json').write_text(json.dumps(dict(keys=built,pve=str(world))),encoding='utf8')
if __name__=='__main__':main()
