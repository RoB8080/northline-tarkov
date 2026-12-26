"""Offline regression checks for optional static props in standalone packs."""
import gzip
import hashlib
import struct
import sys
import unittest
from pathlib import Path
from unittest.mock import Mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from reserve_extra import props


class StaticProps(unittest.TestCase):
    def setUp(self):
        n = 67
        xyz = struct.pack("<9H", 0,0,0, 100,0,0, 0,100,0) * n
        data = xyz + struct.pack(f"<{3*n}H", *range(3*n))
        blob = gzip.compress(data)
        self.file = Mock()
        self.file.read_bytes.return_value = blob
        self.spec = dict(map="reserve", version=1, endian="little", position_type="uint16",
                         index_type="uint16", index_byte_offset=len(xyz), bytes=len(data),
                         vertex_count=n*3, index_count=n*3, sha256_gzip=hashlib.sha256(blob).hexdigest(),
                         instances=[dict(id=str(i), kind="dumpster", material="metal",
                                         offset=[i,1,1], scale=[.01]*3, vertex_first=i*3,
                                         index_first=i*3, vertex_count=3, triangle_count=1)
                                    for i in range(n)])

    def compile(self):
        return props({"prop_mesh": self.file}, lambda _: self.spec, [])[0]

    def test_extra_cover(self):
        self.assertEqual(len(self.compile()["ranges"]), 67)

    def test_incomplete(self):
        self.spec["instances"].pop()
        with self.assertRaisesRegex(ValueError, "Incomplete"):
            self.compile()

    def test_duplicate(self):
        self.spec["instances"][-1]["id"] = "0"
        with self.assertRaisesRegex(ValueError, "Overlapping"):
            self.compile()

    def test_overflow(self):
        self.spec["instances"][-1]["triangle_count"] = 2
        with self.assertRaisesRegex(ValueError, "overflow"):
            self.compile()


if __name__ == "__main__":
    unittest.main()
