"""Data only, no archive extraction or execution. Validate before publishing a version."""
import math, argparse, gzip, hashlib, io, json, os, re, shutil, stat, tempfile, zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

MAX=64<<20
ROLES={key:'.json' for key in ('ground','structures','walls','zones','labels','dem',
    'native_openings','rock_metadata','building_metadata','prop_metadata','boundary_clip','underground','surfaces','street_mesh','water','building_sections','triggers')}
ROLES.update({key:'.bin.gz' for key in ('heights','holes','rock_mesh','prop_mesh')})
ROLES.update(floor_svg='.svg',underground_svg='.svg',binary='.bin')
def check(ok,why):
    if not ok: raise ValueError(why)

def safe(name):
    check(isinstance(name,str) and len(name)<250,'path')
    for part in name.split('/'):
        check(re.fullmatch(r'[A-Za-z0-9_][A-Za-z0-9_.-]*',part) and '..' not in part and not part.endswith('.'),'path')
        check(not re.match(r'(?i)^(con|prn|aux|nul|com\d|lpt\d)(\.|$)',part),'device')
        check(not re.search(r'(?i)\.(exe|dll|py|ps1|js|mjs|sh|cmd|bat|vbs|msi|scr)(\.|$)',part),'executable')
    check(name.endswith(('.svg','.json','.bin','.bin.gz')),'extension')
    return name

def link(path):
    return path.is_symlink() or getattr(path,'is_junction',lambda:False)() or getattr(path.lstat(),'st_file_attributes',0)&1024

def inspect(path,data):
    if path.endswith('.gz'):
        with gzip.GzipFile(fileobj=io.BytesIO(data)) as stream:
            data=stream.read(MAX+1)
        check(len(data)<=MAX,'expanded size')
    check(not data.startswith((b'MZ',b'#!',b'\x7fELF')),'executable bytes')
    if path.endswith('.json'):
        text=json.dumps(json.loads(data),ensure_ascii=False)
    elif path.endswith('.svg'):
        text=data.decode('utf8')
        check(not re.search(r'(?i)<!doctype|<!entity|<\?xml-stylesheet|url\s*\(',text),'active SVG')
        root=ET.fromstring(text)
        for node in root.iter():
            check(node.tag.split('}')[-1] in ('svg','g','path','polygon','polyline','title','desc','rect','circle','line','ellipse'),'SVG element')
            check(not any(k.split('}')[-1].lower().startswith(('on','href','style','src')) for k in node.attrib),'SVG attribute')
    else: return
    check(not re.search(r'(?i)(?<![a-z])[a-z]:[\\/]|-----BEGIN [^"]*PRIVATE KEY|gh[pousr]_[a-z0-9]{20}',text),'private content')

TIERS={'low':.68,'mid':1.4,'full':2.8}
def validate_water(key,data):
    check(data['schema_version']==1 and data['axis']=='Unity XYZ, Y up' and data['units']=='m','water coordinates')
    check(0<len(data['bodies'])<=256,'water bodies')
    for body in data['bodies']:
        check(body['kind'] in ('sea','lake','river','pond') and body['triangles_xyz'],'water kind')
        for tri in body['triangles_xyz']:
            check(len(tri)==3 and all(len(p)==3 and all(type(v) in (int,float) and math.isfinite(v) and abs(v)<5000 for v in p)
                  and body['min_y_m']-.001<=p[1]<=body['max_y_m']+.001 and any(p) for p in tri),'water XYZ')
            check(max(math.dist(p,tri[j-1]) for j,p in enumerate(tri))<={'customs':46,'woods':248,'shoreline':134,'lighthouse':235,'streets':53,'end_of_line':256}[key],'water edge')
def validate_pack(m,files):
    key=m['map_id']
    counts={'reserve':28,'customs':37,'woods':74,'shoreline':31,'interchange':5,'ground_zero':4,'lighthouse':44,'streets':46}
    v2=m.get('building_sections_version')==2
    if v2:counts.update(woods=124,lighthouse=139,customs=108,ground_zero=17,shoreline=157,streets=201,reserve=64,interchange=83)
    indoor=key=='end_of_line'
    if indoor:
        check(v2 and m.get('profile')=='indoor_collision_v1' and m.get('draw_terrain') is False,'indoor contract')
        counts[key]=20
    if key not in counts:
        check(not any(a['role'] in ('water','street_mesh') for a in m['files']),'street mesh map')
        return
    check(m['units']=='m' and m['axis']=='Unity XYZ, Y up' and m['upstream_svg_dependencies']==[],'coordinates or dependency')
    check(m['wall_profile']==dict(cuts_m=[.45,1.05,1.85],tiers=list(TIERS),outdoor_extrude_m=TIERS,
          indoor_extrude_m={**TIERS,'full':'storey'}),'wall profile')
    paths={key+'_'+r+'.json':r for r in ('ground','structures','walls','zones','labels','underground','boundary_clip')}
    paths.update({f'terrain/{key}_terrain_dem.json':'dem',f'terrain/{key}_terrain_dem.bin.gz':'heights',
        f'terrain/{key}_terrain_holes.bin.gz':'holes',f'terrain/{key}_native_openings.json':'native_openings',
        f'buildings/{key}_buildings.json':'building_metadata'})
    for role,prefix in [('prop',key+'_props_lowpoly'),('rock','rocks/'+key+'_rocks_lowpoly')]:
        paths[prefix+'.json']=role+'_metadata'
        paths[prefix+'.bin.gz']=role+'_mesh'
    if indoor:
        paths={key+'_'+r+'.json':r for r in ('ground','structures','walls','zones','labels','boundary_clip','triggers','street_mesh')}
        paths['terrain/end_of_line_terrain_dem.json']='dem'
        paths['buildings/end_of_line_buildings.json']='building_metadata'
        check(json.loads(files['terrain/end_of_line_terrain_dem.json'])['native_terrain'] is False,'native terrain')
    if key=='reserve':
        for n in ('aa','b1','d2','south'):paths['reserve_'+n+'.svg']='underground_svg'
    if key!='reserve' or v2:paths[key+'_surfaces.json']='surfaces'
    if key in ('ground_zero','streets'):paths[key+'_street_mesh.json']='street_mesh'
    if key=='streets':
        grid=json.loads(files['terrain/streets_terrain_dem.json'])
        street=json.loads(files['streets_street_mesh.json'])
        check(grid.get('draw_terrain') is False and grid.get('native_terrain') is False,'street mesh only')
        check(street['excluded_helper_y_m']==-15.5 and {a['band'] for a in street['surfaces']}=={'1F','B1','ramp'},'street decks')
        for group in street['surfaces']:
            for tri in group['triangles_xyz']:
                check(len(tri)==3 and all(len(p)==3 and all(map(math.isfinite,p)) and p[1]!=-15.5 and any(p) for p in tri),'street XYZ')
    if indoor or key in ('customs','woods','shoreline','streets','lighthouse'):
        fn=key+'_water.json'
        paths[fn]='water'
        check(fn in files,'missing water')
        validate_water(key,json.loads(files[fn]))
    section_file=key+'_building_sections.json'
    check((section_file in files)==v2,'section version')
    if v2:
        dem=json.loads(files['terrain/'+key+'_terrain_dem.json'])
        check(m['draw_terrain']==dem['draw_terrain'] and (m['draw_terrain'] or key+'_street_mesh.json' in files),'draw terrain')
        paths[section_file]='building_sections'
        sections=json.loads(files[section_file])
        check(sections['schema_version']==2 and sections['map_id']==key,'section identity')
        surfaces=json.loads(files[key+'_surfaces.json'])
        owners=sections['buildings']+sections.get('background',[])
        check(len({b['building_id'] for b in owners})==len(owners),'duplicate building')
        ids={b['building_id'] for b in owners}
        levels={(b['building_id'],l['ordinal']) for b in owners for l in b['levels']}
        for pair in sections.get('links',[]):
            for endpoint in (pair['a'],pair['b']):
                check((endpoint['building_id'],endpoint['ordinal']) in levels,'invalid linked storey')
        for zone in sections.get('sealed_regions',[]):
            check(zone['building_id'] in ids and math.isfinite(zone['floor_y']) and zone['polygon'],'sealed region')
        for p in sections.get('portals',[]):
            if 'from' in p and 'to' in p:continue
            check(p['polygon'] and p['source'] and -5000<p['bottom_y']<p['top_y']<5000,'invalid portal')
            check((p.get('building_id'),p.get('ordinal')) in levels or p.get('layer'),'missing portal owner')
        for a in surfaces:
            if a.get('feature')=='portal_leaf':
                check((a.get('building_id'),a.get('ordinal')) in levels or a.get('layer'),'missing leaf owner')
                check(a['slopes_xyz'] and all(len(t)==3 and all(len(v)==3 and all(map(math.isfinite,v)) for v in t)
                                              for t in a['slopes_xyz']),'invalid portal mesh')
        seen=set()
        for b in owners:
            for i in b['cover_indices']:
                check(0<=i<len(surfaces) and i not in seen,'duplicate cover')
                seen.add(i)
                a=surfaces[i]
                check(a['building_id']==b['building_id'] and a['is_cap'] and a['bottom_y']<=a['top_y'],'cover ownership')
                limit={'ground_zero':220,'streets':103,'shoreline':32,'reserve':82,'interchange':251}.get(key,70)
                if a['kind']=='roof':
                    if key=='shoreline' and a.get('method')=='gable':limit=63
                    if key=='streets':limit=107
                facade=a.get('feature')=='facade'
                if facade:
                    check(a['kind']=='upper_volume' and -5000<a['playable_top_y']<=a['bottom_y']+.05
                          and a['top_y']-a['bottom_y']<=400,'invalid facade interval')
                for tri in a['slopes_xyz']:
                    check(len(tri)==3 and all(len(v)==3 and all(map(math.isfinite,v)) and any(v) for v in tri),'cover xyz')
                    if facade:
                        check(all(a['bottom_y']-.05<=v[1]<=a['top_y']+.05 for v in tri),'facade height')
                        tri=[v[::2] for v in tri]
                    check(max(math.dist(v,tri[j-1]) for j,v in enumerate(tri))<=limit,'cover span')
        check(seen=={i for i,a in enumerate(surfaces) if a.get('is_cap')},'orphan cover')
        for b in sections['buildings']:
            nums=[l['ordinal'] for l in b['levels']]
            check(nums==sorted(set(nums)) and all(type(n)==int and n for n in nums),'local ordinal')
            check(all(l['sheet'] in files and l['sheet'].endswith('.svg') and l['label'] and l['footprint'] for l in b['levels']),'sheet or label')
            check(bool(b['building_id']) and bool(b['levels']),'building identity')
            for l in b['levels']:
                check(l['ordinal']!=0 and math.isfinite(l['floor_y']) and math.isfinite(l['ceiling_y']) and l['floor_y']<l['ceiling_y'],'building level')
        for s in sections.get('surfaces',[]):
            check(s['building_id'] and s['top_y']>=s['bottom_y'] and isinstance(s['is_cap'],bool),'section surface')
    floors=[a for a in m['files'] if a['role']=='floor_svg']
    if v2 and key=='lighthouse':
        sheets={l['sheet'] for b in sections['buildings'] for l in b['levels']}
        check(len(floors)>=counts[key] and sheets=={a['path'] for a in floors},'Lighthouse section coverage')
    else:
        check(len(floors)==counts[key],'floor count')
    if v2 and key=='reserve':
        sheets={l['sheet'] for b in sections['buildings'] for l in b['levels']}
        check(len(sections['buildings'])==40 and sheets=={a['path'] for a in floors},'Reserve section coverage')
    for row in floors:
        check(math.isfinite(row['y_m']),'floor elevation')
        path='buildings/'+row['building']+'_'+row['floor']+'.svg'
        check(path==row['path'],'floor name')
        paths[path]='floor_svg'
    check(paths=={a['path']:a['role'] for a in m['files']},'map path contract')
    if indoor:
        check(len(seen)==len(surfaces),'indoor cover references')
        return
    if v2:
        basement={l['sheet'] for b in sections['buildings'] for l in b['levels'] if l['ordinal']<0}
        underground=json.loads(files[key+'_underground.json'])
        layer_ids={a['id'] for a in underground.get('layers',[])}
        for entry in sections.get('entrance_boundaries',[]):
            check(entry['layer'] in layer_ids and math.isfinite(entry['floor_y']) and entry['polygon'],'invalid entrance boundary')
        for a in sections.get('portals',[])+[s for s in surfaces if s.get('feature')=='portal_leaf']:
            if a.get('layer'):check(a['layer'] in layer_ids,'invalid portal layer')
        for b in sections['buildings']:
            links=b.get('subsurface_ids',[])
            check(set(links)<=layer_ids, 'subsurface references')
            check(all(type(b.get(k,False)) is bool for k in ('cut_terrain_on_select','cut_rocks_on_select')), 'cut flags')
            if b.get('cut_terrain_on_select') or b.get('cut_rocks_on_select'):
                threshold=b.get('cut_below_ordinal',0)
                check(type(threshold) is int and b['footprint'] and (links or any(l['ordinal']<threshold for l in b['levels'])), 'cut footprint or level')
        check(set(underground.get('floors',[]))<=basement and
              basement=={r['path'] for r in floors if r['floor']=='B1'},'local basement references')
    elif key!='reserve':
        check(sorted(json.loads(files[key+'_underground.json'])['floors'])==
              sorted(a['path'] for a in floors if a['floor']=='B1'),'B1 references')
    for a in json.loads(files[key+'_walls.json']):
        check(a['tier'] in TIERS and a['extrude_m']==TIERS[a['tier']],'wall extrusion')

def install(source,base):
    archive=None
    if source.is_dir():
        def get(name):
            path=source
            for comp in safe(name).split('/'):
                path/=comp
                check(not link(path),'linked file')
            check(path.is_file() and path.stat().st_size<=MAX,'size')
            return path.read_bytes()
    else:
        archive=zipfile.ZipFile(source)
        seen=set()
        for item in archive.infolist():
            name=safe(item.orig_filename)
            check(name==item.filename and name.lower() not in seen and item.file_size<=MAX and
                  not stat.S_ISLNK(item.external_attr>>16),'unsafe zip entry')
            seen.add(name.lower())
        get=archive.read
    try:
        manifest=get('manifest.json')
        inspect('manifest.json',manifest)
        m=json.loads(manifest)
        key=m['map_id']
        check(m['schema_version']==1 and re.fullmatch('[a-z][a-z0-9_-]{0,47}',key),'schema')
        safe(key+'/manifest.json')
        files={'manifest.json':manifest}
        names={'manifest.json'}
        total=0
        roles=set()
        check(0<len(m['files'])<=2048,'count')
        for row in m['files']:
            name=safe(row['path'])
            role=row.get('role')
            check(role!='triggers' or key=='end_of_line','trigger profile')
            check(role in ROLES and name.endswith(ROLES[role]),'role extension mismatch')
            check(role in ('floor_svg','underground_svg','binary') or role not in roles,'duplicate role')
            roles.add(role)
            check(name.lower() not in names,'duplicate')
            names.add(name.lower())
            data=get(name)
            total+=len(data)
            check(total<=256<<20 and len(data)==row['bytes'] and hashlib.sha256(data).hexdigest()==row['sha256'],'digest '+name)
            inspect(name,data)
            files[name]=data
        validate_pack(m,files)
        if archive: check(seen==names,'undeclared entry')
    finally:
        if archive: archive.close()
    version=hashlib.sha256(manifest).hexdigest()
    dest=base/key
    dest.mkdir(parents=True,exist_ok=True)
    check(not link(dest) and not link(base),'linked output')
    with tempfile.TemporaryDirectory(dir=dest) as tmp:
        tree=Path(tmp)/'files'
        for name,data in files.items():
            p=tree/name
            p.parent.mkdir(parents=True,exist_ok=True)
            p.write_bytes(data)
        target=dest/version
        if not target.exists(): tree.rename(target)
        else:
            check(not link(target) and all((target/n).read_bytes()==v for n,v in files.items()),'modified cache')
        pin=Path(tmp)/'active'
        pin.write_text(version,encoding='ascii')
        os.replace(pin,dest/'active')
    print(key,len(files)-1,total,version)
if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--from',dest='source',required=True,type=Path)
    install(parser.parse_args().source,Path('.local/map-packs'))
