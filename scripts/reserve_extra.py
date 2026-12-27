"""Reserve v1 extended display records. Coordinates are world metres."""
import gzip,math,hashlib,struct
from shapely.geometry import Polygon
from shapely import constrained_delaunay_triangles

def props(paths,get,structures,key="reserve"):
    spec=get('prop_metadata')
    packed=paths['prop_mesh'].read_bytes()
    if (spec['endian'],spec['position_type'],spec['index_type'],spec['map'],spec['version'])!=('little','uint16','uint16',key,1):
        raise ValueError('Unsupported prop encoding')
    if hashlib.sha256(packed).hexdigest()!=spec['sha256_gzip']:raise ValueError('Prop hash')
    data=gzip.decompress(packed)
    v=i=0
    split=spec['index_byte_offset']
    rows=[]
    colors=[]
    ids={row[4] for row in structures}
    if len(data)!=spec['bytes'] or split!=spec['vertex_count']*6 or split+spec['index_count']*2!=len(data):
        raise ValueError('Prop byte ranges')
    for a in spec['instances']:
        count=a['triangle_count']
        if type(count) is not int or count<1 or type(a['vertex_count']) is not int or a['vertex_count']<3:
            raise ValueError('Invalid prop counts')
        end=v+a['vertex_count']
        if end>spec['vertex_count'] or i+3*count>spec['index_count']:raise ValueError('Prop range overflow')
        if (a['vertex_first'],a['index_first'])!=(v,i) or a['id'] in ids:raise ValueError('Overlapping prop')
        ids.add(a['id'])
        off,scale=a['offset'],a['scale']
        points=[tuple(o+q*s for o,q,s in zip(off,struct.unpack_from('<3H',data,j*6),scale)) for j in range(v,end)]
        if any(len(p)!=3 or not 0<math.hypot(*p)<(1600 if key=="shoreline" else 1100 if key=="lighthouse" else 1000) for p in points):raise ValueError('Prop origin')
        for j in range(i,i+3*count,3):
            idx=struct.unpack_from('<3H',data,split+j*2)
            if min(idx)<v or max(idx)>=end:raise ValueError('Cross-prop triangle')
            tri=[points[n-v] for n in idx]
            if any(math.dist(tri[k],tri[k-1])>min(46 if key in ("customs","streets") and a["kind"]=="gantry" else 27 if key=="shoreline" and a["kind"]=="gantry" else 44 if key=="lighthouse" else 27 if key=="customs" else 22,65535*math.hypot(*scale))+.0001 for k in range(3)):
                raise ValueError('Oversized prop edge')
        rows.append([a['id'],end-v,count,off,scale])
        colors.append([a['kind'],a['material']])
        v=end
        i+=3*count
    if not rows or (v,i)!=(spec['vertex_count'],spec['index_count']) or len(rows)!=spec.get('instance_count',len(rows)):raise ValueError('Incomplete prop mesh')
    meta=dict(vertices=v,indices=i,ranges=rows,colors=colors)
    fields=('building_id','ordinal','bottom_y','top_y','is_cap','section_role')
    def attachment(row):
        out={k:row[k] for k in fields if row.get(k) is not None}
        if 'is_cap' in out and type(out['is_cap']) is not bool:raise ValueError('Invalid prop cap')
        if 'section_role' in out and not isinstance(out['section_role'],str):raise ValueError('Invalid prop role')
        if 'ordinal' in out and (type(out['ordinal']) not in (int,float) or not out['ordinal']):
            raise ValueError('Invalid prop level')
        if 'bottom_y' in out and 'top_y' in out and not (-5000<out['bottom_y']<=out['top_y']<5000):
            raise ValueError('Invalid prop elevation')
        return out
    instances=[]
    for a in spec['instances']:
        item=attachment(a)
        parts=[]
        stop=a['index_first']
        for p in a.get('parts',[]):
            extra=attachment(p)
            if not extra:continue
            start,n=p['index_first'],p['triangle_count']
            if type(start)!=int or type(n)!=int or n<=0 or start%3 or start<stop or start+3*n>a['index_first']+3*a['triangle_count']:
                raise ValueError('Invalid prop part span')
            stop=start+3*n
            parts.append(dict(extra,index_first=start,triangle_count=n,part=p.get('part')))
        if parts:item['parts']=parts
        if item:instances.append(dict(item,id=a['id']))
    if instances:meta['instances']=instances
    return meta,data

def underground(u,key="reserve"):
    layers=[[s['id'],s['y_m'],s['floor'],s['full_wall'],s.get('low_wall',s.get('half_wall',[])),s.get('mid_wall',[])] for s in u['layers']]
    flights=[]
    slopes=[]
    for f in u['flights']:
        if f['kind']=='flight' and (not f['low_floor'] or not f['high_floor'] or len(f['connect'])!=2):raise ValueError('Unmatched flight')
        for tri in f['triangles_xyz']:
            if len(tri)!=3 or not all(0<math.hypot(*p)<1000 and math.dist(p,tri[i-1])<45 for i,p in enumerate(tri)):
                raise ValueError('Invalid underground triangle')
        group=flights if f['kind']=='flight' else slopes
        group.append([f['id'],f['connect'],f['triangles_xyz']])
    if key=='reserve' and (len(layers),len(flights))!=(85,139):raise ValueError('Incomplete B1')
    return dict(layers=layers,flights=flights,slopes=slopes,doors=[[d['id'],d['y_m'],d['polygon']] for d in u['doors']],
                markers=[[m['id'],m['kind'],m['xyz']] for m in u['markers']])

def clip_border(pack,boundary):
    """Rebuild just perimeter cells. Never extend a cell over a hole or missing tile."""
    poly=Polygon(boundary[0][0])
    if len(boundary)!=1 or len(boundary[0])!=1 or not poly.is_valid:raise ValueError('Perimeter')
    m=pack['terrain_dem']
    w,h=m['cols'],m['rows']
    step=m['step_m']
    x0,z0=m['minX'],m['minZ']
    dem=struct.unpack('<%dH'%(w*h),gzip.decompress(pack['dem'].read_bytes()))
    holes=gzip.decompress(pack['holes'].read_bytes())
    def hole(i):return holes[i//8]&(1<<(i%8))
    def xz(i):return (x0+step*(i%w),z0+step*(i//w))
    def y(i):
        if dem[i]==65535:
            # Boundary only: extend nearest valid slope sample, never zero-fill.
            options=[i+a+b*w for b in range(-3,4) for a in range(-3,4)]
            i=min((j for j in options if 0<=j<w*h and dem[j]<65534 and not hole(j)
                   and abs(j%w-i%w)<=3),key=lambda j:math.dist(xz(j),xz(i)),default=None)
            if i is None:return None
        return m['minY']+dem[i]*m['quantum_m']
    cells=set()
    for p,q in zip(boundary[0][0],boundary[0][0][1:]):
        for row in range(math.floor((min(p[1],q[1])-z0)/step)-1,math.floor((max(p[1],q[1])-z0)/step)+2):
            for col in range(math.floor((min(p[0],q[0])-x0)/step)-1,math.floor((max(p[0],q[0])-x0)/step)+2):
                if 0<=row<h-1 and 0<=col<w-1:cells.add(row*w+col)
    skip=[]
    triangles=[]
    for i in sorted(cells):
        ids=(i,i+1,i+w,i+w+1)
        if any(hole(k) or dem[k]==65534 for k in ids):continue
        if all(dem[k]<65534 for k in ids) and poly.contains(Polygon([xz(k) for k in (i,i+1,i+w+1,i+w)])):continue
        skip.append(i)
        for a,b,c in [(i,i+1,i+w),(i+w+1,i+w,i+1)]:
            patch=poly.intersection(Polygon([xz(k) for k in (a,b,c)]))
            if patch.area<1e-9:continue
            x,z=xz(a)
            ya,yb,yc=y(a),y(b),y(c)
            if None in (ya,yb,yc):continue  # no valid local datum: preserve missing tile
            dx=(yb-ya)/(xz(b)[0]-x)
            dz=(yc-ya)/(xz(c)[1]-z)
            for t in constrained_delaunay_triangles(patch).geoms:
                ring=list(t.exterior.coords)[:3]
                if t.exterior.is_ccw==False:ring.reverse()
                triangles.extend([[round(u,5),round(ya+(u-x)*dx+(v-z)*dz,5),round(v,5)] for u,v in ring])
    return dict(skip=skip,triangles=triangles)
