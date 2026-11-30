"""Fair strength for a Fusion Lab boss: the stage it belongs to, the numbers that fit that stage, and the gate.

NEW content rules (docs: ~/dw2003-notes/docs/fusion-bosses-plan.md sections 2-6). The disc rule stays: stats = blend x s/16 and
move power x s/16 (so damage grows with s squared); this module only picks the level, the one stat scale s and the HP.

Everything is computed from the private game data in web/assets/data (digimon.json, progression.json, enemies.json,
field_encounters.json). Nothing from the disc is stored here; every function returns {"skip": ...}-style errors via
BalanceData.available() being False when the data is not on the machine.

Party model: the average of the 8 starters level by level (progression.json), plus form base stats and early-shop gear (+184 STR,
+82 DEF from level 20). Party of 3 equal members. Measures (plan section 3):
  dmg%   = the boss's average hit as % of ONE partner's HP
  T_win  = boss actions the party needs to empty the boss HP
  ratio  = T_lose / T_win  (above 1 = the party wins on average)
"""
import json
import math
import os
import statistics as S

HOME = os.path.expanduser("~")
DATA = HOME + "/dw2003-play-integration/web/assets/data"
KEYS = ("str", "def", "spt", "wis", "spd")
GEAR = {"str": 184, "def": 82}
PARTY_SIZE = 3

# The band (plan section 3, "Target band for a fusion").
DMG_MIN, DMG_MAX = 14.0, 26.0          # % of one partner's HP per boss hit
TWIN_LO, TWIN_HI = 1.0, 1.25           # x the median T_win of the originals within 5 levels
TWIN_HI_FINALE = 1.5                   # the last stage may go up to this
RATIO_MIN, RATIO_MAX = 1.8, 5.0        # T_lose / T_win
TOTAL_ABOVE_Q3 = 1.15                  # stat total at most this x the upper quartile of the originals
RATIO_NOGEAR_MIN = 0.9                 # stress test without shop gear (1.1 from the stage after L31)
S_MAX = 48                           # the fair fit tries s up to this (the disc's boss scales go to 47)
HP_MAX = 9999

# The stage ladder (plan section 2). `screens` = the original boss screens (field_encounters.json ids) of the stage with the
# party level each is balanced at (the research ladder); `party` = the stage's representative party level.
STAGES = [
    {"id": "east", "name": "East Sector", "party": 10, "screens": {3: 10, 263: 8}},
    {"id": "suzaku", "name": "Suzaku Hall", "party": 15, "screens": {4: 15}},
    {"id": "west", "name": "West Sector", "party": 25, "screens": {7: 24, 8: 26}},
    {"id": "control", "name": "Control Room / A.o.A", "party": 29, "screens": {9: 28, 10: 30}},
    {"id": "catacomb", "name": "Catacomb / Bug Maze", "party": 32, "screens": {11: 31, 12: 33}},
    {"id": "qinglong", "name": "Qing Long / Zhu Que", "party": 37, "screens": {14: 36, 16: 37, 17: 39}},
    {"id": "north", "name": "North Sector / Magasta", "party": 43, "screens": {19: 43, 20: 42, 21: 43, 18: 44, 22: 45}},
    {"id": "baihu", "name": "Bai Hu / West Sewers / Battle Gate", "party": 47,
     "screens": {25: 48, 23: 46, 24: 47, 26: 49, 27: 49, 28: 48, 29: 48}},
    {"id": "amaterasu", "name": "Amaterasu / Spy Satellite", "party": 50, "finale": True,
     "screens": {198: 50, 31: 50, 32: 50, 33: 50, 194: 50}},
]


class Refused(ValueError):
    """Not a band refusal (bosses are never refused for strength): an unknown stage, or a boss with no damaging move."""


def stage_label(st):
    return "%s (party ~L%d)" % (st["name"], st["party"])


def stage_list():
    """The ladder as the Lab shows it: [{id, name, party}]; name carries the party level."""
    return [{"id": s["id"], "name": stage_label(s), "party": s["party"]} for s in STAGES]


def stage_by_id(stage_id):
    for s in STAGES:
        if s["id"] == stage_id:
            return s
    raise Refused("pick the stage this boss belongs to (the Lab lists them); %r is not one" % (stage_id,))


def _json(name):
    try:
        with open(DATA + "/" + name) as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


_data = {}


def load():
    """The private tables, read once; None when any is missing."""
    if "ok" in _data:
        return _data if _data["ok"] else None
    dg, pr, en, fe = _json("digimon.json"), _json("progression.json"), _json("enemies.json"), _json("field_encounters.json")
    if not (dg and pr and en and fe):
        _data["ok"] = False
        return None
    _data.update(
        ok=True, digimon=dg["digimon"], skills={s["id"]: s for s in dg["skills"]}, lu=pr["level_up"],
        enemies={r["enemy_id"]: r for r in en["enemies"]}, screens=fe["screens"], party={})
    return _data


def available():
    return load() is not None


def _tier6(lu, lv):
    for i, b in enumerate(lu["core_tier_bounds"]):
        if lv < b:
            return i
    return 5


def _tier4(lv):
    return 0 if lv < 5 else 1 if lv < 20 else 2 if lv < 40 else 3


def party_stats(level, geared=True):
    """The party member's stats and HP at a level (average of the starters; plan section 2)."""
    d = load()
    key = (level, geared)
    if key in d["party"]:
        return d["party"][key]
    lu = d["lu"]
    flat = [x for r in lu["core_table"] for x in r] + lu["elem_table"]
    starters = [x for x in d["digimon"] if x.get("is_starter")]
    out = {k: 0.0 for k in KEYS}
    out["hp"] = 0.0
    for x in starters:
        for k in KEYS:
            v = x[k]
            for lv in range(2, level + 1):
                idx = _tier6(lu, lv) * 9 + x["growth"][k]
                v += S.mean(flat[idx + j] for j in range(5))
            out[k] += v / len(starters)
        h = x["hp"]
        for lv in range(2, level + 1):
            h += x["growth"]["hp"] - lu["hpmp_tier_adj"][_tier4(lv)]
        out["hp"] += h / len(starters)
    form = ({"str": 20, "def": 30, "spt": 30, "wis": 10, "spd": 0} if level < 20 else
            {"str": 30, "def": 40, "spt": 40, "wis": 20, "spd": 0} if level < 40 else
            {"str": 40, "def": 50, "spt": 50, "wis": 30, "spd": 0})
    for k in KEYS:
        out[k] += form[k]
    if geared and level >= 20:
        out["str"] += GEAR["str"]
        out["def"] += GEAR["def"]
    d["party"][key] = out
    return out


def party_power(level):
    return 130 if level < 20 else 160 if level < 40 else 300


def _skill(i):
    s = load()["skills"].get(i)
    return (s["power"], s["attack_cat"]) if s else (0, 0)


def _hit(stats, power, cat, P):
    if cat == 2:
        return math.floor(stats["str"] * power / max(1, P["def"]))
    mid = math.floor(50 * stats["spt"] / max(1, P["spt"])) + 50
    return min(power * 2, max(power // 2, math.floor(power * mid / 100)))


def evaluate(blend, scale, hp, moves, party_level, geared=True):
    """The plan-section-3 measures for a boss with stats `blend` x scale/16, move power x scale/16, `hp`, `moves` (skill ids)."""
    P = party_stats(party_level, geared)
    st = {k: round(blend[k] * scale / 16) for k in KEYS}
    dp = max(1, math.floor(P["str"] * party_power(party_level) / max(1, st["def"])))
    hits = []
    for m in moves:
        pw, cat = _skill(m)
        if pw > 0:
            hits.append(_hit(st, pw * scale // 16, cat, P))
    if not hits:
        raise Refused("the boss has no damaging move, so its strength cannot be judged")
    dm = max(1.0, sum(hits) / len(hits))                 # a hit always takes at least 1 HP (at a tiny s the moves round to 0)
    r = max(0.5, min(2.0, st["spd"] / P["spd"]))
    per_round = PARTY_SIZE / r * dp                    # party damage per boss action
    t_lose = PARTY_SIZE * P["hp"] / dm
    t_win = hp / per_round
    return {"stats": st, "total": sum(st.values()), "hp": hp, "scale": scale,
            "dmg_pct": 100 * dm / P["hp"], "dmg_max_pct": 100 * max(hits) / P["hp"],
            "t_win": t_win, "t_lose": t_lose, "ratio": t_lose / t_win, "per_round": per_round}


def _originals(stage):
    """The original bosses within 5 levels of the stage: their T_win, stat totals and levels, at the party level of their screen."""
    d = load()
    twins, totals, levels = [], [], []
    for st in STAGES:
        for sid, pl in st["screens"].items():
            if abs(pl - stage["party"]) > 5:
                continue
            for m in d["screens"].get(str(sid), []):
                row = d["enemies"].get(m["name"])
                if not row:
                    continue
                blend = {k: row[k] for k in KEYS}
                moves = [x for x in (row["attack"], row["move_1"], row["move_2"]) if x]
                try:
                    e = evaluate(blend, m["stat_scale"], m["hp"], moves, pl)
                except Refused:
                    continue
                twins.append(e["t_win"])
                totals.append(e["total"])
                if st is stage:
                    levels.append(m["level"])
    if not levels:     # a stage with no screen of its own: the nearest level of its neighbours
        for sid, pl in stage["screens"].items():
            levels += [m["level"] for m in d["screens"].get(str(sid), [])]
    return twins, totals, levels


def band(stage):
    """The numbers a boss of this stage has to sit in."""
    twins, totals, levels = _originals(stage)
    med = S.median(twins)
    q3 = sorted(totals)[min(len(totals) - 1, math.ceil(0.75 * len(totals)) - 1)]
    return {"stage": stage["id"], "stage_name": stage_label(stage), "party_level": stage["party"],
            "dmg": (DMG_MIN, DMG_MAX), "t_win": (TWIN_LO * med, (TWIN_HI_FINALE if stage.get("finale") else TWIN_HI) * med),
            "ratio": (RATIO_MIN, RATIO_MAX), "total_max": q3 * TOTAL_ABOVE_Q3, "twin_median": med,
            "level": int(S.median(levels))}


STRONG, WEAK = "strong", "weak"        # which way a broken rule leans: too strong is never allowed by default, too weak is
LABEL_VERY_HARD, LABEL_NOT_WINNABLE = 1.4, 1.0     # win ratio below which the boss reads "Very hard" / "Not winnable"
S_FLOOR, S_CEIL = 1, 99                # the scale s the fit may use (the fair fit starts at 1: lowers strength as far as it must)
LABELS = ("Easy", "Fair", "Hard", "Very hard", "Not winnable")


def problem_list(ev, bd, ev_nogear=None):
    """[(kind, plain words)] for every rule the numbers break; kind is STRONG (the boss is too strong) or WEAK (too soft)."""
    out = []
    lo, hi = bd["dmg"]
    if ev["dmg_pct"] < lo:
        out.append((WEAK, "it hits softly: %.0f%% of one partner's HP per hit, a boss of %s hits %.0f-%.0f%%" % (ev["dmg_pct"], bd["stage_name"], lo, hi)))
    elif ev["dmg_pct"] > hi:
        out.append((STRONG, "it hits too hard: %.0f%% of one partner's HP per hit, a boss of %s hits %.0f-%.0f%%" % (ev["dmg_pct"], bd["stage_name"], lo, hi)))
    lo, hi = bd["t_win"]
    if ev["t_win"] < lo:
        out.append((WEAK, "the party would beat it too fast (%.1f boss turns, wanted %.1f-%.1f)" % (ev["t_win"], lo, hi)))
    elif ev["t_win"] > hi:
        out.append((STRONG, "the fight would last too long (%.1f boss turns, wanted %.1f-%.1f)" % (ev["t_win"], lo, hi)))
    lo, hi = bd["ratio"]
    if ev["ratio"] < lo:
        out.append((STRONG, "the party would lose too often (win ratio %.2f, wanted %.1f-%.1f)" % (ev["ratio"], lo, hi)))
    elif ev["ratio"] > hi:
        out.append((WEAK, "the party would win too easily (win ratio %.2f, wanted %.1f-%.1f)" % (ev["ratio"], lo, hi)))
    if ev["total"] > bd["total_max"]:
        out.append((STRONG, "its stat total %d is above what a boss of this stage has (at most %d)" % (ev["total"], bd["total_max"])))
    if ev["hp"] > HP_MAX:
        out.append((STRONG, "its HP %d is above the game's maximum %d" % (ev["hp"], HP_MAX)))
    if ev_nogear is not None and ev_nogear["ratio"] < (RATIO_NOGEAR_MIN if bd["party_level"] <= 31 else 1.1):
        out.append((STRONG, "without shop gear the party would lose (win ratio %.2f)" % ev_nogear["ratio"]))
    return out


def problems(ev, bd, ev_nogear=None):
    """Plain-words reasons the numbers are outside the band (empty = fair)."""
    return [t for _, t in problem_list(ev, bd, ev_nogear)]


def label_for(ratio, too_strong=False):
    """Easy / Fair / Hard / Very hard / Not winnable from the win ratio alone (plan section 3 band 1.8-5.0). `too_strong` is kept
    for old callers and ignored: how hard a boss is = how often the party loses, nothing else."""
    if ratio < LABEL_NOT_WINNABLE:
        return "Not winnable"
    if ratio < LABEL_VERY_HARD:
        return "Very hard"
    if ratio < RATIO_MIN:
        return "Hard"
    return "Easy" if ratio > RATIO_MAX else "Fair"


def judge(blend, moves, stage_id, level, scale, hp):
    """Numbers + reasons for a boss with these values at a stage. Returns {"ok", "safe", "reasons", "numbers", "band"}.
    ok = inside the whole band; safe = nothing in it is too strong (too weak is allowed)."""
    st = stage_by_id(stage_id)
    bd = band(st)
    ev = evaluate(blend, scale, hp, moves, st["party"])
    ng = evaluate(blend, scale, hp, moves, st["party"], geared=False)
    plist = problem_list(ev, bd, ng)
    reasons = [t for _, t in plist]
    strong = sum(1 for k, _ in plist if k == STRONG)
    safe = strong == 0
    nums = {"stage": st["id"], "stage_name": bd["stage_name"], "party_level": st["party"], "level": level, "scale": scale, "hp": hp,
            "dmg_pct": round(ev["dmg_pct"], 1), "t_win": round(ev["t_win"], 1), "ratio": round(ev["ratio"], 2),
            "total": ev["total"], "ratio_nogear": round(ng["ratio"], 2), "label": label_for(ev["ratio"])}
    return {"ok": not reasons, "safe": safe, "strong": strong, "reasons": reasons, "numbers": nums, "band": bd}


FAIR_SHORT_RATIO = 4.5     # the win ratio of the shortest fight that still reads Fair with some margin (Fair is 1.8-5.0)
LABEL_RATIO = {"Easy": 7.0, "Fair": 3.0, "Hard": 1.6, "Very hard": 1.2, "Not winnable": 0.5}     # the win ratio aimed at inside each label


def _solve(blend, moves, stage_id, label="Fair"):
    """The scale s and HP of a boss that reads `label` at the stage. For every s the HP follows from the win ratio (the ratio is
    1/HP), and only an (s, HP) that reads the label is kept. Fair also tries the middle of the T_win and win-ratio bands first.
    Among those it picks the s that breaks the fewest "too strong" rules (then the stat total over the cap the least), then the
    fewest "too soft" rules, then the hit closest to the middle of the damage band. A boss with soft moves but big stats
    (Thunderhook) gets its HP from the ratio, a hard label gets more s and more HP. Falls back to the best s whatever it reads."""
    st = stage_by_id(stage_id)
    bd = band(st)
    aim = (DMG_MIN + DMG_MAX) / 2
    best = best_any = None
    for sc in range(S_FLOOR, S_MAX + 1):
        ev = evaluate(blend, sc, 1, moves, st["party"])
        hps = []
        if label == "Fair":
            lo = max(bd["t_win"][0], ev["t_lose"] / RATIO_MAX)
            hi = min(bd["t_win"][1], ev["t_lose"] / RATIO_MIN)
            tw = (lo + hi) / 2 if lo <= hi else (bd["t_win"][0] + bd["t_win"][1]) / 2
            hps.append(round(tw * ev["per_round"]))
        hps.append(round(ev["t_lose"] / LABEL_RATIO[label] * ev["per_round"]))
        if label == "Fair":     # a soft boss cannot reach the fight-length band inside Fair: the shortest fight Fair allows is a candidate too
            hps.append(round(ev["t_lose"] / FAIR_SHORT_RATIO * ev["per_round"]))
        for hp in hps:
            hp = max(1, min(HP_MAX, hp))
            out = judge(blend, moves, stage_id, bd["level"], sc, hp)
            n_strong, n_weak = out["strong"], len(out["reasons"]) - out["strong"]
            over = max(0, out["numbers"]["total"] - bd["total_max"])
            tw = out["numbers"]["t_win"]
            gap = max(0.0, bd["t_win"][0] - tw, tw - bd["t_win"][1]) / bd["t_win"][1]      # how far the fight length is from its band
            key = (n_strong, over, n_weak, round(gap, 2), abs(out["numbers"]["dmg_pct"] - aim), sc)
            if best_any is None or key < best_any[0]:
                best_any = (key, sc, hp)
            if out["numbers"]["label"] == label and (best is None or key < best[0]):
                best = (key, sc, hp)
    best = best or best_any
    return best[1], best[2], bd


def _fair_fit(blend, moves, stage_id):
    """The s and HP of a boss that reads Fair at the stage (see _solve)."""
    return _solve(blend, moves, stage_id, "Fair")


def fit(blend, moves, stage_id, strength=100, hp_pct=100, label=None):
    """The level, scale s and HP for a boss at a stage. NEVER refuses: strength 100 = the fair fit (not too strong; says what it
    gave up when a rule cannot all be met), strength / hp_pct scale s and the fair HP on purpose (above fair is allowed, and
    shown as too strong). Raises Refused only for an unknown stage or a boss with no damaging move.
    Returns {"ok", "safe", "reasons", "gave_up", "numbers", "band"}; numbers carry label, strength (% of the fair s), hp_pct,
    fair_scale and fair_hp."""
    fair_s, fair_hp, bd = _fair_fit(blend, moves, stage_id)
    if label:        # the difficulty picker: solve for the label; the sliders then show where it lies
        if label not in LABELS:
            raise Refused("unknown difficulty %r" % label)
        sc, hp, _ = _solve(blend, moves, stage_id, label)
    else:
        sc = max(S_FLOOR, min(S_CEIL, math.floor(fair_s * strength / 100 + 0.5)))
        hp = max(1, min(HP_MAX, math.floor(fair_hp * hp_pct / 100 + 0.5)))
    out = judge(blend, moves, stage_id, bd["level"], sc, hp)
    out["numbers"].update(strength=round(100 * sc / fair_s), hp_pct=round(100 * hp / fair_hp), fair_scale=fair_s, fair_hp=fair_hp)
    out["gave_up"] = list(out["reasons"])
    return out
