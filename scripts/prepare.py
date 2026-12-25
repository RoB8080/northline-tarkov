"""Offline preparation. Run at repository root, with svgelements 1.9.6."""
import json, sys, math
from pathlib import Path

# Force the scalar path evaluator without probing optional NumPy for every point.
sys.modules['numpy'] = None
sys.modules['scipy'] = None
from svgelements import SVG, Path as Vector, Group, Use, Move, Line, Close

out = Path('web/data')
def read(p):
    return json.loads(Path(p).read_text(encoding='utf-8-sig'))

def write(key, obj):
    (out/(key+'.json')).write_text(json.dumps(obj, ensure_ascii=False, separators=(',',':')), encoding='utf8')

maps = read('sources/pve-maps.json')['data']['maps']
write('index', {m['scenePath'].split('/')[-1].lower():dict(key=m['normalizedName'], alias=m['nameId'], id=k)
                for k,m in maps.items() if m.get('scenePath')})
world = next(m for m in maps.values() if m['nameId'] == 'bigmap')
meta = next(m for m in read('sources/maps.json') if m['normalizedName']=='customs')['maps'][0]
from svg_map import parse
viewbox,features=parse('sources/Customs.svg',meta)
assert sum(f['level']==0 and f['group'].startswith('Buildings/') for f in features)==67
heights=[]
for layer in meta['layers']:
    floor=-1 if layer['name']=='Underground' else int(layer['name'][0])
    for ext in layer['extents']:
        for a,b,name in ext['bounds']:
            heights.append(dict(floor=floor,lo=ext['height'][0],hi=ext['height'][1],a=a,b=b,name=name))
write('customs',dict(id=world['id'],viewbox=viewbox,bounds=meta['svgBounds'],rotation=meta['coordinateRotation'],
                     tileTransform=meta['transform'],heights=heights,features=features,labels=meta['labels']))
source = Path('../tarkov-stash-engine/progress_sync')
progress=read(source/'task_progress_from_logs.json')
cat=read(source/'catalog.json')['data']
active=set(progress['active_task_ids'])-set(progress['completed_task_ids'])
def item(k):
    return cat['itemNames'].get(k,'未知物品')
points=[]
for t in cat['tasks']:
    if t['id'] not in active: continue
    for o in t['objectives']:
        for field in ['zones','possibleLocations']:
            for zone in o.get(field,[]):
                if zone['map']!=world['id']: continue
                keys={k for r in t.get('neededKeys',[]) if r['map']==world['id'] for k in r['keys']}
                for k in o.get('requiredKeys') or []:
                    keys.update(k if isinstance(k,list) else [k])
                for pos in zone.get('positions') or [zone['position']]:
                    points.append(dict(**pos,name=t['name'],task=t['id'],objective=o['id'],type=o['type'],
                                       candidate=field=='possibleLocations',keys=[item(k) for k in sorted(keys)],
                                       items=[item(k) for k in o.get('items',[])],outline=zone.get('outline',[])))
# Small, reproducible sample for the offline visualization. No current-raid contents.
types=read('sources/pve-maps.json')['data']['lootContainers']
sample=[]
for index,kind,title in [(125,'pc-block','电脑主机'),(290,'safe','保险箱'),(355,'weapon-box','武器箱'),
                         (256,'duffle-bag','旅行包'),(474,'wooden-crate','木箱'),(195,'jacket','夹克')]:
    spot=world['lootContainers'][index]
    assert types[spot['lootContainer']]['normalizedName']==kind
    sample.append(dict(**spot['position'],category='container',kind=kind,title=title,source=index))
for index,kind,title,part in [(0,'coin','实体比特币','实体比特币'),(1,'bottle','私酒','私酒'),
                              (64,'chain','金项链','金项链'),(132,'syringe','吗啡注射器','吗啡'),
                              (214,'key','军械库钥匙','军械库钥匙'),(258,'drive','加密 U 盘','加密U盘')]:
    spot=world['lootLoose'][index]
    obj=next(k for k in spot['items'] if part in item(k))
    sample.append(dict(**spot['position'],category='item',kind=kind,title=title,source=index,item=obj))
write('tasks',dict(sample=sample,active=len(active),map=world['id'],points=points,
                   locks=[dict(**l['position'],key=item(l['key'])) for l in world['locks'] if l.get('key')]))
from collections import Counter
print(Counter(f['level'] for f in features),Counter(f['kind'] for f in features))
print('Heights',len(heights),'active',len(active),'mapped',len(set(p['task'] for p in points)),'points',len(points))
