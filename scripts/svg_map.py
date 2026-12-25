"""Offline preparation. Run at repository root, with svgelements 1.9.6."""
import json, sys, math
import xml.etree.ElementTree as ET
from pathlib import Path

# Force the scalar path evaluator without probing optional NumPy for every point.
sys.modules['numpy'] = None
sys.modules['scipy'] = None
from svgelements import SVG, Path as Vector, Group, Use, Move, Line, Close


layers = {'Ground_Floor':1,'Bunkers':-1,'Ground_Level':0,'Underground_Level':-1,'Underground':-1,'Basement':-1,**{name+'_Floor':i+1 for i,name in enumerate(['First','Second','Third','Fourth','Fifth','Sixth'])}}
def parse(path,meta,audit=None):
    # svgelements silently expands a dangling <use> to an empty group.
    root=ET.parse(path).getroot()
    ids={e.get('id') for e in root.iter() if e.get('id')}
    missing=[]
    for e in root.iter():
        if e.tag.split('}')[-1]=='use':
            ref=e.get('href') or e.get('{http://www.w3.org/1999/xlink}href','')
            if not ref.startswith('#') or ref[1:] not in ids:
                missing.append(ref)
    if missing:
        print('Unresolved SVG references:',Path(path).name,missing)
    if audit is not None:
        audit['missingRefs']=missing
    features=[]
    svg=SVG.parse(str(path))
    viewbox = list(map(float,svg.values['viewBox'].split()))
    [x0,z0],[x1,z1] = meta.get('svgBounds') or meta['bounds']
    def world2(p):
        return [round(x0+(x1-x0)*(p.x-viewbox[0])/viewbox[2],3),round(z0+(z1-z0)*(p.y-viewbox[1])/viewbox[3],3)]
    
    def visit(obj,level,groups,kind):
        if isinstance(obj,(Group,Use)):
            for child in obj:
                visit(child,level,groups+[obj.id or ''],obj.values.get('class') or kind)
            return
        if not hasattr(obj,'as_path') and not isinstance(obj,Vector) and type(obj).__name__!='Circle':
            raise ValueError(f'Unsupported SVG element: {type(obj).__name__} in {groups}')
        path=Vector(obj)
        path.reify()
        rings=[]
        for sub in path.as_subpaths():
            ring=[]
            for seg in sub:
                if isinstance(seg,(Move,Line,Close)):
                    pts=[seg.end]
                else:
                    n=min(80,max(3,math.ceil(math.hypot(seg.start.x-seg.end.x,seg.start.y-seg.end.y)/1.2)))
                    pts=[seg.point(i/n) for i in range(1,n+1)]
                for p in pts:
                    v=world2(p)
                    if not ring or ring[-1]!=v:
                        ring.append(v)
            if len(ring)>=2:
                rings.append(ring)
        if not rings and layer.id=='Ground_Floor' and groups[-1]=='Wall':
            if audit is not None:audit.setdefault('degenerate',[]).append(str(obj.id))
            return
        if not rings:
            raise ValueError(f'Empty SVG geometry in {groups}')
        if rings:
            features.append(dict(level=level,group='/'.join(groups[1:]),kind=kind or obj.values.get('class',''),rings=rings))
    for layer in svg:
        if isinstance(layer,Group):
            if layer.id not in layers:print('unmapped layer',layer.id)
            level=layers.get(layer.id,0)
            # Interchange's First_Floor SVG layer is the shopping level above the garage.
            if meta.get('key')=='interchange' and level>0:
                level=next(int(l['name'][0]) for l in meta['layers'] if l.get('svgLayer')==layer.id)
            visit(layer,level,[],'')
    if audit is not None:
        audit['features']=len(features)
    return viewbox,features
