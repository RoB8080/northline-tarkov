"""Northline closed storey paths. Heights use each site's ground datum."""
from pathlib import Path
import re
from xml.etree import ElementTree as ET
from lab import wall_layer


def level(label):
    return {'B1': -1, 'M': 1.5, 'R1': 3, 'Roof': 4, 'R3': 5}.get(label) or int(label[:-1])


def attach_stairs(key, features):
    """Associate a direction exactly once with an existing connection. Keep pathfinding independent."""
    import json
    rows = json.loads(Path('overrides/StairDirections.json').read_bytes()).get(key, {})
    if not rows:
        return features
    links = [f for f in features if f.get('connect') and 'baseY' in f]
    # Join on a stable drawing anchor, not document order or the nearest flight.
    # A landing can be far away from the centre of its legacy navigation shape.
    used = set()
    for f in links:
        anchor = [round((min(a)+max(a))/2,3) for a in zip(*f['rings'][0])]
        matches = [uid for uid,row in rows.items()
                   if row.get('anchor') == anchor and row['tower'] == f.get('tower','lab')
                   and row['connect'] == f['connect']]
        if len(matches) != 1 or matches[0] in used:
            raise ValueError(f'Invalid stair association {key} {anchor}')
        uid = matches[0]
        used.add(uid)
        f.update(stairId=uid, stairSource=rows[uid]['source'], parts=rows[uid]['parts'])
    if len(links) != len(used) or used != {i for i,r in rows.items() if r['grade']=='nav'}:
        raise ValueError('Unmatched connections '+key+str(set(rows)-used))
    for uid, data in rows.items():
        if data['grade'] != 'geometry':
            continue
        source = next(f for f in links if f.get('tower')==data['tower'] and f['connect']==data['connect'])
        features.append(dict(source,kind='ramp',stairId=uid,stairSource=data['source'],rings=data['rings'],parts=data['parts']))
    return features


def survey(key, base, layer, standalone=False):
    factory = key == 'factory'
    name, ox, oz = {
        'ground-zero': ('GroundZero', -96, 375),
        'streets-of-tarkov': ('StreetsBuildings', -280, 419),
        'factory': ('Factory', -106, 87),
        'customs': ('CustomsBuildings', -240, 200),
        'shoreline': ('ShorelineBuildings', -520, 500),
        'interchange': ('Interchange', -223, 207),
    }[key]
    root = ET.parse(Path('overrides', name + '.svg')).getroot()
    groups = root.findall('{*}g')
    floors = {}
    for group in groups:
        tower = group.attrib['data-building']
        floors.setdefault(tower, {})[group.attrib['data-floor']] = float(group.attrib['data-y'])
    if factory:
        base = [dict(kind='extent', group='Buildings/Factory', level=0,
                     rings=[[[-106,-112],[102,-112],[102,87],[-106,87],[-106,-112]]])]
    measured = key in ('interchange','shoreline','ground-zero')
    if measured:
        import json
        levels = json.loads(Path('overrides/TerrainLevels.json').read_bytes())[key.replace('-', '_')]
        for tower, ys in floors.items():
            for label in ys:
                ys[label] = levels.get(tower, {}).get(label, ys[label])
    if standalone and key in ('customs','streets-of-tarkov'):measured=True
    for group in groups:
        tower, label = group.attrib['data-building'], group.attrib['data-floor']
        ys = floors[tower]
        y = ys[label]
        upper = min((h for h in ys.values() if h > y), default=None)
        # The elevated passage has no ground floor. Align with both wing decks.
        origin = 0 if measured else (ys['2F'] - 2.9 if tower == 'link' else ys['1F']) - .04
        for section in group.findall('{*}g'):
            for path in section.findall('{*}path'):
                rings = []
                for part in re.findall(r'M([^Z]+)Z', path.attrib['d']):
                    ring = [[round(ox+u,3), round(oz-v,3)] for u,v in
                            (map(float,p.split(',')) for p in part.split())]
                    if len(ring) < 3:
                        raise ValueError('Degenerate survey footprint')
                    rings.append(ring+[ring[0]])
                kind = path.attrib['data-kind']
                item = dict(group='Survey/'+section.attrib['id'], kind=kind, tower=tower,
                            level=level(label), rings=rings, altitude=y, baseY=y if measured else round(y-origin,3))
                if kind == 'stairs':
                    link = path.attrib['data-connect']
                    lo, hi = link.split(':')
                    if lo != label or ys[hi] <= y:
                        raise ValueError('Invalid flight '+link)
                    item.update(connect=link, topY=ys[hi] if measured else round(ys[hi]-origin,3), upperLevel=level(hi),
                                kind='stairs' if factory else 'shaft')
                elif upper is not None and kind in ('walls','full_wall'):
                    item.update(topY=upper if measured else round(upper-origin,3),
                                upperLevel=level(next(k for k,h in ys.items() if h == upper)))
                if measured and 'data-base-m' in path.attrib:
                    item.update(baseY=float(path.attrib['data-base-m']), altitude=float(path.attrib['data-base-m']))
                wall_layer(section,item)
                base.append(item)
    if not factory:
        return base
    meta = dict(bounds=[[-106,-112],[102,87]], coordinateRotation=layer['coordinateRotation'],
                labels=layer.get('labels',[]), author='Northline', layers=[
                    dict(name=label,extents=[dict(height=band)]) for label,band in
                    [('Underground',[-10000,-1.5]),('2F',[3.15,6.76]),('3F',[6.76,10000])]])
    return dict(features=base, viewbox=[0,0,208,199], meta=meta)
