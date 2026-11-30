#!/usr/bin/env python3
"""B075: a Digimon whose bodies.json has a tail chain offers that tail (the finder follows bodies.json when its own pick is elsewhere)."""
import os, sys, unittest
HERE = os.path.dirname(os.path.abspath(__file__)); GAME = os.path.dirname(os.path.dirname(HERE))     # tools/fusion, the game repo root
MS = os.environ.get("B075_ONLY", ""); ARGV = sys.argv[:]; sys.argv = sys.argv[:1]
sys.path.insert(0, GAME + "/tools"); sys.path.insert(0, HERE)
import fusion_lab_server as fls
import fuse
import fusion_part_trust as fpt

SIX = {"m059houo": [9, 10], "m038dori": [16], "m137flym": [5], "m400fly2": [4], "m166dkgm": [25, 26], "m397dkg2": [25, 26]}


def offered(model):
    out = []
    for c in fls.api_candidates(model, "tail")["candidates"]: out.append([int(x) for x in c["spec"].replace(";", ",").replace("/", ",").replace("+", ",").split(",") if x])
    return out


def real_models():
    out = []
    for m in sorted(os.listdir(fls.MODELS)):
        if not (fls.is_model(m) and fls.bodies_chains(m) is not None and fls.bodies_chains(m)["tail"]): continue
        try: fuse.load_model(m)
        except TypeError: continue      # a model with no animation data (m366giru) cannot be loaded by anyone
        out.append(m)
    return out


@unittest.skipUnless(os.path.exists(fls.MODELS + "/m178kngt/anim.json"), "disc models not present")
class TailFollowsBodies(unittest.TestCase):
    def test_the_six_offer_their_bodies_json_tail(self):
        for m, bones in SIX.items():
            got = offered(m)
            self.assertTrue(any(fpt.overlaps(g, bones) for g in got), (m, got, bones))

    def test_every_model_with_a_bodies_tail_chain_offers_it(self):
        bad = []
        for m in real_models():
            chains = fls.bodies_chains(m)["tail"]; got = offered(m)
            if not all(any(fpt.overlaps(g, c) for g in got) for c in chains): bad.append((m, chains, got))
        self.assertEqual(bad, [])

    def test_no_tail_unit_overlaps_another_kind_of_the_same_model(self):
        # the tail bones are not also a leg, arm, wing or head of that model (a bone is in one piece)
        bad = []
        for m in real_models():
            a = fuse.analyse(fuse.load_model(m)); t = set(b for u in a.units["tail"] for ch in u["chains"] for b in fuse.group_bones(ch))
            for k in ("arms", "legs", "wings", "head"):
                s = set(b for u in a.units[k] for ch in u["chains"] for b in fuse.group_bones(ch))
                if t & s: bad.append((m, k, sorted(t & s)))
        self.assertEqual(bad, [])

    def test_b070_invented_tails_stay_hidden(self):
        for m in ("m178kngt", "m066vand", "m054mgdr", "m369duke", "m150omgm"): self.assertEqual(offered(m), [], m)


if __name__ == "__main__": unittest.main(argv=ARGV)
