#!/usr/bin/env python3
"""B068: a swap by bones (piece-N) gets its own colour card; the torso own pieces no longer hold its bones.
Run: python3 test_fuse_colour_piece.py   (needs disc models in the game web/assets)"""
import contextlib, io, json, os, shutil, sys, unittest
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import fuse, fuse_colour as fc

OUT = "m899b068"
def have(*ids): return all(os.path.exists(fuse.MODELS + "/%s/anim.json" % i) for i in ids)


@unittest.skipUnless(have("m143clok", "m005grey"), "disc models not present")
class SwapCardTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with contextlib.redirect_stdout(io.StringIO()):
            fuse.main(["--base", "m143clok", "--part", "piece", "--base-bones", "17,18", "--donor", "m005grey", "--donor-bones", "5,6", "--out", OUT, "--no-engine-check"])
        cls.info = json.load(open("%s/%s/build_info.json" % (fuse.FUS, OUT)))
        cls.pm, cls.model, cls.tex = fc.piece_bone_map(OUT)

    @classmethod
    def tearDownClass(cls): shutil.rmtree("%s/%s" % (fuse.FUS, OUT), ignore_errors=True)

    def test_swap_has_its_own_piece(self):
        pid = self.info["ops"][0]["piece_id"]
        self.assertEqual(pid, "piece-17")
        self.assertIn(pid, self.pm)
        self.assertEqual(set(self.pm[pid]), set(self.info["ops"][0]["mesh_bones"][0]))

    def test_own_pieces_do_not_hold_the_swapped_bones(self):
        pid = self.info["ops"][0]["piece_id"]; swapped = set(self.pm[pid])
        for other, bs in self.pm.items():
            if other != pid: self.assertFalse(swapped & set(bs), other)

    def test_every_bone_with_faces_is_in_exactly_one_piece(self):
        seen = [b for bs in self.pm.values() for b in bs]
        self.assertEqual(len(seen), len(set(seen)))
        self.assertEqual(set(seen), {b for b, bone in enumerate(self.model["bones"]) if bone["faces"]})

    def test_live_sheet_and_report_carry_the_card(self):
        rep = fc.piece_report(self.model, self.tex, self.pm)
        self.assertIn("piece-17", rep)
        self.assertIn("piece-17", fc.live_sheet(OUT)["pieces"])


if __name__ == "__main__": unittest.main(verbosity=2)
