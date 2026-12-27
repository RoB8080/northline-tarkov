"""Compile only the public display fields from surveyed, local-only terrain layers."""
from pathlib import Path
import json, gzip, sys, struct, hashlib, math
from shapely.geometry import Polygon, LineString, box
from shapely.ops import unary_union

def dump(data):
    return json.dumps(data, separators=(',', ':'), allow_nan=False).encode()

def compile_map(root,key,pack=None):
    def load(name):
        return json.loads((root / f'{key}_{name}.json').read_bytes())
    if pack: load=lambda name:pack[name]
    meta=load('terrain_dem')
    if meta['step_m']!=2 or (not pack and load('terrain_audit')['checks']!='passed'):
        raise ValueError('Invalid terrain grid')
    name='streets-of-tarkov' if key=='streets' else key.replace('_','-')
    info={k:meta[k] for k in ('cols','rows','minX','minZ','minY','quantum_m','step_m','valid_nodes','hole_nodes','missing_tile_nodes')}
    info['key']=name
    if key=='lighthouse':
        info.update(tiles=len(meta['terrain_tiles']),bridges=sum(a.get('kind')=='bridge' and a.get('feature')!='raised_deck' for a in load('surfaces')))
    if not meta.get('draw_terrain',True):
        info.update(draw_terrain=False,unsupported_in_bounds=meta.get('unsupported_in_bounds',meta['missing_tile_nodes']))
    info['solids']=[] if pack else [[a['kind'],a['base_y_m'],a['top_y_m'],a['polygon']] for a in load('rocks')]
    # Pack only derived display geometry. The combined relief stream is gzipped once.
    mesh=b''
    # Per-map limits above audited maxima 36.463 / 53.361 / 63.311 / 3.283 m.
    limits={'reserve':40.,'woods':46.,'customs':20.,'shoreline':55.,'interchange':65.,'ground_zero':4.,'lighthouse':67.,'streets':7.}
    folder='lowpoly_pilot' if key=='reserve' else 'lowpoly_batch1'
    source=root.parent/folder/f'{key}_rocks_lowpoly.json'
    if pack: source=pack['rock_metadata']
    if key in limits or source.exists():
        spec=json.loads(source.read_bytes())
        packed=(pack['rock_mesh'] if pack else source.with_suffix('.bin.gz')).read_bytes()
        wide=spec['index_type']=='uint32'
        stride=4 if wide else 2
        if spec['map']!=key or spec['vertex_count']>(1000000 if wide else 65536):
            raise ValueError('Wrong rock tile or index capacity')
        if (spec['version'],spec['index_type'],spec['position_type'],spec['endian'])!=(1,'uint32' if wide else 'uint16','uint16','little'):
            raise ValueError('Unsupported rock format')
        if hashlib.sha256(packed).hexdigest()!=spec['sha256_gzip']:
            raise ValueError('Rock checksum mismatch')
        mesh=gzip.decompress(packed)
        split=spec['vertex_count']*6
        if split!=spec['index_byte_offset'] or len(mesh)!=split+stride*spec['index_count']:
            raise ValueError('Rock stream size mismatch')
        ranges=[]
        v=i=0
        for a in spec['instances']:
            if (a['vertex_first'],a['index_first'])!=(v,i):
                raise ValueError('Noncontiguous rock range')
            # Check global indices before subtraction, including faces crossing instance boundaries.
            stop=v+a['vertex_count']
            bound=min(65535*math.hypot(*a['scale']),limits.get(key,math.inf))
            if not all(math.isfinite(u) for u in a['offset']+a['scale']):
                raise ValueError('Non-finite rock transform')
            for k in range(v,stop):
                if not any(o+q*s for o,q,s in zip(a['offset'],struct.unpack_from('<3H',mesh,k*6),a['scale'])):
                    raise ValueError('Rock vertex at origin '+a['id'])
            for j in range(i,i+3*a['triangle_count'],3):
                indices=struct.unpack_from('<3I' if wide else '<3H',mesh,split+j*stride)
                if min(indices)<v or max(indices)>=stop:
                    raise ValueError('Cross-instance rock face '+a['id'])
                pts=[tuple(q*s for q,s in zip(struct.unpack_from('<3H',mesh,k*6),a['scale'])) for k in indices]
                if any(math.dist(pts[k],pts[k-1])>bound+1e-5 for k in range(3)):
                    raise ValueError('Oversized rock edge '+a['id'])
            ranges.append([a['id'],a['vertex_count'],a['triangle_count'],a['offset'],a['scale']])
            v+=a['vertex_count']
            i+=3*a['triangle_count']
        expected=pack['rock_ids'] if pack else {a['id'] for a in load('rocks') if a['kind']=='rock'}
        if len(expected)!=len(ranges) or expected!={a[0] for a in ranges} or (v,i)!=(spec['vertex_count'],spec['index_count']):
            raise ValueError('Incomplete rock coverage')
        info['rocks_lowpoly']={'vertices':v,'indices':i,'ranges':ranges}
        if wide:info['rocks_lowpoly']['indexBytes']=4
        info['solids']=[s for s in info['solids'] if s[0]!='rock']
    info['plates']=[[a['y_m'],a['polygon']] for s in load('surfaces') for a in s['plates']]
    info['slopes']=[a for s in load('surfaces') for a in s['slopes_xyz']]
    # Refer to the original XYZ stream, keeping inclined sections and decks out of the DEM.
    offset=0
    info['surface_spans']=[]
    for s in load('surfaces'):
        count=len(s['slopes_xyz'])
        if s.get('kind') in ('bridge','inclined_surface') and count and not s.get('is_cap'):
            info['surface_spans'].append([offset,count,s.get('feature') or s['kind']])
            if s.get('section_role') in ('support','perimeter') and s.get('building_id') and s.get('ordinal'):
                info.setdefault('surface_owners',{})[offset]=[s['building_id'],s['ordinal']]
        offset+=count
    openings=load('native_openings')
    guards=load('portals')
    info['portals']=[[a['id'],a['source']] for a in guards]
    guard=unary_union([Polygon(p[0],p[1:]).buffer(0) for a in guards for p in a['polygon']])
    sites={}
    info['skirts']=[]
    for id,b in load('buildings').items():
        sites[id]={k:r['y_m'] for k,r in b['levels'].items()}
        if pack and 'building_sections' in pack:
            for s in b['skirt_segments']:
                top,low=s['top_y_m'],s['bottom_y_m']
                if top>s['soffit_y_m']+.001 or not 0<top-low<=2.001:raise ValueError('Invalid local skirt')
                info['skirts'].append([id,top,low,[s['xz']]])
            continue
        edges=[]
        mask=guard
        if b.get('requires_entry_trim'):
            x,z=b['center_xz']
            m=openings['cell_m']*.51
            mask=unary_union([box(u-m,v-m,u+m,v+m) for u,v in openings['centres_xz'] if abs(u-x)<60 and abs(v-z)<60])
        for ring in b['skirt_edges_xz']:
            line=LineString(ring).difference(mask)
            for seg in getattr(line,'geoms',[line]):
                if seg.length>.01:
                    edges.append([[round(x,4),round(z,4)] for x,z in seg.coords])
        info['skirts'].append([id,b['skirt_top_y_m'],b['skirt_bottom_y_m'],edges])
        if id=='radar':info['plates'].append([b['base_y_m'],b['footprint']])
        print(id,len(edges),end=' ')
    if pack:
        info.update(structures=pack['structures'],fences=pack['fences'])
    if pack and 'props' in pack:
        info['props']=pack['props']
        mesh+=pack['prop_bytes']
    points=[]
    for p in load('points'):
        x,y,z=p['xyz']
        target=p.get('snap_y_m')
        points.append([x,z,y if target is None or p.get('review') else target,y,p['class'],int(bool(p.get('review')))])
    if pack:
        info.update({k:pack[k] for k in ('subsurface','border','water','building_sections','bridge_paint') if k in pack})
        if key=='reserve' and not points: points=json.loads(Path('overrides/ReserveAnchors.json').read_bytes())
        if key!='reserve' and pack.get('previous'):
            previous,anchors=pack['previous']
            if not points: points=anchors
            if not pack['surfaces']:
                for k in ('plates','slopes'):info[k]=previous[k]
            if not pack['portals']:
                for k in ('portals','skirts'):info[k]=previous[k]
            info['solids']=[a for a in previous['solids'] if a[0]=='hard']
        if 'hard' in pack:info['solids']=[[a['kind'],a['base_y_m'],a['top_y_m'],a['polygon']] for a in pack['hard']]
    if pack and 'street' in pack:info['street']=pack['street']
    raw=b''.join(gzip.decompress((pack[k] if pack else root/f'{key}_terrain_{k}.bin.gz').read_bytes()) for k in ('dem','holes'))
    from native_openings import opening_patch
    patch=opening_patch(info,raw,openings,pack.get('boundary') if pack else None)
    if patch:
        if set(dict(patch['offsets'])).intersection(info.get('border',{}).get('skip',[])):
            raise ValueError('Overlapping terrain patch owners')
        info['openings']=patch
    head=dump([info,points])
    data=gzip.compress(struct.pack('<I',len(head))+head+raw+mesh,mtime=0)
    # A pack build publishes terrain together with the matching building mesh.
    directory='.local' if '--stage-relief' in sys.argv else 'maps'
    Path(f'{directory}/{name}.relief.bin').write_bytes(data)
    print(name,len(data))
    return sites

if __name__=='__main__':
    sites=json.loads(Path('overrides/TerrainLevels.json').read_bytes())
    for k in ('shoreline','interchange','ground_zero'):
        sites[k]=compile_map(Path(sys.argv[1]),k)
    Path('overrides/TerrainLevels.json').write_bytes(dump(sites))
