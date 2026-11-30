"""Boss THEMES for the Fusion Lab (dev tool; used by tools/fusion_lab_server.py).

A theme (Fire, Water, Ice, Wind, Thunder, Metallic, Shadow, Holy, Toxic) is picked by hand on a boss card. Nothing in it is made up: each
theme is a GROUP of real game Digimon, measured from the private game data in web/assets/data (never copied into a repo).

  group      element themes  the enemies.json species whose own attack techniques are of that element (the damaging element of
                             their special moves; a species with no special uses its Fight element). The tags/types of
                             ~/scratch-research/anatomy/anatomy.json were measured first and are too thin and too noisy for the
                             seven elements (ice tag: 5 species, one of them BlueMeramon, fire; wind tag: none), so they are NOT used there.
             holy           anatomy type "angel" or a holy / holy-beast / archangel / holy-knight / angel tag, never a demon or undead
             toxic          species with a technique that poisons (digimon.json skill effect "poison"), and the poisonous / filth tags
  weakness   the group MEDIAN of the enemies.json resistance row (7 elements). The game DIVIDES by this value
             (engine/dw3/battle-formulas.ts: "the value DIVIDES, so a higher element value is more resistance"), so 60 = takes extra
             damage from that element, 300+ = takes little. A magic attack of that element does 400 - 3 x value percent below 100.
  moves      real skills (digimon.json skills) of that element (toxic: skills that poison; holy: the damaging skills the holy group
             really fires, never dark), at about the power of the move they replace; Fight stays. A slot that holds a non-attack
             (Soul Charge) stays. When the boss is too soft for its stage (an empty or weak special slot) the theme fills the slot
             with the weakest real moves that put the boss inside the stage band (tools/balance_band.py).
  boss file  rec["theme"] = {"id", "origMoves", "note", "insideBand"}, rec["resistances"] = the median row (the battle reads it),
             rec["moves"] = the themed moves. Theme None puts the original moves back and removes the other two.
"""
import json
import math
import os
import statistics
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fusion_battle as fb                      # noqa: E402

ELEMS = ("fire", "water", "ice", "wind", "thunder", "machine", "dark")
# id, name on the card, kind. The ids of the seven elements are the game's own element names.
THEMES = (
    ("fire", "Fire", "element"), ("water", "Water", "element"), ("ice", "Ice", "element"), ("wind", "Wind", "element"),
    ("thunder", "Thunder", "element"), ("machine", "Metallic", "element"), ("dark", "Shadow", "element"),
    ("holy", "Holy", "holy"), ("toxic", "Toxic", "toxic"),
)
THEME_IDS = tuple(t[0] for t in THEMES)
NAME_OF = {t[0]: t[1] for t in THEMES}
HOLY_TAGS = {"holy", "holy-beast", "archangel", "holy-knight", "angel"}
HOLY_NOT_TYPES = {"demon", "undead"}
TOXIC_TAGS = {"poisonous", "filth"}
NOT_MOVES = {"instant_death", "steal", "counter"}      # a boss that kills outright or steals is not a themed attack
WEAK_BELOW, STRONG_FROM = 100, 150                    # a median value under 100 = weak to it, from 150 = strong against it
MP_SHARE = 4                                          # a themed move costs at most 1/4 of the boss's MP (it can cast it four times)
_c = {}


def skills():
    if "skills" not in _c:
        _c["skills"] = {s["id"]: s for s in (fb.cached(fb.DATA + "/digimon.json", {}) or {}).get("skills", [])}
    return _c["skills"]


def species_by_id():
    if "dj" not in _c:
        _c["dj"] = {x["id"]: x for x in (fb.cached(fb.DATA + "/digimon.json", {}) or {}).get("digimon", [])}
    return _c["dj"]


def available():
    return bool(skills()) and bool(fb.enemies())


def is_damaging(s):
    return bool(s) and s.get("power", 0) > 0 and s.get("type") == "attack" and s.get("effect") not in NOT_MOVES \
        and not s.get("tech_basic") and s.get("name") != "Fight"


def anatomy_of_enemy():
    """enemies.json name -> anatomy.json record, through the model folder."""
    folder_name = {}
    for n, f in fb.model_map().items():
        if n in fb.enemies() and n != "Null":
            folder_name.setdefault(f, n)
    out = {}
    for a in fb.anatomy_rows():
        n = folder_name.get(a.get("folder"))
        if n:
            out[n] = a
    return out


def enemy_skills(name):
    r = fb.enemies()[name]
    return [skills()[r[k]] for k in ("attack", "move_1", "move_2") if r[k] in skills()]


def signature_elements(name):
    """Elements of the damaging non-normal SPECIALS of an enemy; with none, the element of its Fight."""
    r = fb.enemies()[name]
    sp = {skills()[r[k]]["element"] for k in ("move_1", "move_2") if r[k] in skills() and skills()[r[k]].get("power", 0) > 0}
    sp.discard("normal")
    if sp:
        return sp
    f = skills().get(r["attack"])
    return {f["element"]} - {"normal"} if f else set()


def is_holy_species(a):
    tags = set(a.get("speciesTags") or [])
    return a.get("speciesType") not in HOLY_NOT_TYPES and (a.get("speciesType") == "angel" or bool(tags & HOLY_TAGS))


def group_names(theme):
    """The enemies.json species of the theme's group (those with a resistance row)."""
    groups = _c.setdefault("groups", {})
    if theme in groups:
        return groups[theme]
    an = anatomy_of_enemy()
    names = [n for n in sorted(fb.enemies()) if n != "Null"]
    if theme in ELEMS:
        g = [n for n in names if theme in signature_elements(n)]
    elif theme == "holy":
        g = [n for n in names if n in an and is_holy_species(an[n])]
    elif theme == "toxic":
        g = [n for n in names if any(s.get("effect") == "poison" for s in enemy_skills(n))
             or (n in an and (set(an[n].get("speciesTags") or []) & TOXIC_TAGS) and "recolour" not in (an[n].get("speciesTags") or []))]
    else:
        raise ValueError("unknown theme %r" % theme)
    groups[theme] = g
    return g


def median_row(theme):
    """The group's median resistance row {element: value}."""
    en = fb.enemies()
    g = group_names(theme)
    if not g:
        raise ValueError("theme %r has no species in the game data" % theme)
    return {e: int(math.floor(statistics.median(en[n]["resistances"][e] for n in g) + 0.5)) for e in ELEMS}


def magic_percent(raw):
    """What a magic attack of an element does to a defender whose value is raw (engine/dw3/battle-formulas.ts magicalElementalFactor)."""
    if raw < 100:
        return 400 - 3 * raw
    if raw >= 300:
        return 65 - raw // 20
    return 125 - raw // 4


def holy_species_ids():
    """digimon.json ids of the holy group, enemy and partner forms alike (a partner has no enemy row but has a real technique list)."""
    return [a["id"] for a in fb.anatomy_rows() if a.get("id") is not None and is_holy_species(a)]


def pool_ids(theme):
    """Skill ids a theme may use: real, damaging, not dark for holy."""
    sk = skills()
    if theme in ELEMS:
        ids = [i for i, s in sk.items() if is_damaging(s) and s["element"] == theme]
    elif theme == "toxic":
        ids = [i for i, s in sk.items() if is_damaging(s) and s.get("effect") == "poison"]
    elif theme == "holy":
        used = set()
        for n in group_names("holy"):
            used.update(s["id"] for s in enemy_skills(n))
        for sid in holy_species_ids():
            x = species_by_id().get(sid)
            if x:
                used.update(x.get("techs") or [])
        ids = [i for i in used if i in sk and is_damaging(sk[i]) and sk[i]["element"] != "dark"]
    else:
        raise ValueError("unknown theme %r" % theme)
    return sorted(ids)


# ---- what the card says -----------------------------------------------------------------

def move_line(i):
    s = skills().get(i)
    if not s:
        return None
    return {"id": i, "name": s["name"], "element": s["element"], "power": s["power"], "effect": s.get("effect")}


def weak_strong(row):
    """[(element, value, magic %)] weak (lowest first) and strong (highest first) from a resistance row."""
    weak = sorted(((e, v) for e, v in row.items() if v < WEAK_BELOW), key=lambda t: t[1])
    strong = sorted(((e, v) for e, v in row.items() if v >= STRONG_FROM), key=lambda t: -t[1])
    cell = lambda t: {"element": t[0], "value": t[1], "magic_pct": magic_percent(t[1])}
    return [cell(t) for t in weak], [cell(t) for t in strong]


def theme_info(theme):
    """What a theme is, in numbers the card turns into words: its group, the median row, weak / strong, the real moves it draws from."""
    row = median_row(theme)
    weak, strong = weak_strong(row)
    pool = [move_line(i) for i in pool_ids(theme)]
    return {"id": theme, "name": NAME_OF[theme], "group": group_names(theme), "row": row, "weak": weak, "strong": strong,
            "pool": sorted(pool, key=lambda m: (m["power"], m["name"]))}


def catalog():
    return [theme_info(t) for t in THEME_IDS]


def describe(rec):
    """The theme of a saved boss for the card (None when it has none): weak / strong from the row the battle uses, its three moves, the note."""
    th = rec.get("theme")
    if not th:
        return None
    weak, strong = weak_strong(rec.get("resistances") or {})
    return {"id": th["id"], "name": NAME_OF.get(th["id"], th["id"]), "weak": weak, "strong": strong,
            "moves": [m for m in (move_line(i) for i in rec["moves"]) if m], "note": th.get("note", ""), "inside_band": th.get("insideBand")}


# ---- choosing the moves --------------------------------------------------------------------

def boss_mp(rec):
    """The boss's MP as web/fusion.ts fusedRecord makes it: the blend of max(10, round(spt x 1.5 + level x 3)) over its halves."""
    en = fb.enemies()
    rows = rec.get("rows") or {}
    vals = []
    for h in rec.get("halves") or []:
        r = en.get(h) or rows.get(h)
        if r:
            vals.append(max(10, int(math.floor(r["spt"] * 1.5 + rec["level"] * 3 + 0.5))))
    return fb.blend(vals) if vals else 10


def affordable(pool, mp):
    cap = mp // MP_SHARE
    ok = [s for s in pool if s["mp_cost"] <= cap]
    return ok if len(ok) >= 2 else sorted(pool, key=lambda s: s["mp_cost"])[:max(2, len(ok))]


def with_clip(pool, root):
    """Prefer moves the boss model has the clip for; when fewer than two do, any (the base's clip slots are what donor moves use anyway)."""
    ok = [s for s in pool if fb.clip_present(root, s.get("clip"))]
    return ok if len(ok) >= 2 else pool


def distinct(pool):
    """One move per (power, category): the cheaper one."""
    best = {}
    for s in sorted(pool, key=lambda s: (s["mp_cost"], s["id"])):
        best.setdefault((s["power"], s["attack_cat"]), s)
    return sorted(best.values(), key=lambda s: (s["power"], s["id"]))


def replaceable(i):
    s = skills().get(i)
    return not i or (s is not None and s.get("power", 0) > 0 and s.get("type") == "attack")


def matched_moves(pool, orig):
    """Fight stays; each special that is a damaging attack becomes the pool move nearest in power (same category first); anything else stays."""
    out = list(orig)
    used = set()
    for k in (1, 2):
        s = skills().get(orig[k]) if orig[k] else None
        if s and s.get("power", 0) > 0 and s.get("type") == "attack":
            pick = min((p for p in pool if p["id"] not in used), key=lambda p: (abs(p["power"] - s["power"]), p["attack_cat"] != s["attack_cat"], p["mp_cost"], p["id"]), default=None)
            if pick:
                out[k] = pick["id"]
                used.add(pick["id"])
    return out


def judge_moves(rec, moves):
    """The fair fit of the boss with these moves at its stage: (inside the whole band, [strong rules broken, rules broken])."""
    got = fb.fair_numbers(rec["preview"]["stats"], moves, rec["stage"], None)
    return got["ok"], (got["strong"], len(got["reasons"])), got


def search_stronger(rec, pool, orig, base):
    """The weakest set of real themed moves that puts the boss inside its stage band. The free special slots are the empty ones and the
    attacking ones. Candidates are ordered by total power; "inside the band" only gets easier with stronger moves (the fit lowers s),
    so a binary search finds the first one, then the few below it are checked."""
    free = [k for k in (1, 2) if replaceable(orig[k])]
    pool = distinct(pool)
    cands = []
    if len(free) == 2:
        cands = [(a["power"] + b["power"], a["id"], b["id"]) for i, a in enumerate(pool) for b in pool[i + 1:]]
    elif len(free) == 1:
        cands = [(a["power"], a["id"]) for a in pool]
    if not cands:
        return None
    cands.sort()

    def build(c):
        m = list(orig)
        for slot, sid in zip(free, c[1:]):
            m[slot] = sid
        return m
    cache = {}

    def test(i):
        if i not in cache:
            cache[i] = judge_moves(rec, build(cands[i]))
        return cache[i]
    lo, hi = 0, len(cands) - 1
    if not test(hi)[0]:
        # nothing reaches the band: the candidate that breaks the fewest rules among the strongest few
        tail = range(max(0, hi - 6), hi + 1)
        i = min(tail, key=lambda j: (test(j)[1], -j))
        return build(cands[i]), test(i)[0], test(i)[2]
    while lo < hi:
        mid = (lo + hi) // 2
        if test(mid)[0]:
            hi = mid
        else:
            lo = mid + 1
    first = lo
    for j in range(max(0, first - 3), first):
        if test(j)[0]:
            first = j
            break
    return build(cands[first]), True, test(first)[2]


def plan_moves(rec, theme, orig):
    """(moves, note, inside_band) for a boss of this theme. orig = the boss's moves before any theme."""
    pool = [skills()[i] for i in pool_ids(theme)]
    pool = with_clip(affordable(pool, boss_mp(rec)), rec.get("modelFolder") or "")
    moves = matched_moves(pool, orig)
    can_fit = bool(rec.get("stage")) and bool((rec.get("preview") or {}).get("stats")) and fb.bb.available()
    if not can_fit:
        return moves, "moves of about the same power as the ones they replace (pick the stage to fit the strength)", None
    ok, _, got = judge_moves(rec, moves)
    if ok:
        return moves, "moves of about the same power as the ones they replace; the boss fits its stage band", True
    found = search_stronger(rec, pool, orig, got)
    if found:
        new, inside, got2 = found
        names = ", ".join(skills()[i]["name"] for i in new[1:] if i)
        if inside:
            return new, "its own moves were too soft for the stage, so the theme picked stronger real moves (%s) that fit the band" % names, True
        return new, "no set of this theme's real moves gets the boss inside the stage band; the closest one found still breaks: " + "; ".join(got2["reasons"]), False
    return moves, "this boss has no special slot a theme can fill; outside the band: " + "; ".join(got["reasons"]), False


def set_theme(boss_id, theme):
    """Give a saved boss a theme, or take it off (theme None). Writes the moves, resistances and refitted numbers in one locked change;
    returns the boss record. Only the boss named is touched."""
    if theme is not None and theme not in THEME_IDS:
        raise ValueError("unknown theme %r (one of %s)" % (theme, ", ".join(THEME_IDS)))

    def change(bosses):
        rec = bosses.get(boss_id)
        if not rec:
            raise ValueError("no saved boss %r" % boss_id)
        old = rec.get("theme")
        orig = list(old["origMoves"]) if old else list(rec["moves"])
        if theme is None:
            if not old:
                return rec
            rec["moves"] = orig
            rec.pop("resistances", None)
            rec.pop("theme", None)
        else:
            if not available():
                raise ValueError("the game data (digimon.json, enemies.json) is not on this machine, so a theme cannot be made")
            moves, note, inside = plan_moves(rec, theme, orig)
            rec["moves"] = moves
            rec["resistances"] = median_row(theme)
            rec["theme"] = {"id": theme, "origMoves": orig, "note": note, "insideBand": inside}
        if rec.get("stage") and (rec.get("preview") or {}).get("stats") and fb.bb.available():
            fb.refit_record(rec, None, rec.get("authored"))
        return rec
    return fb.update_bosses(change)
