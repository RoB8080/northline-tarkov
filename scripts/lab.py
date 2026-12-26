from pathlib import Path
from xml.etree import ElementTree as ET
import re


def wall_layer(section, feature):
    layer = section.get('data-layer')
    if layer == 'full_wall':
        feature['kind'] = 'walls'
        if 'topY' not in feature and not feature.get('tower'):
            feature['topY']=feature['baseY']+2.8
    elif layer in ('half_wall','low_wall','mid_wall'):
        expected = 1.40 if layer == 'mid_wall' else .68
        height = float(section.get('data-extrude-m',expected))
        if height != expected or height >= feature.get('topY', float('inf')) - feature['baseY']:
            raise ValueError('Invalid sill height')
        feature.pop('topY', None)
        feature.update(kind='low_wall' if layer=='half_wall' else layer, extrudeM=height)


def laboratory(layer):
    """Compile Northline's metre-based, closed M/Z plan, with +Z pointing up."""
    doc = ET.parse(Path('overrides/TheLab.svg')).getroot()
    levels = {'Underground_Level': -1, 'First_Floor': 1, 'Second_Floor': 2}
    bounds = [[-290, -500], [-70, -180]]
    features = [dict(group='Buildings/Lab', kind='extent', level=0,
                     rings=[[[-290,-500],[-70,-500],[-70,-180],[-290,-180],[-290,-500]]])]
    for group in doc.findall('{*}g'):
        level = levels[group.get('id')]
        for section in group.findall('{*}g'):
            for path in section.findall('{*}path'):
                kind = path.get('data-kind')
                rings = []
                for coords in re.findall(r'M([^Z]+)Z', path.get('d')):
                    points = [tuple(map(float, xy.split(','))) for xy in coords.split()]
                    ring = [[round(x-290, 3), round(-180-y, 3)] for x,y in points]
                    if len(ring)<3:
                        raise ValueError('Invalid lab footprint')
                    rings.append(ring+[ring[0]])
                feature = dict(group='Lab/'+section.get('id'), kind=kind, level=level, rings=rings)
                item_y={-1:-4.05,1:.05,2:4.15}
                feature.update(baseY=item_y[level],altitude=item_y[level])
                if level!=2: feature['topY']=item_y[1 if level==-1 else 2]
                wall_layer(section, feature)
                if kind == 'stairs':
                    link = path.get('data-connect')
                    if link != {-1:'B1:1F', 1:'1F:2F'}[level]:
                        raise ValueError('Invalid stair link')
                    feature['connect'] = link
                features.append(feature)
    meta = dict(bounds=bounds, labels=layer.get('labels', []), coordinateRotation=270,
                author='Northline', layers=[dict(name=name, extents=[dict(height=h)])
                for name,h in [('Technical',[-10000,-.9]),('Second Level',[3,10000])]])
    return dict(features=features,viewbox=[0,0,220,320],meta=meta)


def indoors(reserve, base, layer):
    """Align the measured Reserve storeys and their footings in world metres."""
    import json
    doc = ET.parse(Path('overrides', 'ReserveUpper.svg' if reserve else 'TheLabyrinth.svg')).getroot()
    ox, oz = (-190,210) if reserve else (-55,80)
    groups = doc.findall('{*}g')
    heights = {(g.get('data-building'), int(g.get('data-floor'))):float(g.get('data-y')) for g in groups}
    sites = json.loads(Path('overrides/ReserveHeights.json').read_bytes()) if reserve else {}
    if reserve:
        for key, level in heights:
            heights[key,level] = sites[key]['levels'][level-1]
    features = list(base)
    if not reserve:
        features.append(dict(group='Buildings/Maze',kind='extent',level=0,
                             rings=[[[-55,-40],[56,-40],[56,80],[-55,80],[-55,-40]]]))
    for group in groups:
        key, level = group.get('data-building'), int(group.get('data-floor'))
        y = heights[key,level]
        origin = .04 if reserve else heights[key,1]
        for section in group.findall('{*}g'):
            for path in section.findall('{*}path'):
                kind = path.get('data-kind')
                rings = []
                for part in re.findall('M([^Z]+)Z', path.get('d')):
                    ring = [[round(ox+u,4),round(oz-v,4)] for u,v in
                            (map(float,pair.split(',')) for pair in part.split())]
                    if len(ring)<3: raise ValueError('Degenerate footprint')
                    rings.append(ring+[ring[0]])
                item = dict(kind=kind,group='Survey/'+section.get('id'),rings=rings,
                            tower=key,level=level,altitude=y,baseY=y if reserve else round(y-origin+.04,3))
                if (key,level+1) in heights:
                    item['topY']=heights[key,level+1] if reserve else round(heights[key,level+1]-origin+.04,3)
                if reserve and level == 1 and kind == "floor":
                    item["footing"] = sites[key]["skirt"]
                wall_layer(section, item)
                if kind=='stairs':
                    if 'topY' not in item: raise ValueError('Missing upper storey')
                    item.update(kind='shaft',connect=path.get('data-connect'))
                features.append(item)
    if reserve:
        return features
    return dict(features=features,viewbox=[0,0,111,120],
                meta=dict(bounds=[[-55,-40],[56,80]],coordinateRotation=270,
                          labels=layer.get('labels',[]),layers=[],author='Northline'))
