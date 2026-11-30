#!/usr/bin/env python3
"""B065: the Lab helper's /api/candidates must not offer a one-sided "part" that bodies.json does not know (Knightmon's shell is not a wing)."""
import os, sys, unittest
HERE = os.path.dirname(os.path.abspath(__file__)); GAME = os.path.dirname(os.path.dirname(HERE))     # tools/fusion, the game repo root
sys.path.insert(0, GAME + "/tools"); sys.path.insert(0, HERE)
import fusion_lab_server as fls


def specs(model, kind, side=None): return [c["spec"] for c in fls.api_candidates(model, kind, side)["candidates"]]


@unittest.skipUnless(os.path.exists(fls.MODELS + "/m178kngt/anim.json"), "disc models not present")
class Candidates(unittest.TestCase):
    def test_knightmon_has_no_wings_on_either_side(self):
        self.assertEqual(specs("m178kngt", "wings", "left"), [])
        self.assertEqual(specs("m178kngt", "wings", "right"), [])
        self.assertEqual(specs("m178kngt", "wings"), [])

    def test_the_other_parts_of_knightmon_are_still_offered(self):
        self.assertEqual(specs("m178kngt", "arms", "left"), ["1,2,3,4"]); self.assertEqual(specs("m178kngt", "arms", "right"), ["6,7,8,9,10"])
        self.assertTrue(specs("m178kngt", "legs", "left"))

    def test_a_one_sided_part_that_bodies_json_confirms_is_kept(self):
        # Giromon's one arm [1,2,3] is an arm in bodies.json
        self.assertEqual(sum(len(specs("m041giro", "arms", s)) for s in ("left", "right")), 1)

    def test_a_real_pair_is_offered_on_both_sides(self):
        self.assertEqual(len(specs("m005grey", "arms", "left")), 1); self.assertEqual(len(specs("m005grey", "arms", "right")), 1)

    def test_candidate_never_comes_with_a_reason_that_says_there_is_no_such_part(self):
        for model, kind in (("m178kngt", "wings"), ("m005grey", "arms"), ("m041giro", "arms")):
            for c in fls.api_candidates(model, kind, "left")["candidates"] + fls.api_candidates(model, kind, "right")["candidates"]:
                self.assertNotIn("no such part found on this model", c["reasons"], (model, kind, c))


@unittest.skipUnless(os.path.exists(fls.MODELS + "/m178kngt/anim.json"), "disc models not present")
class Tails(unittest.TestCase):
    """B070: the one tail unit is offered only when bodies.json knows a tail chain there, or (bodies has none) anatomy.json says the Digimon has a tail."""
    def test_knightmon_bone_11_is_the_torso_not_a_tail(self): self.assertEqual(specs("m178kngt", "tail"), [])
    def test_capes_and_tentacles_are_not_tails(self):
        for m in ("m066vand", "m054mgdr", "m369duke", "m150omgm"): self.assertEqual(specs(m, "tail"), [], m)
    def test_a_unit_that_disagrees_with_the_tail_chain_of_bodies_json_is_not_offered(self):
        # B075: the finder itself now follows bodies.json (Dokugumon offers its tail chain 25,26); the B070 filter still hides a unit that sits elsewhere
        self.assertEqual(specs("m166dkgm", "tail"), ["25,26"])
        self.assertTrue(fls.invented_tail("m166dkgm", "tail", {"chains": [[1]]}))
        self.assertFalse(fls.invented_tail("m166dkgm", "tail", {"chains": [[25, 26]]}))
    def test_real_tails_stay(self):
        for m in ("m005grey", "m007aird", "m388griz"): self.assertTrue(specs(m, "tail"), m)    # Airdramon and Grizzmon: no tail chain in bodies, anatomy says tail


if __name__ == "__main__": unittest.main()
