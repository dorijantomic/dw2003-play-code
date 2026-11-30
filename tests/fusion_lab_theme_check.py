"""Helper for tests/fusion-lab-theme.test.js: boss THEMES measured from the real game data, applied to throw-away bosses in a temporary
boss file (fb.BOSS_FILE is pointed at it; the user's saved bosses are only READ, as templates, and their file is checked unchanged).
Prints JSON. Prints {"skip": true} when the private game data is not on this machine."""
import copy, hashlib, json, os, sys, tempfile
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT + "/tools")
import fusion_battle as fb
import fusion_theme as ft

if not ft.available() or not fb.bb.available():
    print(json.dumps({"skip": True})); sys.exit(0)

REAL = fb.BOSS_FILE
real_hash = lambda: hashlib.sha1(open(REAL, "rb").read()).hexdigest() if os.path.exists(REAL) else None
before = real_hash()
templates = fb.read_bosses()
tmp = tempfile.mkdtemp(prefix="themetest")
fb.BOSS_FILE = tmp + "/fusion_lab_bosses.json"
sk = ft.skills()
out = {"skip": False}

# 1. the groups and what they measure
out["themes"] = {}
for t in ft.THEME_IDS:
    i = ft.theme_info(t)
    out["themes"][t] = {"n": len(i["group"]), "group": i["group"], "row": i["row"], "weak": [w["element"] for w in i["weak"]],
                        "strong": [w["element"] for w in i["strong"]], "pool": len(i["pool"]),
                        "pool_ok": all(m["id"] in sk and sk[m["id"]]["power"] > 0 and sk[m["id"]]["name"] != "Fight" and m["effect"] not in ft.NOT_MOVES for m in i["pool"]),
                        "pool_elements": sorted({m["element"] for m in i["pool"]}),
                        "pool_effects": sorted({str(m["effect"]) for m in i["pool"]})}


def throwaway(template_id, name="lab_m999throwaway1", **over):
    rec = copy.deepcopy(templates[template_id])
    rec["id"] = name; rec["displayName"] = "Throw-away"
    rec.update(over)
    return rec


def run(template_id, theme, **over):
    fb.write_bosses({"lab_m999throwaway1": throwaway(template_id, **over)})
    rec = ft.set_theme("lab_m999throwaway1", theme)
    return rec


def moves_of(rec):
    return [{"id": i, "name": sk[i]["name"], "element": sk[i]["element"], "power": sk[i]["power"], "effect": sk[i].get("effect")} if i in sk else {"id": i} for i in rec["moves"]]


# 2. a boss that already has two attacking specials (Thunderhook): ice moves of about the same power, the group's resistances, still fitted
th = templates["lab_m813lab1"]
r = run("lab_m813lab1", "ice")
pool_ice = [sk[i] for i in ft.pool_ids("ice")]
out["matched"] = [sk[i]["power"] if i in sk else 0 for i in ft.matched_moves(pool_ice, th["moves"])]
out["hook_ice"] = {"before": [sk[i]["power"] if i in sk else 0 for i in th["moves"]], "moves": moves_of(r), "res": r["resistances"],
                   "dmg_before": th["balance"]["dmg_pct"], "dmg_after": r["balance"]["dmg_pct"],
                   "row": ft.median_row("ice"), "theme": r["theme"]["id"], "orig": r["theme"]["origMoves"], "stage": r["stage"],
                   "lv": r["level"], "hp": r["hp"], "s": r["statScale"]}
# 3. a boss with one soft move (Bug Emperor): the theme may pick stronger real moves so it sits in the band
r = run("lab_m863lab1", "ice")
out["emperor_ice"] = {"moves": moves_of(r), "inside": r["balance"]["inside_band"], "note": r["theme"]["note"], "label": r["balance"]["label"]}
# 4. toxic and holy on it: moves from the right pool
r = run("lab_m863lab1", "toxic"); out["emperor_toxic"] = moves_of(r)
r = run("lab_m863lab1", "holy"); out["emperor_holy"] = moves_of(r)
out["holy_pool"] = sorted(ft.pool_ids("holy")); out["toxic_pool"] = sorted(ft.pool_ids("toxic"))
# 5. a special that is no attack (Soul Charge) stays
r = run("lab_m859lab1", "fire"); out["knight_fire"] = {"before": templates["lab_m859lab1"]["moves"], "after": r["moves"]}
# 6. theme None puts everything back
fb.write_bosses({"lab_m999throwaway1": throwaway("lab_m863lab1")})
orig_moves = list(templates["lab_m863lab1"]["moves"])
ft.set_theme("lab_m999throwaway1", "ice")
r = ft.set_theme("lab_m999throwaway1", None)
out["undo"] = {"moves_back": r["moves"] == orig_moves, "no_res": "resistances" not in r, "no_theme": "theme" not in r}
# 7. change from one theme to another keeps the ORIGINAL moves for undo
ft.set_theme("lab_m999throwaway1", "ice"); r = ft.set_theme("lab_m999throwaway1", "fire")
out["switch_orig"] = r["theme"]["origMoves"] == orig_moves
r = ft.set_theme("lab_m999throwaway1", None)
out["switch_undo"] = r["moves"] == orig_moves
# 8. a boss with no stage still gets a theme (matched moves, no fit)
r = run("lab_m886lab1", "water", stage=None)
out["no_stage"] = {"moves": moves_of(r), "before": templates["lab_m886lab1"]["moves"], "res": r["resistances"]["thunder"]}
# 9. errors
errs = []
for fn in (lambda: ft.set_theme("lab_m999throwaway1", "plasma"), lambda: ft.set_theme("lab_nothere", "ice")):
    try:
        fn(); errs.append("no error")
    except ValueError as e:
        errs.append(str(e))
out["errors"] = errs
# 10. the user's file was never touched, and what the describe() words are
r = run("lab_m863lab1", "ice")
d = ft.describe(r)
out["describe"] = {"name": d["name"], "weak": [w["element"] for w in d["weak"]], "moves": [m["name"] for m in d["moves"]], "inside": d["inside_band"]}
out["describe_none"] = ft.describe(templates["lab_m863lab1"])
out["magic"] = {str(v): ft.magic_percent(v) for v in (1, 40, 60, 85, 99, 100, 111, 150, 200, 299, 300, 360, 400, 999)}
out["real_file_unchanged"] = real_hash() == before
print(json.dumps(out))
