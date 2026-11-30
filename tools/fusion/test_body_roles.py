#!/usr/bin/env python3
"""B094 follow-up: body_roles.py gives the fusion code bodies.json with the arm and leg chains the right way round (decided by the game rest pose),
and only on the models where bodies.json has them swapped. bodies.json itself is never changed."""
import os, sys, json, unittest
HERE = os.path.dirname(os.path.abspath(__file__)); GAME = os.path.dirname(os.path.dirname(HERE))     # tools/fusion, the game repo root
sys.path.insert(0, HERE); sys.path.insert(0, GAME + "/tools")
import body_roles as br

SWAPPED = ["m003agum", "m008tyra", "m013mame", "m052moja", "m124tirs", "m136tusk", "m138delt", "m140mtrn", "m254pldr", "m367graw", "m368mgrw",
           "m384koet", "m385kogu", "m412gar2", "m435gar3", "m445mgr2", "m450pld9", "m451mgr9"]
UNCLEAR = ["m038dori", "m115muge", "m134cycl", "m419cyc2", "m428ebd2"]       # mixed or no chain on the floor: left as bodies.json has them
HAVE = os.path.exists(br.BODIES) and os.path.exists(GAME + "/web/assets/battle/models/m003agum/anim.json")


def raw(model):
    with open(br.BODIES) as fh: return json.load(fh)["models"][model]


def limbs(rec, pre): return {k: v for k, v in rec["chains"].items() if k.startswith(pre)}


@unittest.skipUnless(HAVE, "disc models / bodies.json not present")
class BodyRoles(unittest.TestCase):
    def test_exactly_the_eighteen_are_swapped(self):
        self.assertEqual(sorted(m for m, d in br.decisions().items() if d["swap"]), sorted(SWAPPED))

    def test_agumon_arms_are_bones_3_to_8_and_legs_10_to_17(self):
        r = br.record("m003agum")
        self.assertEqual(limbs(r, "arm"), {"armL": [3, 4, 5], "armR": [6, 7, 8]})
        self.assertEqual(limbs(r, "leg"), {"legL": [10, 11, 12, 13], "legR": [14, 15, 16, 17]})
        role = {b["i"]: b["r"] for b in r["boneList"]}
        self.assertEqual([role[i] for i in (3, 4, 5)], ["upper-arm", "forearm", "hand"])
        self.assertEqual([role[i] for i in (10, 11, 12, 13)], ["thigh", "thigh", "shin", "foot"])
        self.assertEqual({role[i] for i in (0, 1, 2, 9)}, {"root", "torso", "head", "hub"}, "the rest of the record is left alone")
        self.assertEqual(r["joints"]["armL"]["joint"], 4); self.assertEqual(r["joints"]["legL"]["joint"], 11)

    def test_bodies_json_itself_still_has_agumons_old_words(self):
        self.assertEqual(limbs(raw("m003agum"), "leg")["legL"], [3, 4, 5])

    def test_deltamon_arms_are_the_shoulder_limbs_and_legs_the_floor_limbs(self):
        r = br.record("m138delt")
        self.assertEqual(limbs(r, "arm"), {"armL": [1, 2, 3, 4], "armR": [5, 6, 7]})
        self.assertEqual(limbs(r, "leg"), {"legR": [20, 21, 22], "legL": [23, 24, 25]})
        role = {b["i"]: b["r"] for b in r["boneList"]}
        self.assertNotIn(role[1], ("thigh", "shin", "foot"))

    def test_a_normal_model_is_unchanged(self):
        for m in ("m005grey", "m178kngt") + tuple(UNCLEAR):
            if m not in br.models(): continue
            self.assertFalse(br.is_swapped(m), m)
            if m in br.corrections(): continue          # B098: a few words are corrected on it (tests below)
            self.assertEqual(br.record(m), raw(m), m)

    def test_the_unclear_models_stay_as_bodies_json_has_them(self):
        for m in UNCLEAR: self.assertFalse(br.decisions()[m]["swap"], m)

    def test_unknown_model_has_no_record(self):
        self.assertIsNone(br.record("m999nothing"))

    def test_the_battle_parts_follow(self):
        import fusion_battle as fb
        self.assertEqual(set(fb.kinds_of_piece("m003agum", [3, 4, 5, 6, 7, 8])), {("arms", "left"), ("arms", "right")})
        self.assertEqual(set(fb.kinds_of_piece("m003agum", list(range(10, 18)))), {("legs", "left"), ("legs", "right")})

    def test_suggest_bones_gives_the_donors_arms_for_a_base_arm(self):
        import fuse
        ba, da = fuse.analyse(fuse.load_model("m003agum")), fuse.analyse(fuse.load_model("m040andr"))
        top = fuse.suggest_bones(ba, [3, 4, 5], da, n=2)
        lab = fuse.body_labels("m040andr")
        for s in top:
            self.assertTrue(all(lab[b] in ("upper-arm", "forearm", "hand") for b in s["bones"]), s["bones"])


    # ---- B098: wrong role words
    def role(self, model):
        return {b["i"]: b["r"] for b in br.record(model)["boneList"]}

    def test_tyrannomons_arms_are_not_horns(self):
        r = self.role("m008tyra")
        self.assertEqual([r[i] for i in (15, 16, 17, 19)], ["shoulder", "upper-arm", "forearm", "hand"])
        self.assertEqual([r[i] for i in (21, 22, 23, 25)], ["shoulder", "upper-arm", "forearm", "hand"])
        self.assertEqual({r[i] for i in (18, 20, 24, 26)}, {"ornament"}, "the claws stay as they are")
        self.assertEqual(br.record("m008tyra")["chains"]["armL"], [15, 16, 17, 19])
        self.assertEqual(br.record("m008tyra")["chains"]["armR"], [21, 22, 23, 25])
        self.assertNotIn(15, br.record("m008tyra")["chains"]["extra"])
        self.assertEqual({raw("m008tyra")["boneList"][i]["r"] for i in (15, 16, 17)}, {"horn"}, "bodies.json itself is not changed")

    def test_the_spine_base_is_not_a_neck(self):
        self.assertEqual(self.role("m008tyra")[12], "hub")
        self.assertEqual(self.role("m010sead")[1], "neck", "a neck that only carries the head stays a neck")

    def test_a_flipper_is_not_a_horn(self):
        self.assertEqual(self.role("m024hoee")[2], "ornament")

    def test_a_shell_above_a_real_arm_stays_a_shell(self):
        self.assertEqual(self.role("m011nume")[1], "shell")

    def test_a_foot_on_an_arm_is_a_claw(self):
        r = self.role("m140mtrn")
        self.assertEqual([r[i] for i in (1, 2, 3)], ["upper-arm", "forearm", "hand"])
        self.assertEqual([r[i] for i in (4, 5)], ["ornament", "ornament"])

    def test_the_head_site_bone_named_body_is_the_head(self):
        for m, bone in (("m005grey", 2), ("m019kabu", 1), ("m089fuga", 8), ("m437bast", 7)):
            self.assertEqual(self.role(m)[bone], "head", m)

    def test_the_head_rule_leaves_whole_bodies_and_real_heads_alone(self):
        self.assertEqual(self.role("m027mtma")[0], "body", "the head site sits on the root that carries arms and legs")
        self.assertEqual(self.role("m458cdc2")[0], "body", "one bone holds most of the mesh: the whole body")
        self.assertEqual(self.role("m028veda")[9], "body", "its mesh hangs at the floor, not at the top")
        for m in ("m003agum", "m008tyra"): self.assertTrue(any(r == "head" for r in self.role(m).values()))
        heads = {m for m, fs in br.corrections().items() if any(f["rule"] == "head" for f in fs)}
        for m in heads:
            raw_roles = {b["i"]: b["r"] for b in raw(m)["boneList"]}
            self.assertFalse({"head", "jaw"} & set(raw_roles.values()), m + ": a model with a head word is never given another")

    def test_the_log_names_every_changed_word(self):
        for m, fixes in br.corrections().items():
            rec = {b["i"]: b["r"] for b in br.record(m)["boneList"]}
            for f in fixes: self.assertEqual(rec[f["bone"]], f["new"], (m, f))
            self.assertTrue(all(f["rule"] in ("arm", "neck", "claw", "drop", "head") and f["why"] and f["old"] != f["new"] for f in fixes), m)


if __name__ == "__main__":
    unittest.main()
