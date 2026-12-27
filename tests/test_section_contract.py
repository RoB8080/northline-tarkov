"""Small synthetic packs exercise the importer without proprietary geometry."""
import gzip
import hashlib
from pathlib import Path
import struct
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'scripts'))
from native_openings import opening_patch
from reserve_extra import props
from section_mesh import Sections, shape


class Contract(unittest.TestCase):
    def test_door_seal_and_facade(self):
        outline = [[0,0],[4,0],[4,4],[0,4],[0,0]]
        zone = [[1,1],[2,1],[2,2],[1,2],[1,1]]
        level = dict(sheet='g', floor_y=0, ceiling_y=3, ordinal=1, footprint=[[outline]], floor_patches=[])
        wing = dict(building_id='a', levels=[level,dict(level,sheet='upper',ordinal=2,floor_y=3,ceiling_y=6)],
                    footprint=[[outline]],cover_indices=[0])
        portal = dict(source='d', building_id='a', ordinal=1, polygon=zone, bottom_y=0, top_y=2)
        spec = dict(buildings=[wing],portals=[portal],sealed_regions=[dict(building_id='a',floor_y=0,polygon=zone)])
        mesh = dict(slopes_xyz=[[[1,0,1],[1,2,1],[2,2,1]]],plates=[],top_y=2,bottom_y=0)
        pack = dict(buildings={},building_sections=spec,surfaces=[
            dict(mesh,building_id='a',feature='facade',kind='upper_volume',ordinal=1,is_cap=True,
                 playable_top_y=6,bottom_y=6,top_y=30,slopes_xyz=[[[1,6,1],[1,30,1],[2,30,1]]]),
            dict(mesh,source='d',feature='portal_leaf'),
            dict(mesh,source='sub',feature='portal_leaf',layer='below')])
        compiled = Sections(pack)
        self.assertEqual(pack['surfaces'],[])
        self.assertEqual(pack['underground_leaves'][0][:3],['below','unknown','sub'])
        door, facade, sealed = compiled.cover
        self.assertEqual((door['level'],door['tower'],door['state']),(1,'a','unknown'))
        self.assertEqual((facade['level'],facade['playable_top_y']),(2.5,6))
        self.assertEqual(sealed['kind'],'sealed')
        self.assertEqual(shape(level['focus_footprint']).area,15)
        slabs=list(compiled.slabs('g',dict(rings=[outline])))
        self.assertEqual(shape([a['rings'] for a in slabs]).area,15)
        self.assertEqual(compiled.lookup('g',1.5,1.5,0)[0],'a')

    def test_threshold_only_splits_verified_edges_without_filling_holes(self):
        raw=struct.pack('<9H2B',*([10]*9),16,0)
        m=dict(minX=0,minZ=0,minY=0,cols=3,rows=3,step_m=2,hole_nodes=1,quantum_m=.1,
               subsurface={'layers':[['below',.8]]})
        openings=dict(cell_m=1,centres_xz=[[2,2]])
        base=opening_patch(m,raw,openings)
        entry=dict(layer='below',clearance='frame_only',floor_y=.8,state='unknown',
                   polygon=[[[[1.8,1],[2.25,1],[2.25,2],[1.8,2],[1.8,1]]]])
        m['building_sections']={'entrance_boundaries':[entry]}
        result=opening_patch(m,raw,openings)
        self.assertEqual(result['area'],base['area'])
        self.assertEqual(result['area'],15)
        self.assertIn([1.8,.79,1.5],result['vertices'])
        entry['leaves']=['a','b']
        m['building_sections']['portals']=[dict(source=k,top_y=4.) for k in entry['leaves']]
        raised=struct.pack('<9H2B',*([22]*9),16,0)
        self.assertIn([1.8,.79,1.5],opening_patch(m,raised,openings)['vertices'])
        crown=struct.pack('<9H2B',*([34]*9),16,0)
        self.assertIn([1.8,3.4,1.5],opening_patch(m,crown,openings)['vertices'])
        entry['state']='sealed'
        self.assertEqual(opening_patch(m,raw,openings),base)

    def test_prop_ranges(self):
        payload=struct.pack('<12H',0,0,0,100,0,0,0,100,0,0,1,2)
        blob=gzip.compress(payload)
        part=dict(building_id='a',ordinal=1,index_first=0,triangle_count=1,bottom_y=3,top_y=4)
        item=dict(id='one',kind='body',material='military',parts=[part],offset=[1,3,1],scale=[.01]*3,
                  vertex_first=0,vertex_count=3,index_first=0,triangle_count=1,building_id='a',ordinal=2)
        spec=dict(endian='little',position_type='uint16',index_type='uint16',map='reserve',version=1,
                  sha256_gzip=hashlib.sha256(blob).hexdigest(),bytes=len(payload),index_byte_offset=18,
                  vertex_count=3,index_count=3,instances=[item])
        with tempfile.TemporaryDirectory() as tmp:
            f=Path(tmp)/'mesh'
            f.write_bytes(blob)
            def decode():
                return props({'prop_mesh':f},lambda role:spec,[])[0]
            self.assertEqual(decode()['instances'][0]['parts'][0]['ordinal'],1)
            part['triangle_count']=2
            with self.assertRaises(ValueError):decode()
            del item['building_id'],item['ordinal'],item['parts']
            self.assertNotIn('instances',decode())


if __name__=='__main__':
    unittest.main()
