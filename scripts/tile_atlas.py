"""Offline tile stitching; Pillow required only at map sync time."""
from pathlib import Path
import sys

def compile_tiles(key,meta):
    from PIL import Image
    layers=[(1,meta)]+[(2 if l['name']=='Second Level' else -1,l) for l in meta.get('layers',[])]
    a,b,c,d=meta['transform']
    size=meta.get('tileSize',256)
    assert meta['coordinateRotation']==270
    meta['raster']={'transform':[a,b,c,d],'tileSize':size,'floors':[]}
    for level,layer in layers:
        path=layer['tilePath'].split('/maps/')[1]
        atlas=Image.new('RGBA',(2048,2048))
        for x in range(8):
            for y in range(8):
                with Image.open(Path('sources/tiles')/path.format(z=3,x=x,y=y)) as im:
                    assert im.size==(256,256)
                    atlas.paste(im.convert('RGBA'),(x*256,y*256))
        assert atlas.getchannel('A').getbbox(), 'Empty atlas'
        atlas.save(f'maps/{key}.{level}.webp',lossless=True,method=3)
        meta['raster']['floors'].append(level)
    (x,z),(u,v)=meta['bounds']
    return [0,0,2048,2048],[dict(level=0,kind='land',group='Base',rings=[[[x,z],[u,z],[u,v],[x,v],[x,z]]])]
