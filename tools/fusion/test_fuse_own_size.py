#!/usr/bin/env python3
"""JOB 1 (2026-11-26): the size of the torso's OWN pieces. A part (or any bone set) given with --size and no --donor is scaled at its joint: the mesh of its
bones and the offsets between them grow by the factor, the first bone keeps the joint (gap 0), the directions do not change (follow under 1 degree), the
other bones do not move. Private; needs the disc models. Run: python3 test_fuse_own_size.py"""
import contextlib, io, json, os, sys, unittest
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import fuse
from test_fuse_bones import build, numbers, clean, have

OUT = "m899os1"
G = "m005grey"      # Greymon: arms 4,5,6 (left) 7,8,9 (right), legs 11-14 / 18-21, head 2,3, tail 15,16,17


def same(a, b): return json.dumps(a, sort_keys=True) == json.dumps(b, sort_keys=True)


@unittest.skipUnless(have(G, "m012mtgr"), "disc models not present")
class OwnSize(unittest.TestCase):
    def tearDown(self): clean(OUT)

    def setUp(self): self.base = fuse.load_model(G).m

    def test_own_right_arm_150_grows_at_the_joint_and_nothing_else_moves(self):
        info, new = build("--base", G, "--part", "arms", "--side", "right", "--size", "1.5", "--out", OUT)
        r = numbers(OUT)[0]
        self.assertLess(r["gap"], 1.0); self.assertLess(r["follow_max_deg"], 1.0)
        self.assertAlmostEqual(r["length_ratio"], 1.5, delta=0.03)
        for b in (4, 5, 6): self.assertTrue(same(new["bones"][b], self.base["bones"][b]), "left arm bone %d changed" % b)
        self.assertTrue(same(new["bones"][7]["anim"]["ch1"], self.base["bones"][7]["anim"]["ch1"]), "the joint offset of the first arm bone moved")
        for kn, kb in zip(new["bones"][8]["anim"]["ch1"], self.base["bones"][8]["anim"]["ch1"]):
            if kb[3] < 0x7fff: self.assertTrue(all(abs(kn[i] - 1.5 * kb[i]) <= 1 for i in range(3)))
        self.assertTrue(info["ops"][0]["own"]); self.assertEqual(info["ops"][0]["size"], 1.5)

    def test_own_tail_70_by_the_part_and_by_its_bones_is_the_same_model(self):
        _, a = build("--base", G, "--part", "tail", "--size", "0.7", "--out", OUT)
        r = numbers(OUT)[0]
        self.assertLess(r["gap"], 1.0); self.assertLess(r["follow_max_deg"], 1.0); self.assertAlmostEqual(r["length_ratio"], 0.7, delta=0.03)
        clean(OUT)
        info, b = build("--base", G, "--part", "piece", "--base-bones", "15,16,17", "--size", "0.7", "--out", OUT)
        self.assertTrue(same(a["bones"], b["bones"]))
        self.assertEqual(info["ops"][0]["piece_id"], "piece-15")

    def test_own_legs_stay_on_the_floor(self):
        build("--base", G, "--part", "legs", "--size", "1.2", "--out", OUT)
        base = fuse.load_model(G); ba = fuse.analyse(base)
        new = fuse.Src(); new.spec = OUT; new.m = json.load(open("%s/%s/anim.json" % (fuse.FUS, OUT))); new.fk = fuse.FK(new.m); new.tex = None
        na = fuse.analyse(new, units=False)
        legs = sorted({b for u in ba.units["legs"] for c in u["chains"] for x in fuse.group_bones(c) for b in ba.subtree(x)})
        low = lambda an: max(float(an.V[b][:, 1].max()) for b in legs if len(an.V[b]))
        self.assertLess(abs(low(na) - low(ba)) / ba.H, 0.002)
        for r in numbers(OUT):
            self.assertLess(r["gap"], 1.0); self.assertLess(r["follow_max_deg"], 1.0)

    def test_own_size_next_to_a_swap_on_another_piece(self):
        info, new = build("--base", G, "--part", "arms", "--donor", "m012mtgr", "--part", "tail", "--size", "0.7", "--out", OUT)
        tail = [o for o in info["ops"] if o["kind"] == "tail"]
        self.assertEqual(len(tail), 1); self.assertTrue(tail[0]["own"])
        self.assertTrue(all(not o.get("own") for o in info["ops"] if o["kind"] == "arms"))
        for r in numbers(OUT):
            self.assertLess(r["gap"], 1.0); self.assertLess(r["follow_max_deg"], 1.0)

    def test_the_check_runs_and_reads_gap_zero(self):
        build("--base", G, "--part", "arms", "--side", "right", "--size", "1.5", "--out", OUT)
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf): fuse.main(["--out", OUT, "--check-only", "--no-engine-check"])
        t = buf.getvalue()
        self.assertIn("max 0.0 units", t)
        self.assertIn("piece arms side 1", t)

    def test_refusals_are_in_plain_words(self):
        for argv, word in ((["--part", "arms", "--side", "right", "--out", OUT], "donor"),
                           (["--part", "arms", "--side", "right", "--size", "1", "--out", OUT], "donor"),
                           (["--part", "arms", "--donor", "m012mtgr", "--part", "piece", "--base-bones", "7,8,9", "--size", "1.2", "--out", OUT], "already"),
                           (["--part", "piece", "--base-bones", "7,8", "--size", "1.2", "--part", "piece", "--base-bones", "8,9", "--size", "1.3", "--out", OUT], "twice")):
            with self.assertRaises(fuse.Stop) as cx: build("--base", G, *argv)
            self.assertIn(word, str(cx.exception))


if __name__ == "__main__": unittest.main()
