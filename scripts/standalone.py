"""Public standalone adapter. No upstream SVG or extractor required."""
import json, re, hashlib, math
from pathlib import Path
from xml.etree import ElementTree as ET
from shapely.geometry import Polygon
from import_map_pack import safe
from relief import compile_map
from lab import indoors, wall_layer
from survey import survey,attach_stairs,level as floor_number

MAPS=('reserve','ground-zero','interchange','shoreline','woods','customs','lighthouse','streets-of-tarkov')

def site_labels(rows):
    labels=[]
    for row in sorted(rows,key=lambda a:a['rank']):
        label=dict(text=row['en'],zh=row['zh'],position=[row['x'],row['z']])
        if 'scope' in row:
            scope=row['scope']
            if not isinstance(scope,dict) or not isinstance(scope.get('canonical_id'),str) or not scope['canonical_id']:
                raise ValueError('Missing sign owner')
            role=scope.get('role')
            if role=='primary' and scope['canonical_id']==row['id']:
                label['scope']=dict(role=role,canonical_id=row['id'])
            elif (role=='floor' and scope.get('source_id')==row['id']!=scope['canonical_id']
                  and isinstance(scope.get('sheet_floor'),str) and scope['sheet_floor']
                  and type(scope.get('ordinal')) is int and scope['ordinal']):
                label['scope']={k:scope[k] for k in ('role','canonical_id','source_id','sheet_floor','ordinal')}
            else:
                raise ValueError('Invalid sign scope')
        labels.append(label)
    return labels

def cut_paths(rings,mask):
    if mask.is_empty:
        yield rings
        return
    area=Polygon(rings[0],rings[1:]).buffer(0)
    if not area.intersects(mask):
        yield rings
        return
    cut=area.difference(mask)
    for p in getattr(cut,'geoms',[cut]):
        if p.area>1e-7:yield [list(r.coords) for r in [p.exterior,*p.interiors]]

def clip_street(tris,boundary):
    from shapely import constrained_delaunay_triangles
    for tri in tris:
        shape=Polygon([(x,z) for x,_,z in tri])
        if shape.area<1e-8:continue
        if boundary.covers(shape):
            yield tri
            continue
        clip=shape.intersection(boundary)
        if clip.area<1e-8:continue
        (x,y,z),(u,v,w),(a,b,c)=tri
        det=(u-x)*(c-z)-(a-x)*(w-z)
        dx=((v-y)*(c-z)-(b-y)*(w-z))/det
        dz=((b-y)*(u-x)-(v-y)*(a-x))/det
        for part in constrained_delaunay_triangles(clip).geoms:
            pts=list(part.exterior.coords)[:3]
            if (det>0)!=part.exterior.is_ccw:pts.reverse()
            yield [[round(i,5),round(y+dx*(i-x)+dz*(j-z),5),round(j,5)] for i,j in pts]

def bridge_paint(surfaces,zones):
    """Partition walkable bridge faces against the actual oriented mine volumes.
    Keep original support triangles intact for elevation queries and picking.
    """
    from itertools import product
    from shapely import MultiPoint, STRtree, union_all
    boxes=[]
    for zone in zones:
        if zone['kind']!='minefield' or not zone['trigger'] or not zone.get('box_transform'):continue
        corners=[tuple(row[3]+sum(a*b for a,b in zip(row,signs)) for row in zone['box_transform'])
                 for signs in product((-.5,.5),repeat=3)]
        boxes.append(corners)
    if not boxes:return {}
    tree=STRtree([MultiPoint([(x,z) for x,y,z in box]).convex_hull for box in boxes])
    paint={}
    offset=0
    for s in surfaces:
        tris=s['slopes_xyz']
        first=offset
        offset+=len(tris)
        if s['kind']!='bridge' or s.get('is_cap') or s.get('feature'):continue
        for i,tri in enumerate(tris,first):
            face=Polygon([(x,z) for x,y,z in tri])
            if face.area<1e-7:continue
            (x,y,z),(u,v,w),(a,b,c)=tri
            det=(u-x)*(c-z)-(a-x)*(w-z)
            dx=((v-y)*(c-z)-(b-y)*(w-z))/det
            dz=((b-y)*(u-x)-(v-y)*(a-x))/det
            if math.hypot(dx,dz)>1:continue
            sections=[]
            for j in tree.query(face):
                box=boxes[j]
                delta=[q-y-dx*(p-x)-dz*(r-z) for p,q,r in box]
                # Slice the 12 box edges on this face's plane before projecting to XZ.
                points=[]
                for k,(p,q,r) in enumerate(box):
                    if abs(delta[k])<1e-8:points.append((p,r))
                    for bit in (1,2,4):
                        n=k|bit
                        if delta[k]*delta[n]<0:
                            t=delta[k]/(delta[k]-delta[n])
                            points.append((p+(box[n][0]-p)*t,r+(box[n][2]-r)*t))
                if len(points)>=3:
                    section=MultiPoint(points).convex_hull
                    if section.area>0:sections.append(section)
            if not sections:continue
            risk=union_all(sections)
            if face.intersection(risk).area<1e-6:continue
            paint[i]=[list(clip_street([tri],face.difference(risk))),list(clip_street([tri],risk))]
    return paint

def reserve(layer,d2):
    return build('reserve',layer,d2)

def extra_runs(svg,x,z,site,y):
    for group in svg.findall('{*}g[@data-layer="stair_directions"]/{*}g'):
        parts=[]
        for shape in group.findall('{*}path'):
            tag=shape.get('data-stair-part')
            if tag not in ('flight','landing'):continue
            rings=[]
            for part in re.findall('M([^Z]+)Z',shape.attrib['d']):
                ring=[[round(x+u,4),round(z-v,4)] for u,v in (map(float,pair.split(',')) for pair in part.split())]
                rings.append(ring+ring[:1])
            if tag=='flight':
                def end(side):
                    return [*map(float,shape.get('data-'+side+'-xz').split(',')),float(shape.get('data-'+side+'-y'))]
                parts.append(dict(paths=[rings],low=end('low'),high=end('high')))
            else:parts.append(dict(paths=[rings],y=float(shape.get('data-elevation-m'))))
        if parts:
            yield dict(kind='ramp',tower=site,group='Survey/Access',level=-1,baseY=y,altitude=y,upperLevel=1,
                stairSource='collider',stairId=group.get('data-stair-id'),parts=parts,rings=parts[0]['paths'][0])

def build(name,layer,d2=None):
    if name!='end-of-the-line' and name not in MAPS:raise ValueError('Unsupported standalone map')
    code='end_of_line' if name=='end-of-the-line' else 'streets' if name=='streets-of-tarkov' else name.replace('-','_')
    base=Path('.local/map-packs')/name
    if not (base/'active').exists():base=base.with_name(code)
    key=(base/'active').read_text().strip()
    if not re.fullmatch('[0-9a-f]{64}',key): raise ValueError('Invalid active pack')
    root=base/key
    manifest=(root/'manifest.json').read_bytes()
    if hashlib.sha256(manifest).hexdigest()!=key: raise ValueError('Modified manifest')
    if json.loads(manifest)['map_id']!=code: raise ValueError('Map identity')
    paths={}
    floors=[]
    for a in json.loads(manifest)['files']:
        file=root/safe(a['path'])
        if hashlib.sha256(file.read_bytes()).hexdigest()!=a['sha256']: raise ValueError('Modified pack')
        if a['role']=='floor_svg': floors.append((a,file))
        elif a['role']=='underground_svg': continue  # verified reference views, never draw twice
        elif a['role'] in paths: raise ValueError('Duplicate map role')
        else: paths[a['role']]=file
    def get(role):return json.loads(paths[role].read_bytes())
    if code=='end_of_line':
        from indoor_pack import build as indoor
        return indoor(get,floors)
    buildings=get('building_metadata')
    dem=get('dem')
    for role in ['heights','holes']:
        if hashlib.sha256(paths[role].read_bytes()).hexdigest()!=dem['sha256'][paths[role].name]:
            raise ValueError('DEM checksum')
    rocks=get('rock_metadata')
    structures=[[a['kind'],a['base_y_m'],a['top_y_m'],a['polygon'],a['id']] for a in get('structures')]
    fences=[[a['tier']+'_wall',[[x,z,y,a['extrude_m']] for x,z,y,_ in a['profile_xzyh']],a['id']]+([a['feature']] if a.get('feature') in ('rail','plinth') else []) for a in get('walls')]
    if name=='reserve' and ((len(floors),len(buildings))!=((64,40) if "building_sections" in paths else (28,8)) or len(rocks['instances'])!=182):
        raise ValueError('Incomplete Reserve v1 pack')
    pack=dict(terrain_dem=dem,rock_ids={a['id'] for a in rocks['instances']},
              surfaces=[],native_openings=get('native_openings'),portals=[],points=[],buildings=buildings,
              structures=structures,fences=fences,dem=paths['heights'],holes=paths['holes'],
              rock_metadata=paths['rock_metadata'],rock_mesh=paths['rock_mesh'])
    v2='building_sections' in paths
    if v2:pack['building_sections']=get('building_sections')
    from reserve_extra import props,underground,clip_border
    for role in ('surfaces','points','portals','hard'):
        if role in paths:pack[role]=get(role)
    if v2:
        from section_mesh import Sections
        sections=Sections(pack)
    if 'water' in paths:
        pack['water']=[[a['kind'],a['triangles_xyz']] for a in get('water')['bodies']]
    extra=[]
    previous=Path(f'maps/{name}.relief.bin')
    if name!='reserve' and previous.exists():
        import gzip
        raw=gzip.decompress(previous.read_bytes())
        pack['previous']=json.loads(raw[4:4+int.from_bytes(raw[:4],'little')])
    if ('prop_metadata' in paths)!=('prop_mesh' in paths):raise ValueError('Incomplete props')
    if 'prop_metadata' in paths:
        pack['props'],pack['prop_bytes']=props(paths,get,structures,code)
    basement=get('underground')
    if name=='reserve':
        pack['subsurface']=underground(basement,code)
        if 'underground_leaves' in pack:pack['subsurface']['leaves']=pack.pop('underground_leaves')
    else:
        pack['portals']=basement['portals']
        if not v2 and set(basement['floors'])!={a['path'] for a,_ in floors if a['floor']=='B1'}:raise ValueError('B1 mismatch')
    if code in ('ground_zero','streets'):
        bands={'B1':[],'1F':[],'ramp':[]}
        boundary=Polygon(get('boundary_clip')['polygon'][0][0])
        for row in get('street_mesh')['surfaces']:
            bands[row['band']].append(row['triangles_xyz'] if code=='streets' else list(clip_street(row['triangles_xyz'],boundary)))
        pack['street']=bands
    if dem.get('draw_terrain',True) and 'boundary_clip' in paths:
        pack['boundary']=get('boundary_clip')['polygon']
        pack['border']=clip_border(pack,pack['boundary'])
    from shapely.ops import unary_union
    wells=unary_union([Polygon(p[0],p[1:]).buffer(0) for a in pack['portals']
                         if a['source']=='verified_opening' for p in a['polygon']])
    fs=[]
    for item in get('ground')['layers']:
        surface=item['kind']
        for rings in item['polygon']:
            for path in cut_paths(rings,wells):
                if Polygon(path[0]).area<.001:continue
                fs.append(dict(group='Surface/'+surface,kind='land' if surface=='soil' else 'surface_'+surface,level=0,rings=path))
    if name in ('customs','woods','lighthouse'):
        # Navigation only. The actual water draw uses the untouched XYZ triangles.
        for kind,triangles in pack['water']:
            water=unary_union([Polygon([(x,z) for x,y,z in tri]) for tri in triangles]).buffer(0).simplify(.05)
            for area in getattr(water,'geoms',[water]):
                if area.area>.01:
                    fs.append(dict(kind='water',group='Surface/'+kind,navOnly=True,level=0,
                        rings=[list(p.coords) for p in [area.exterior,*area.interiors]]))
        if name=='customs':
            from shapely.geometry import MultiPoint
            bridge=next(a for a in pack['surfaces'] if a.get('kind')=='bridge')
            ring=list(MultiPoint([(x,z) for tri in bridge['slopes_xyz'] for x,y,z in tri]).minimum_rotated_rectangle.exterior.coords)
            ends=sorted([(math.dist(a,b),[(p+q)/2 for p,q in zip(a,b)]) for a,b in zip(ring,ring[1:])])[:2]
            a,b=sorted(t[1] for t in ends)
            fs.append(dict(group='Surface/bridge',kind='road_tarmac road_large',level=0,navOnly=True,
                rings=[[[round(u+(v-u)*i/16,4) for u,v in zip(a,b)] for i in range(17)]]))
    zones=get('zones')
    for zone in zones:
        if zone['kind'] not in ('minefield','sniper') or not zone['trigger']: continue
        for rings in zone['polygon']:
            fs.append(dict(group=zone['kind']+'/'+zone['id'],kind='danger' if zone['kind']=='sniper' else 'danger_small',level=0,rings=rings))
    if v2:fs.extend(sections.extents)
    for site,b in ([] if v2 else buildings.items()):
        fs.append(dict(group='Buildings/'+b['name'],kind='extent',tower=site,level=0,
                       rings=max(b['footprint'],key=lambda p:Polygon(p[0]).area)))
    # The D2 trigger is a measured underground point of interest, not a tunnel outline.
    if d2:
        ring=[[v['x'],v['z']] for v in d2['outline']]
        fs.append(dict(group='Underground/D2',kind='exit_pad',navOnly='subsurface' in pack,level=-1,rings=[ring+ring[:1]],exitY=d2['position']['y']))
    # Retain Northline's curated slab cutouts, landmark subset and navigation shafts.
    normalized=indoors(True,[],{}) if name=='reserve' else [] if name in ('woods','lighthouse') else survey(name,[],layer,standalone=True)
    levels_by_site={(a['tower'],round(a['baseY'],3)):a['level'] for a in normalized if 'baseY' in a}
    offsets=[(Polygon(i['rings'][0]).buffer(.12),i['baseY']) for i in normalized
             if i.get('tower')=='gz' and i['level']==1 and i['kind'] in ('low_wall','half_wall') and i['baseY']!=22.8]
    slices=set()
    for a,path in floors:
        site=a['building']
        levels=sorted(b['y_m'] for b,_ in floors if b['building']==site)
        y=a['y_m']
        idx=levels.index(y)
        level=levels_by_site.get((site,round(y,3)),idx+1) if name=='reserve' else floor_number(a['floor'])
        slices.add((site,level))
        svg=ET.parse(path).getroot()
        x,z=map(float,re.search(r'X=([-.\d]+)\+u, Z=([-.\d]+)-v',svg.find('{*}desc').text).groups())
        if name=='lighthouse':
            for run in extra_runs(svg,x,z,site,y):
                group=svg.find('{*}g[@data-layer="stair_directions"]/{*}g[@data-stair-id="'+run['stairId']+'"]')
                low,high=group.get('data-connect').split(':')
                if low==a['floor']:
                    run.update(level=level,upperLevel=floor_number(high),stairSource=group.get('data-source'))
                    extra.append(run)
        if a['floor']=='B1' and (site=='oldgas' or name=='woods'):
            extra.extend(extra_runs(svg,x,z,site,y))
        for group in svg.findall('{*}g/{*}g'):
            slab=group.get('data-layer')=='floor' and (v2 or a['floor']=='B1' or group.get('data-support')=='collision')
            if not slab and group.get('data-layer') not in ('half_wall','low_wall','mid_wall','full_wall'):continue
            for shape in group.findall('{*}path'):
                rings=[]
                for part in re.findall('M([^Z]+)Z',shape.attrib['d']):
                    ring=[[round(x+u,4),round(z-v,4)] for u,v in (map(float,pair.split(',')) for pair in part.split())]
                    rings.append(ring+ring[:1])
                feature=dict(tower=site,group='Survey/'+group.get('id',group.get('data-layer')),rings=rings,altitude=y,baseY=y,level=level)
                if slab:
                    feature['kind']='floor'
                    if v2:fs.extend(sections.slabs(a['path'],feature))
                    else:fs.append(feature)
                    continue
                if v2:
                    wall_layer(group,feature)
                    tag=shape.get('data-feature') or group.get('data-feature')
                    if tag in ('rail','plinth'):feature['feature']=tag
                    fs.extend(sections.walls(a['path'],shape,feature))
                    continue
                if idx+1<len(levels) and group.get('data-layer')=='full_wall':
                    feature['topY']=levels[idx+1]
                    feature['upperLevel']=next(floor_number(b['floor']) for b,_ in floors if b['building']==site and b['y_m']==levels[idx+1])
                if site=='gz' and level==1:
                    for area,h in offsets:
                        from shapely.geometry import Point
                        if area.covers(Point(*rings[0][0])):
                            feature.update(baseY=h,altitude=h)
                            break
                if name in ('customs','lighthouse','streets-of-tarkov') and Polygon(rings[0]).area<=.001:continue
                wall_layer(group,feature)
                fs.append(feature)
    for a in normalized:
        if (v2 or a['level']==-1) and a['kind']=='floor':continue
        if (a['tower'],a['level']) not in slices:raise ValueError('Incomplete floor pack')
        if a['kind'] not in ('walls','half_wall','low_wall','mid_wall','full_wall'): fs.append(a)
    if code=='ground_zero':
        # The broad reference slabs are useful for gaps only. Never cap a measured road.
        from shapely.geometry.polygon import orient
        masks={}
        for level,bands in [(1,['1F','ramp']),(-1,['B1'])]:
            masks[level]=unary_union([Polygon([(u,w) for u,v,w in t]) for band in bands
                for group in pack['street'][band] for t in group]).buffer(0)
        visible=[]
        for f in fs:
            if f['kind']=='floor' and f['level'] in masks and f['baseY'] in (14.1,22.8):
                area=Polygon(f['rings'][0],f['rings'][1:]).buffer(0)
                cut=area.intersection(boundary).difference(masks[f['level']])
                for q in getattr(cut,'geoms',[cut]):
                    if q.area<.002:continue
                    q=orient(q,sign=1)
                    visible.append(dict(f,rings=[list(r.coords) for r in [q.exterior,*q.interiors]]))
            else:visible.append(f)
        fs=visible
    attach_stairs(name,fs)
    if name=='customs':
        # Clip door highlights against surveyed slabs, not legacy room outlines.
        from shapely.geometry import Point
        for x,y,z in json.loads(Path('overrides/CustomsDoors.json').read_bytes()):
            pt=Point(x,z)
            for f in fs:
                if f['kind']!='floor' or not 0<y-f['baseY']<2:continue
                if not Polygon(f['rings'][0],f['rings'][1:]).covers(pt):continue
                fs.append(dict(f,kind='locked',group='Survey/Door',rings=[list(pt.buffer(.95,quad_segs=4).exterior.coords)]))
                break
    fs.extend(extra)
    if v2:
        fs=[sections.assign(f) if f.get('tower') and f['kind'] in ('shaft','ramp','stairs','landmark') else f for f in fs]
        if not wells.is_empty:
            # Navigation footprints are not surfaces. Measure only visible slab and cap projections.
            for f in fs+sections.cover:
                if f['kind'] not in ('floor','cover') or not 0<=f['level']<=1:continue
                shapes=([Polygon([(x,z) for x,_,z in tri]) for tri in f['triangles']]
                        if f['kind']=='cover' else [Polygon(f['rings'][0],f['rings'][1:]).buffer(0)])
                if any(p.intersection(wells).area>1e-6 for p in shapes if p.area):
                    raise ValueError('Verified shaft opening obstructed')
        fs.extend(sections.cover)
    runs={a['tower'] for a in extra}
    if name=='woods':
        for s in pack['surfaces']:
            if s.get('kind')!='underground':continue
            site=s['name']
            if site in runs:
                pieces=next(f['parts'] for f in extra if f['tower']==site)
                pts=[(x,y,z) for part in pieces if 'low' in part for x,z,y in [part['low'],part['high']]]
            else:pts=[p for tri in s['slopes_xyz'] for p in tri]
            ends=sorted(pts,key=lambda p:p[1])
            fs.append(dict(tower=site,group='Underground/Entry',kind='access',level=-1,navOnly=True,
                rings=[[[p[0],p[2]] for p in (ends[0],ends[-1])]]))
    pack['surfaces']=[a for a in pack['surfaces'] if a.get('name') not in runs]
    labels=site_labels(get('labels'))
    meta=dict(bounds=[[dem['maxX'],dem['minZ']],[dem['minX'],dem['maxZ']]],coordinateRotation=180,
              layers=[dict(name=a['name'],extents=a.get('extents',[])) for a in layer['layers']],labels=labels,author='Northline')
    paint=bridge_paint(pack['surfaces'],zones)
    if paint:pack['bridge_paint']=paint
    compile_map(root,code,pack)
    if name in ('woods','streets-of-tarkov'):
        # Inflate the actual wet area by more than half a diagonal grid step.
        from shapely import union_all
        def planar(tris):
            return union_all([Polygon([(x,z) for x,y,z in tri]) for tri in tris]).buffer(0)
        wet=planar(t for _,tris in pack['water'] for t in tris)
        decks=planar(t for b in pack['surfaces'] if b['kind']=='bridge' for t in b['slopes_xyz'])
        mask=wet.difference(decks).buffer(.85).simplify(.03)
        meta['btrWet']=[[list(r.coords) for r in [p.exterior,*p.interiors]] for p in getattr(mask,'geoms',[mask])]
    return dict(features=fs,meta=meta,viewbox=[0,0,dem['cols']*2,dem['rows']*2])

if __name__=='__main__':
    # Rebuild from the imported pack plus the existing public POI packet.
    import sys
    name=sys.argv[1] if len(sys.argv)>1 else 'reserve'
    if name=='end-of-the-line':
        plan=build(name,{'layers':[]})
        Path('.local/'+name+'.geo.json').write_text(json.dumps(plan,separators=(',',':')),encoding='utf8')
        sys.exit(0)
    if name not in MAPS: raise ValueError('Unsupported map')
    packet=json.loads(Path(f'maps/{name}.json').read_bytes())
    d2=next((e for group in packet['pois'] for e in group.get('exits',[]) if e['name']=='EXFIL_Bunker_D2'),None)
    plan=build(name,{'layers':[]},d2)
    Path(f'.local/{name}.geo.json').write_text(json.dumps(plan,separators=(',',':')),encoding='utf8')
