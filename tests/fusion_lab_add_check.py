"""Helper for tests/fusion-lab-add.test.js: builds an added tail and added wings (no install) and prints what the Lab helper says about them.
Prints {"skip": true} when the private disc models are absent. The throw-away builds are deleted at the end."""
import contextlib, io, json, os, shutil, sys
HERE = os.path.dirname(os.path.abspath(__file__)); GAME = os.path.dirname(HERE)
sys.path.insert(0, GAME + "/tools/fusion"); sys.path.insert(0, GAME + "/tools")
import fuse
need = ("m020ange", "m026skul", "m005grey", "m007aird")
if not all(os.path.exists(fuse.MODELS + "/%s/anim.json" % m) for m in need):
    print(json.dumps({"skip": True})); sys.exit(0)
import fusion_lab_server as srv
import fuse_colour as fcol
OUT_T, OUT_W, OUT_H = "m899s2a", "m899s2b", "m899s2c"
out = {}
LINE = ("added wings left (bones [22, 23, 24] on bone 1): joint gap 0.0 units = 0.0000 body heights (rest 0.0), size against the donor body x1.000, worst follow error 0.16 deg, "
        "inside the body 9% of its vertices, deepest 80.7 units, lowest point 4.4 units under the base floor: True")
out["summary_line"] = srv.plain_summary(LINE)
out["summary_bad"] = srv.plain_summary(LINE.replace("floor: True", "floor: False").replace("lowest point 4.4", "lowest point 90.0"))
out["summary_none"] = srv.plain_summary(LINE.replace("9% of its vertices, deepest 80.7 units", "None of its vertices, deepest None units").replace("added wings left", "added tail"))
def build(args, o):
    with contextlib.redirect_stdout(io.StringIO()): fuse.main(args + ["--out", o, "--no-engine-check"])
try:
    build(["--base", "m020ange", "--part", "tail", "--add", "--donor", "m026skul", "--size", "1.25"], OUT_T)
    build(["--base", "m005grey", "--part", "wings", "--add", "--donor", "m007aird"], OUT_W)
    build(["--base", "m020ange", "--part", "piece", "--add", "--attach-bone", "0", "--donor-bones", "1,2", "--donor", "m026skul"], OUT_H)
    pi = srv.api_pieceinfo(OUT_T)["pieces"]; out["tail_piece"] = {k: {"n_chains": len(v["chains"]), "size": v["size"], "first": v["chains"][0]} for k, v in pi.items()}
    pw = srv.api_pieceinfo(OUT_W)["pieces"]; out["wing_ids"] = sorted(pw)
    real = srv.is_model; srv.is_model = lambda i: True      # an installed fusion is a model folder too: its pieces must still be listed
    try: out["installed_fusion_pieces"] = sorted(srv.api_pieceinfo(OUT_W)["pieces"])
    finally: srv.is_model = real
    ph = srv.api_pieceinfo(OUT_H)["pieces"]; out["here_ids"] = sorted(ph)
    for tag, o in (("tail", OUT_T), ("wings", OUT_W), ("here", OUT_H)):
        pm, mj, tex = fcol.piece_bone_map(o)
        info = json.load(open("%s/%s/build_info.json" % (fuse.FUS, o)))
        out["colour_" + tag] = {"pieces": sorted(pm), "new_bones": sorted({b for a in info["adds"] for b in a["new_bones"]}),
                                "added_bones_in_own_piece": {k: sorted(set(pm[k]) & {b for a in info["adds"] for b in a["new_bones"]}) for k in pm if k != "torso"},
                                "torso_has_added": sorted(set(pm["torso"]) & {b for a in info["adds"] for b in a["new_bones"]})}
    out["ids"] = [fcol.add_piece_id(a) for a in json.load(open("%s/%s/build_info.json" % (fuse.FUS, OUT_H)))["adds"]]
    try: fcol.generate(OUT_H, "x", [{"piece": "add-0-1", "from": [1, 2, 3], "to": [4, 5, 6]}], install=False); out["generate_accepts_add_id"] = True
    except fuse.Stop as e: out["generate_accepts_add_id"] = "unknown piece" not in str(e)
finally:
    for o in (OUT_T, OUT_W, OUT_H):
        shutil.rmtree("%s/%s" % (fuse.FUS, o), ignore_errors=True); shutil.rmtree("%s/variations/%s" % (fuse.FUS, o), ignore_errors=True)
print(json.dumps(out))
