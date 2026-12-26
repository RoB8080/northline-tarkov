"""Compile local storeys without renumbering shared drawing coordinates."""
from collections import defaultdict
import json, math
from shapely import Point, Polygon, union_all, prepare, STRtree
from shapely.geometry.polygon import orient

def shape(p):
    return union_all([Polygon(r[0],r[1:]).buffer(0) for r in p])

def pieces(area):
    if area.is_empty or area.area<.001:return
    if area.geom_type=='Polygon':
        p=orient(area,sign=1)
        yield [list(r.coords) for r in [p.exterior,*p.interiors]]
    else:
        for p in area.geoms:yield from pieces(p)

class Sections:
    def __init__(self,pack):
        data=pack['building_sections']
        self.sheets=defaultdict(list)
        self.owners={}
        self.extents=[]
        self.cover=[]
        for b in data['buildings']+data.get('background',[]):
            key=b['building_id']
            for ix in b['cover_indices']:
                a=pack['surfaces'][ix]
                if a['plates']:raise ValueError('Unsupported flat cover')
                if not a['slopes_xyz']:continue
                pts=a['slopes_xyz'][0]
                self.cover.append(dict(kind='cover',group='Cover/'+(a.get('feature') if a.get('feature') in ('gate','vault','portal_frame') else a['kind']),tower=key,
                    level=(a['ordinal'] or 1)+.5,coverOrdinal=a['ordinal'],surfaceIndex=ix,
                    baseY=a['bottom_y'],topY=a['top_y'],triangles=a['slopes_xyz'],
                    rings=[[[x,z] for x,y,z in pts]]))
            if not b['levels']:continue
            name=pack['buildings'].get(key,{}).get('name',key)
            if key.startswith(('auto_','island_')):name='建筑 '+str(len(self.extents)+1).zfill(2)
            if key=='gz_underground':name='地下通道'
            self.extents.append(dict(kind='extent',tower=key,group='Buildings/'+name,level=0,
                rings=max(b['footprint'],key=lambda p:Polygon(p[0]).area)))
            for l in b['levels']:
                area=shape(l['footprint'])
                prepare(area)
                self.sheets[l['sheet']].append((key,l,area))
                self.owners[key,l['ordinal']]=l
        self.index={k:STRtree([a for _,_,a in v]) for k,v in self.sheets.items()}
        pack['surfaces']=[a for a in pack['surfaces'] if not a.get('is_cap')]

    def lookup(self,sheet,x,z,y):
        items=self.sheets[sheet]
        if len(items)==1:return items[0]
        p=Point(x,z)
        ix=self.index[sheet].query(p,predicate='intersects')
        if not len(ix):ix=self.index[sheet].query_nearest(p)
        return items[min(ix,key=lambda i:(abs(items[i][1]['floor_y']-y),i))]

    def walls(self,sheet,shape_node,feature):
        # Preserve SVG path traversal, including interior rings and closing edges.
        runs=json.loads(shape_node.attrib['data-y-runs'])
        count=int(shape_node.attrib['data-samples'])
        if not runs or runs[0][0]!=0 or any(a[0]>=b[0] for a,b in zip(runs,runs[1:])):raise ValueError('Invalid Y runs')
        groups=defaultdict(list)
        n=idx=0
        for ring in feature['rings']:
            for a,b in zip(ring,ring[1:]):
                steps=math.ceil(math.dist(a,b)-1e-8)
                p=a
                for j in range(steps):
                    q=b if j+1==steps else [round(u+(v-u)*(j+1)/steps,6) for u,v in zip(a,b)]
                    if idx+1<len(runs) and n==runs[idx+1][0]:idx+=1
                    _,lo,hi,ceiling,flag=runs[idx]
                    if not 0<hi-lo<=14.1:raise ValueError(('Invalid segment',lo,hi))
                    key,l,_=self.lookup(sheet,(p[0]+q[0])/2,(p[1]+q[1])/2,lo)
                    parts=groups[key,l['ordinal']]
                    if j and parts and parts[-1][2:4]==p and parts[-1][4:]==[lo,hi]:parts[-1][2:4]=q
                    else:parts.append([*p,*q,lo,hi])
                    p=q;n+=1
        if n!=count or idx+1!=len(runs):raise ValueError(('Profile count',sheet,n,count))
        for (key,f),segments in groups.items():
            level=self.owners[key,f]
            yield dict(feature,tower=key,level=f,baseY=level['floor_y'],altitude=level['floor_y'],
                profile=segments,profileSamples=count if len(groups)==1 else None)

    def slabs(self,sheet,feature):
        area=Polygon(feature['rings'][0],feature['rings'][1:]).buffer(0)
        for owner,l,outline in self.sheets[sheet]:
            if not outline.intersects(area):continue
            local=area.intersection(outline)
            for patch in l['floor_patches']:
                if local.is_empty:break
                zone=shape(patch['polygon'])
                for rings in pieces(local.intersection(zone)):
                    yield dict(feature,rings=rings,tower=owner,level=l['ordinal'],altitude=l['floor_y'],baseY=patch['y'])
                local=local.difference(zone)
            for rings in pieces(local):
                yield dict(feature,rings=rings,tower=owner,level=l['ordinal'],baseY=l['floor_y'],altitude=l['floor_y'])

    def assign(self,f):
        sheet='buildings/'+f['tower']+'_'+('B1' if f['level']<0 else 'M' if f['level']==1.5 else str(f['level'])+'F')+'.svg'
        if sheet not in self.sheets:return f
        p=f['rings'][0][0]
        key,l,_=self.lookup(sheet,*p,f['baseY'])
        result=dict(f,tower=key,level=l['ordinal'])
        if f.get('upperLevel') is not None:
            levels=[num for b,num in self.owners if b==key and num>l['ordinal']]
            if levels:result['upperLevel']=min(levels)
        return result
