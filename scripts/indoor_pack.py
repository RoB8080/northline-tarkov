"""Compile measured indoor surfaces directly, without constructing a DEM."""
import json, re, math
from xml.etree import ElementTree as ET
from section_mesh import Sections,shape
from shapely import Point
from lab import wall_layer

def build(get,floors):
    spec=get('building_sections')
    buildings=spec['buildings']
    labels=get('labels')
    ids={b['building_id']:i for i,b in enumerate(buildings,1)}
    sections=Sections(dict(building_sections=spec,surfaces=get('surfaces'),buildings={}))
    features=sections.extents+sections.cover
    levels={}
    for b in buildings:
        site=b['building_id']
        title=next(l for l in labels if l['id']==site)
        b.update(name=title['zh'],name_en=title['en'])
        for level in b['levels']:
            levels[level['sheet']]=(site,level)
    for a,path in floors:
        site,l=levels[a['path']]
        svg=ET.parse(path).getroot()
        x,z=map(float,re.search(r'X=([-.\d]+)\+u, Z=([-.\d]+)-v',svg.find('{*}desc').text).groups())
        for group in svg.findall('{*}g/{*}g'):
            layer=group.get('data-layer')
            if layer not in ('low_wall','mid_wall','full_wall','half_wall','floor'):continue
            for node in group.findall('{*}path'):
                rings=[]
                for part in re.findall('M([^Z]+)Z',node.attrib['d']):
                    ring=[[round(x+u,4),round(z-v,4)] for u,v in (map(float,p.split(',')) for p in part.split())]
                    rings.append(ring+ring[:1])
                f=dict(group='Survey/'+layer,rings=rings,level=l['ordinal'],baseY=l['floor_y'],tower=site)
                if layer=='floor':
                    # Retain SVG footprints for picking and support, never paint twice.
                    f.update(kind='floor',navOnly=True)
                    features.extend(sections.slabs(a['path'],f))
                else:
                    wall_layer(group,f)
                    features.extend(sections.walls(a['path'],node,f))
    def mesh(kind,site,ordinal,tris):
        if not tris or any(len(t)!=3 or any(len(p)!=3 or not all(math.isfinite(v) and abs(v)<5000 for v in p) or not any(p) for p in t) for t in tris):
            raise ValueError('Invalid indoor mesh')
        features.append(dict(kind=kind,tower=site,level=ordinal,group='Collision/'+kind,
            triangles=tris,rings=[[[x,z] for x,y,z in tris[0]]]))
    for row in get('street_mesh')['surfaces']:
        l=sections.owners[row['building_id'],row['ordinal']]
        mesh('incline' if row['band']=='ramp' else 'deck',row['building_id'],l['ordinal'],row['triangles_xyz'])
    for body in get('water')['bodies']:
        tris=body['triangles_xyz']
        x,y,z=tris[0][0]
        site,l=min(levels.values(),key=lambda item:abs(item[1]['floor_y']-y)+shape(item[1]['footprint']).distance(Point(x,z)))
        mesh('pool',site,l['ordinal'],tris)
    for f in features:f['bid']=ids[f['tower']]
    for _,level in levels.values():
        level['sheet']=level.pop('sheet').split('/')[-1].removesuffix('.svg')
    triggers=[]
    for t in get('triggers'):
        triggers.append({k:t[k] for k in ('enabled','trigger','kind','name','center_xyz','ordinal','building_id','box_transform','scope') if k in t})
    x,z,u,v=get('dem')['bounds_xz']
    return dict(features=features,sections=spec,triggers=triggers,meta=dict(bounds=[[u,z],[x,v]],labels=[
        dict(text=l['en'],zh=l['zh'],position=[l['x'],l['z']]) for l in labels]),viewbox=[0,0,u-x,v-z])
