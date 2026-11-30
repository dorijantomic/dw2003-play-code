#!/usr/bin/env python3
"""B080: a head is a TREE of bones (Pata's horn pairs hang on the head bone, Kunemon's bones all hang on one), but graft() took the previous bone of the list
as every bone's parent: the local rotations of the later bones were made for the wrong parent, so those head bones turned 100 to 178 degrees away from the
base head's in the engine. Rule: every bone of the new part is keyed against its real parent in the base tree, and its rest offset is measured from the
donor bone that stands in its nearest parent's place. Test: a head grafted onto its own model (and onto another) follows the base head < 1 deg."""
import os, sys, copy, unittest
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import fuse
from test_fuse_bones import have


def head_follow(base_id, donor_id):
    B = fuse.load_model(base_id); BA = fuse.analyse(B)
    D = B if donor_id == base_id else fuse.load_model(donor_id); DA = BA if donor_id == base_id else fuse.analyse(D)
    bch = fuse.pair_list(BA, "head")[0]["chains"]; dch = fuse.pair_list(DA, "head")[0]["chains"]
    new = copy.deepcopy(B.m); new["folder"] = "scan"
    inf, _ = fuse.refined_graft(new, BA, DA, "head", bch, dch, "d")
    info = dict(ops=[inf], body_shift_y=0.0)
    N = fuse.Src(); N.m = new; N.fk = fuse.FK(new); N.spec = "scan"; N.tex = None
    an_n = fuse.analyse(N, units=False); tf = fuse.table_frames(B.m)
    return [fuse.piece_row(N, an_n, B, BA, info, inf, k, BA.H, tf)["follow_max_deg"] for k in range(len(bch))]


class HeadTree(unittest.TestCase):
    def check(self, b, d):
        for k, e in enumerate(head_follow(b, d)): print("head %s <- %s side %d: follow %.2f deg" % (b, d, k, e)); self.assertLess(e, 1.0)

    @unittest.skipUnless(have("m031pata"), "disc models not present")
    def test_pata_horns(self): self.check("m031pata", "m031pata")

    @unittest.skipUnless(have("m032kune"), "disc models not present")
    def test_kunemon_all_bones_on_one(self): self.check("m032kune", "m032kune")

    @unittest.skipUnless(have("m010sead", "m051kuwa", "m067yanm"), "disc models not present")
    def test_other_trees(self):
        for m in ("m010sead", "m051kuwa", "m067yanm"): self.check(m, m)

    @unittest.skipUnless(have("m005grey", "m122hagu"), "disc models not present")
    def test_head_whose_mesh_sits_on_its_joint(self):
        """Hagurumon's second head bone has its mesh centroid 0.4 units from its origin (2000 wide): that is no direction; it follows by its motion"""
        self.check("m005grey", "m122hagu")

    @unittest.skipUnless(have("m031pata", "m005grey"), "disc models not present")
    def test_across_models(self):
        self.check("m005grey", "m031pata"); self.check("m031pata", "m005grey")


def arm_follow(model, side):
    B = fuse.load_model(model); BA = fuse.analyse(B)
    bch = fuse.select_side(BA, "arms", None, "b", side); dch = fuse.select_side(BA, "arms", None, "d", side)
    new = copy.deepcopy(B.m); new["folder"] = "scan"
    inf, _ = fuse.refined_graft(new, BA, BA, "arms", bch, dch, "d", side_ids=[fuse.SIDE_INDEX[side]])
    N = fuse.Src(); N.m = new; N.fk = fuse.FK(new); N.spec = "scan"; N.tex = None
    return fuse.piece_row(N, fuse.analyse(N, units=False), B, BA, dict(ops=[inf], body_shift_y=0.0), inf, 0, BA.H, fuse.table_frames(B.m))["follow_max_deg"]


class ArmEmptyEnd(unittest.TestCase):
    @unittest.skipUnless(have("m437bast"), "disc models not present")
    def test_arm_whose_last_bone_has_no_mesh_follows(self):
        """B080: the base aims bone 2 at its own mesh (the next bone with a mesh), the donor aimed at the empty end bone 3: a constant 1.7 deg"""
        for side in ("left", "right"):
            e = arm_follow("m437bast", side); print("m437bast arm %s: follow %.2f deg" % (side, e)); self.assertLess(e, 1.0)


if __name__ == "__main__": unittest.main()
