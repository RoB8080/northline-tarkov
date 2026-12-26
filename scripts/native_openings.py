"""Local remeshing of coarse terrain around native open cells."""
import math
import struct
import shapely as sh


def opening_patch(m, raw, openings, boundary=None):
    if not m.get('draw_terrain', True) or not m['hole_nodes'] or not openings['centres_xz']:
        return None
    w, h, step = m['cols'], m['rows'], m['step_m']
    x0, z0 = m['minX'], m['minZ']
    dem = struct.unpack_from(f'<{w*h}H', raw)
    bits = raw[2*w*h:]
    # Undo decimal rounding of the native tile lattice before union. Without
    # this, adjacent cells can leave spurious micron-wide strips of terrain.
    size = openings['cell_m']
    if not 0 < size <= step:
        raise ValueError('Invalid opening resolution')
    cx, cz = openings['centres_xz'][0]
    cells = set()
    for x, z in openings['centres_xz']:
        a, b = round((x-cx)/size), round((z-cz)/size)
        if max(abs(cx+a*size-x), abs(cz+b*size-z)) > .0001:
            raise ValueError('Inconsistent native opening grid')
        cells.add((a,b))
    from shapely.affinity import affine_transform
    union = sh.union_all([sh.box(a,b,a+1,b+1) for a,b in sorted(cells)]).simplify(0)
    holes = affine_transform(union,[size,0,0,size,cx-size/2,cz-size/2])
    border = sh.Polygon(boundary[0][0]) if boundary else None
    sh.prepare(holes)
    if border is not None:
        sh.prepare(border)
    affected = set()
    for i in range(w*h):
        if bits[i>>3] & (1<<(i&7)):
            for col in (i%w-1,i%w):
                for row in (i//w-1,i//w):
                    if 0<=col<w-1 and 0<=row<h-1:
                        affected.add(row*w+col)
    vertices, indices, rims, offsets = [], [], [], []
    lookup = {}
    area = 0.
    def xyz(i):
        return x0+step*(i%w), z0+step*(i//w)
    def height(i):
        return m['minY']+dem[i]*m['quantum_m']
    edge = holes.boundary
    for i in sorted(affected):
        offsets.append([i,len(indices)])
        corners = [j for j in (i,i+1,i+w+1,i+w) if dem[j]<65534]
        # Never interpolate across an unloaded tile.
        if len(corners)<3:
            continue
        faces = [(i,i+1,i+w),(i+w+1,i+w,i+1)] if len(corners)==4 else [corners]
        for a,b,c in faces:
            src = sh.Polygon([xyz(a),xyz(b),xyz(c)])
            if border is not None and not border.covers(src):
                src = src.intersection(border)
            if src.area==0 or holes.covers(src):
                continue
            patch = src.difference(holes) if holes.intersects(src) else src
            x,z = xyz(a)
            u,v = xyz(b)
            r,s = xyz(c)
            det = (u-x)*(s-z)-(r-x)*(v-z)
            dy = ((height(b)-height(a))*(s-z)-(height(c)-height(a))*(v-z))/det
            dz = ((height(c)-height(a))*(u-x)-(height(b)-height(a))*(r-x))/det
            def vertex(pt):
                key = tuple(round(q,5) for q in pt)
                if key not in lookup:
                    y = height(a)+(key[0]-x)*dy+(key[1]-z)*dz
                    lookup[key] = len(vertices)
                    vertices.append([key[0],round(y,5),key[1]])
                return lookup[key]
            total = 0.
            for tri in sh.constrained_delaunay_triangles(patch).geoms:
                if tri.area<1e-8:
                    continue
                pts = list(tri.exterior.coords)[:3]
                if not tri.exterior.is_ccw:
                    pts.reverse()
                ids = list(map(vertex,pts))
                if len(set(ids))!=3:
                    continue
                indices.extend(ids)
                total += tri.area
            if abs(total-patch.area)>.00001:
                raise ValueError('Opening triangulation lost area')
            area += total
            if patch.area and holes.intersects(src):
                for line in sh.get_parts(patch.boundary.intersection(edge)):
                    if line.geom_type!='LineString':
                        continue
                    ids = list(map(vertex,line.coords))
                    rims.extend([a,b] for a,b in zip(ids,ids[1:]) if a!=b)
    return dict(vertices=vertices,indices=indices,offsets=offsets,rims=rims,area=round(area,5),native=len(cells),cell=size)
