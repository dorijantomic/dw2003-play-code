#!/usr/bin/env python3
"""B077: an arm PAIR (one op, both sides) used ONE scale taken from the left side. A donor whose two arms are not mirror images of each other
(Dukemon: shield left, lance right; Giru) then came out 0.876 / 1.606 of the base arms. Rule: the pair keeps one shared scale only when the donor
sides are mirror images relative to the base sides (donor left/right box length = base left/right box length); otherwise each side is scaled to its
own base side and is NOT evened to the other. Single-side ops of two donors are evened only when the BASE sides are mirror images."""
import os, sys, json, tempfile, unittest
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import fuse
from test_fuse_bones import build, clean, have, numbers, OUT as FUS

G = "m005grey"
OUT = "m899p1"
BAND = (0.85, 1.15)


def box_lengths(out):
    """per op side of the build: (side id, box length new / box length base) from the finished model, the same measure the length band uses"""
    info = json.load(open("%s/%s/build_info.json" % (FUS, out))); base = fuse.load_model(info["base"])
    new = fuse.Src(); new.spec = out; new.path = "%s/%s/anim.json" % (FUS, out); new.m = json.load(open(new.path)); new.fk = fuse.FK(new.m); new.tex = None
    an_n = fuse.analyse(new, units=False); an_b = fuse.analyse(base)
    return [(op["side_ids"][k], float(fuse.mesh_box(an_n, ch)[0] / fuse.mesh_box(an_b, ch)[0])) for op in info["ops"] for k, ch in enumerate(op["base_bones"])]


class PairScale(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.NamedTemporaryFile("w", suffix=".json", delete=False)
        json.dump({"m369duke": {"arms-left": [1, 2, 3, 4], "arms-right": [11, 12, 13]}}, self.tmp); self.tmp.close()
        self.old = os.environ.get("FUSE_OVERRIDES"); os.environ["FUSE_OVERRIDES"] = self.tmp.name
    def tearDown(self):
        if self.old is None: os.environ.pop("FUSE_OVERRIDES", None)
        else: os.environ["FUSE_OVERRIDES"] = self.old
        os.unlink(self.tmp.name); clean(OUT)

    @unittest.skipUnless(have(G, "m369duke"), "disc models not present")
    def test_dukemon_pair_both_sides_in_band(self):
        build("--base", G, "--part", "arms", "--donor", "m369duke", "--out", OUT); got = box_lengths(OUT); print("dukemon pair", got)
        self.assertEqual(sorted(s for s, _ in got), [0, 1])
        for s, r in got: self.assertTrue(BAND[0] - 0.005 <= r <= BAND[1] + 0.005, (s, r))
        rows = numbers(OUT); print("dukemon pair, the check numbers", [(r["side_id"], round(r["length_ratio"], 3)) for r in rows])
        for r in rows: self.assertTrue(BAND[0] - 0.005 <= r["length_ratio"] <= BAND[1] + 0.005, r)

    @unittest.skipUnless(have(G, "m366giru"), "disc models not present")
    def test_giru_pair_both_sides_in_band(self):
        build("--base", G, "--part", "arms", "--donor", "m366giru", "--out", OUT); got = box_lengths(OUT); print("giru pair", got)
        for s, r in got: self.assertTrue(BAND[0] - 0.005 <= r <= BAND[1] + 0.005, (s, r))
        rows = numbers(OUT); print("giru pair, the check numbers", [(r["side_id"], round(r["length_ratio"], 3)) for r in rows])
        for r in rows: self.assertTrue(BAND[0] - 0.005 <= r["length_ratio"] <= BAND[1] + 0.005, r)

    @unittest.skipUnless(have(G, "m019kabu"), "disc models not present")
    def test_mirror_pair_keeps_one_scale_and_one_op(self):
        info, _ = build("--base", G, "--part", "arms", "--donor", "m019kabu", "--donor-chain", "upper", "--out", OUT)
        self.assertEqual(len(info["ops"]), 1); self.assertEqual(info["ops"][0]["side_ids"], [0, 1])


if __name__ == "__main__": unittest.main()
