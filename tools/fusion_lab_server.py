#!/usr/bin/env python3
"""Fusion Lab helper server (dev only, localhost only, port 8791).

The page web/fusion-lab.html cannot run python, so it talks to this small server, which runs
tools/fusion/fuse.py and keeps $DW3_FUSION_DIR/favorites.json (default ~/dw3-fusion, private).

  python3 tools/fusion_lab_server.py [port]

API (JSON, CORS only for localhost pages):
  GET  /api/models                       names + ids + rookie flag, earlier fusions
  GET  /api/bodyfacts                    per model folder: species type, tags, body plan, wings (for the Humanoid / Beast / Dragon ... buttons)
  GET  /api/candidates?model=&kind=[&side=left|right]   the parts fuse.py finds on a model (by position), each with its bone-list spec and trust (trusted + reasons, from ~/dw3-fusion/part_trust.json).
                                         With side= (arms, legs, wings): the ONE chain of that side (spec = one bone list, pair_spec = both), and limits = plain-word reasons
                                         why this torso cannot take a piece there (fuse.part_limits)
  POST /api/build  {base, ops:[{part, side?, donor, donor_side?, base_chain?, donor_chain?} or the swap by bones
                   {part:"piece", base_bones:[ints], donor, donor_bones:[ints], mirror?:"auto"|"yes"|"no", size?}], out?}   runs fuse.py --install (no checks: the model is ready to show at once).
  GET  /api/subtree?model=&bone=         the bone and everything below it, and whether that set can be swapped (ok + plain reason), its side of the body
  GET  /api/suggest?base=&bones=1,2,3&donor=   the donor bone sets that best take the place of the base set (best first, 3 at most): bones, score, mirror, reason
  POST /api/check  {model}               the build checks of a built fusion (fuse.py --check-only; only the pieces that changed since an earlier check are measured again): output, plain summary, seconds
                                         No side = the old pair op (both sides from that donor; chains "a;b"). side = ONE side of arms, legs or wings;
                                         donor_side = take the donor's piece from that side (the other side than `side` = mirrored); default = same side.
  GET  /api/skeleton?model=              rest pose for the 3D view (bone parents, joints, per-bone vertices + triangles, pieces marked by hand)
  GET  /api/overrides?model=             the pieces marked by hand on a model; POST /api/overrides {model, piece, bones|null} sets or removes one
                                         (~/dw3-fusion/part_overrides.json, private, never in git; fuse.py uses these before its own finding)
  GET  /api/has                          which pieces (arms, legs, wings, tail) each Digimon has by anatomy.json: the page greys donors that lack a piece
  GET  /api/colourlive?model=            the model's sheet with every piece on its own texels + the texel masks and colour families, so the page recolours one family live (no helper call)
  GET  /api/colour?model=                the colour families of every piece of a model (built fusion or plain Digimon), with their shades; also "units": the paint units (every bone with mesh, and the horn / spike / claw islands of a bone mesh: fuse_units.py) with their own families
  GET  /api/partnames?model=             the real part word of each bone (Horn, Mane, Wing ...) from bodies.json / part_overrides.json; a fusion's bones are traced back to their source Digimon
  GET  /api/variations?model=            the saved colour variations of a model
  POST /api/variations {model, name, changes:[{piece, from:[r,g,b], to:[r,g,b]}]}   (piece = a piece id or one unit id "<piece>:<bone>" / "<piece>:<bone>.<island>")   makes the variation (a model of its own, id <model>_<name>), installs it
  POST /api/variations/delete {model, slug}   removes the saved change list, the working folder, the installed model folder, sheet, HD sheet and manifest line; refused while a boss fights in it or a favourite uses it
  GET  /api/gallery?kind=head|arms|legs|wings|tail[&base=&side=]   the parts gallery: one card per matching part of every usable Digimon (best fit against the base's own part first), each with the name of its picture
  GET  /api/gallery?kind=bones&base=&bones=1,2,3   the best bone set of every other Digimon to take those base bones' place (fuse.suggest_bones)
  GET  /api/gallery?kind=horn|mane|cape|shell|hand|foot|shoulder|neck|jaw|tentacle|ornament|weapon&base=   the parts that are no limb: one card per connected set of bones with that role word
                                        (part_overrides.json marks win; weapon = role weapon + the arm ends measured as a long thin prop in arm-data.ts); `base_parts` = the base's own sets of that kind (top bone + subtree, to light)
  GET  /api/partgeom?model=&bones=       the corners + sheet positions of those bones (rest pose) for one picture; GET /api/sheet?model= the sheet as PNG
  GET  /api/partthumb?key=  /  POST /api/partthumb {key, png}   the cached picture of a part (private folder ~/dw3-fusion/part_thumbs, never in git)
  GET  /api/favorites
  POST /api/favorites {name, recipe, model}
  POST /api/favorites/delete {model}
  POST /api/battle {base, ops}           battle data of a recipe in plain words (stats and where they came from, kept-from-base, moves with reasons, who may fuse)
  GET  /api/bosses                       the Lab bosses written so far
  GET  /api/stages                       the stage ladder a boss is made for (plain names with the party level)
  POST /api/boss {model, stage, shown}               "Make boss" on a favourite: writes web/assets/data/fusion_lab_bosses.json (private, git-ignored)
  POST /api/boss/tune {model, strength?, hpPct?, label? (Easy..Not winnable), stage?}   the strength / HP sliders (percent of the fair fit; 100 = fair) and a stage change; refits the saved boss, never refuses
  POST /api/boss/delete {model}
Private: models and favorites are disc-derived and live in git-ignored places only.
"""
import os, sys, re, json, time, threading, subprocess, hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

HERE = os.path.dirname(os.path.abspath(__file__))                  # this repo's tools/
GAME_ROOT = os.path.dirname(HERE)                                  # the game repo root
FUS = os.environ.get("DW3_FUSION_DIR") or os.path.expanduser("~/dw3-fusion")   # private data only: recipes, variations, thumbs, caches
TOOLS = os.path.join(HERE, "fusion")                               # the Fusion Lab engine code (fuse.py, body_roles.py, fuse_colour.py, ...)
GAME = GAME_ROOT + "/web/assets"
MODELS = GAME + "/battle/models"
FAV = FUS + "/favorites.json"
PORT = int(sys.argv[1]) if __name__ == "__main__" and len(sys.argv) > 1 else 8791
KINDS = ("arms", "legs", "head", "tail", "wings")
PAIRED = ("arms", "legs", "wings")
SIDES = ("left", "right")
ID_RE = re.compile(r"^m[0-9]{3}[a-z0-9_]+$")
_CH = r"[0-9]+(?:,[0-9]+)*(?:\+[0-9]+(?:,[0-9]+)*)?"          # one chain, then the bones that travel with it
_GRP = _CH + "(?:/" + _CH + ")*"                                 # a piece of one side: one chain, or several branches separated by "/"
CHAIN_RE = re.compile(r"^(upper|lower|top|bottom|" + _GRP + "(?:;" + _GRP + ")?)$")
LOCK = threading.RLock()          # fuse.py analysis and builds one at a time
FAVLOCK = threading.Lock()
OVLOCK = threading.Lock()        # part_overrides.json writes

sys.path.insert(0, TOOLS)
import fuse                       # noqa: E402  (the real fuse.py, imported for candidate listing)
import body_roles                 # noqa: E402  (B094: bodies.json with the arm and leg chains the right way round; tools/fusion)
import fuse_colour as fcol        # noqa: E402  (colour families of a piece, colour variations; tools/fusion)
sys.path.insert(0, HERE)
import fusion_battle as fb        # noqa: E402  (battle data + boss file; tools/fusion_battle.py)
import fusion_theme as ft         # noqa: E402  (boss themes: real Digimon groups, resistances, moves; tools/fusion_theme.py)
import fusion_part_trust as fpt   # noqa: E402  (bodies.json chains, overlap rule; tools/fusion_part_trust.py)


def read_json(path, default):
    try:
        with open(path) as f: return json.load(f)
    except (OSError, ValueError): return default


def rookies():
    """Rookie = the 8 evolution-line roots of the game's own evolutions.json (names from digimon.json) and every Digimon the disc's own card list
    (card_catalog.json) puts at the Rookie stage."""
    return fb.rookie_names() | fb.card_rookie_names()


def is_model(i): return bool(ID_RE.match(i)) and os.path.exists(MODELS + "/%s/anim.json" % i)


def is_fusion(i): return bool(ID_RE.match(i)) and os.path.exists(FUS + "/%s/anim.json" % i)


def api_bodyfacts():
    """the body facts of every Digimon model folder, from the anatomy list (research data, read at run time, never in the repo); {} when there is none"""
    out = {}
    for r in read_json(ANATOMY, []):
        f = r.get("folder")
        if not f: continue
        if f in out:      # two rows for one folder: tags and wings add up
            out[f]["speciesTags"] = sorted(set(out[f]["speciesTags"]) | set(r.get("speciesTags") or []))
            out[f]["wings"] = max(out[f]["wings"], int(r.get("wings") or 0)); continue
        out[f] = {"speciesType": str(r.get("speciesType") or ""), "speciesTags": list(r.get("speciesTags") or []), "bodyPlan": str(r.get("bodyPlan") or ""), "wings": int(r.get("wings") or 0)}
    return {"facts": out}


def api_models():
    mm = read_json(GAME + "/battle/model_map.json", {})
    rk = rookies()
    byid = {}
    for name, mid in mm.items():
        if not is_model(mid): continue
        e = byid.setdefault(mid, {"id": mid, "names": [], "rookie": False, "blocked": fb.species_block(mid)})
        e["names"].append(name)
        if name in rk: e["rookie"] = True
    out = []
    for e in byid.values():
        e["name"] = e["names"][0]
        out.append(e)
    out.sort(key=lambda e: e["name"].lower())
    favs = {f["model"]: f["name"] for f in read_json(FAV, [])}
    fus = []
    if os.path.isdir(FUS):
        for n in sorted(os.listdir(FUS)):
            if ID_RE.match(n) and is_fusion(n): fus.append({"id": n, "name": favs.get(n), "blocked": fb.folder_block(n)})
    return {"models": out, "fusions": fus,
            "rookie_note": ("Only true rookies are blocked (the lore rule: no rookies): the %d evolution-line roots of evolutions.json (%s), and every "
                            "Digimon the game's own card list calls a Rookie (Kunemon, Betamon ...). A Champion with weak stats (Airdramon) is no rookie and may be a donor. "
                            "A partner form with no enemies.json row "
                            "(Greymon, WarGreymon, Angemon, Beelzemon ...) is allowed: its stats are digimon.json base + growth x (level - 1) at a level read "
                            "from its place in evolutions.json (rookie-level gate, or the highest level its source forms need). The three Jogress-only forms (Agunimon, "
                            "BladeGarurumon, AncientGreymon) have only an all-1 stub in digimon.json: their numbers come from the Digimon that fuse into them. "
                            "The page shows each stat's source."
                            % (len(fb.rookie_names()), ", ".join(sorted(fb.rookie_names())))),
            "rookie_names": sorted(rk)}


TRUST = FUS + "/part_trust.json"     # private, made by tools/fusion_part_trust.py
_trust_cache = {"mtime": None, "models": {}}


def trust_models():
    """{model: {kind: {trusted, reasons, cands}}}; re-read when the file changes. Empty when the file is missing."""
    try: mt = os.path.getmtime(TRUST)
    except OSError: mt = None
    if mt != _trust_cache["mtime"]:
        _trust_cache["models"] = read_json(TRUST, {}).get("models", {}) if mt else {}
        _trust_cache["mtime"] = mt
    return _trust_cache["models"]


def trust_of(model, kind):
    """Is fuse.py's pick for this part of this model confirmed by bodies.json and anatomy.json? Unknown model = doubtful."""
    r = (trust_models().get(model) or {}).get(kind)
    if r: return r
    return {"trusted": False, "cands": [], "reasons": ["no trust data for this model (built fusions and unscanned models have none; run tools/fusion_part_trust.py)"]}


BODIES = os.path.expanduser("~/dw3-knowledge/bodies.json")


def bodies_chains(model):
    """{kind: [bone lists]} that bodies.json gives this model (limb chains it knows, arms and legs the right way round: B094), or None when it has no record (built fusions, unscanned models)"""
    rec = body_roles.record(model)
    return fpt.body_chains(rec) if rec else None


def invented_one_sided(model, kind, u):
    """B065: a unit with no twin (one side only) is a real part only when bodies.json knows a chain of that kind there; a lone flat bone that the finder
    took for a wing (Knightmon's shell) is not offered. Pairs, parts marked by hand and models without a bodies.json record are not judged here."""
    sides = u.get("sides")
    if kind not in PAIRED or u.get("hand") or sides is None or len(sides) >= 2: return False
    known = bodies_chains(model)
    if known is None: return False
    return not any(fpt.overlaps(fuse.group_bones(ch), c) for ch in u["chains"] for c in known[kind])


def invented_tail(model, kind, u):
    """B070: the tail is one unit with no twin, so B065 cannot judge it. A tail unit is real when bodies.json has a tail chain there; when bodies.json has no
    tail chain at all, anatomy.json must say the Digimon has a tail (capes, tentacles and Knightmon's torso bone 11 are not). A unit that sits somewhere else than
    bodies.json's tail chain is not offered. Parts marked by hand and models without a bodies.json record are not judged here."""
    if kind != "tail" or u.get("hand"): return False
    known = bodies_chains(model)
    if known is None: return False
    if known["tail"]: return not any(fpt.overlaps(fuse.group_bones(ch), c) for ch in u["chains"] for c in known["tail"])
    say = str((anatomy_by_folder().get(model) or {}).get("tail") or "").strip().lower()
    return not say or say.startswith("no tail")


# ---- lasting cache (B092): model analyses, the usable-model list and the candidate lists live between requests.
# It renews itself when any input changes: the model files, part_overrides.json, bodies.json, part_trust.json, anatomy.json,
# the game data files fusion_battle.py reads, and the code of fuse.py / fk.py (the same idea as the build cache key in fuse.py).
_LASTING = {"stamp": None, "data": {}}
_LASTING_LOCK = threading.Lock()
_RANDOM_LOCK = threading.Lock()


def _stat_stamp(paths):
    out = []
    for pth in paths:
        try:
            st = os.stat(pth)
            out.append((pth, st.st_mtime_ns, st.st_size))
        except OSError:
            out.append((pth, None, None))
    return out


def inputs_stamp():
    files = [fb.OVERRIDE_FILE, fuse.overrides_path(), fb.BODIES_FILE, body_roles.__file__, TRUST, ANATOMY, ARM_DATA, GAME + "/battle/model_map.json"]
    try: files += [fb.DATA + "/" + n for n in sorted(os.listdir(fb.DATA)) if n.endswith(".json") and n != "fusion_lab_bosses.json"]
    except OSError: pass
    try: names = sorted(os.listdir(MODELS))      # the game's own models; a Lab fusion being built (FUS) only renews its own entry, see model_stamp
    except OSError: names = []
    for n in names:
        if ID_RE.match(n): files += ["%s/%s/anim.json" % (MODELS, n), "%s/%s/build_info.json" % (MODELS, n)]
    try: files += [fuse.TEXDIR + "/" + n for n in sorted(os.listdir(fuse.TEXDIR)) if n.endswith(".png")]
    except OSError: pass
    return hashlib.sha1(json.dumps([fuse._SRC_HASH, _stat_stamp(files)]).encode()).hexdigest()      # _SRC_HASH = fuse.py + fk.py as loaded in this process


def model_stamp(model):
    """the files fuse.load_model reads for one model"""
    return _stat_stamp([FUS + "/%s/anim.json" % model, FUS + "/%s/texture.png" % model, MODELS + "/%s/anim.json" % model, fuse.TEXDIR + "/%s.png" % model])


def lasting():
    """The shared dict {model: analysis, None: usable models, "cands": {...}} for the current inputs; a new empty one when they changed."""
    stamp = inputs_stamp()
    with _LASTING_LOCK:
        if stamp != _LASTING["stamp"]:
            _LASTING["stamp"] = stamp
            _LASTING["data"] = {}
        return _LASTING["data"]


def analysed_of(model, units=True, analysed=None):
    """fuse.analyse of a model, measured once per set of inputs (call with LOCK held)."""
    d = lasting() if analysed is None else analysed
    key = model if units else ("nounits", model)
    ms = model_stamp(model)
    hit = d.get(key)
    if hit is None or hit[0] != ms:
        a = fuse.analyse(fuse.load_model(model)) if units else fuse.analyse(fuse.load_model(model), units=False)
        d[key] = hit = (ms, a)
    return hit[1]


def api_candidates(model, kind, side=None, analysed=None):
    """analysed: optional {model: fuse.analyse result} the caller keeps while the model files do not change (api_random), so a model is measured once."""
    if kind not in KINDS: raise ValueError("unknown part kind")
    if side is not None and side not in SIDES: raise ValueError("bad side %r" % side)
    if not (is_model(model) or is_fusion(model)): raise ValueError("unknown model " + model)
    if kind not in PAIRED: side = None
    with LOCK:
        a = analysed_of(model, True, analysed)
        if kind in a.override_bad: raise ValueError(a.override_bad[kind])      # a piece marked by hand that cannot be used: the plain reason
        out = []
        tr = trust_of(model, kind)
        one = lambda ch, app: ",".join(str(b) for b in ch) + ("+" + ",".join(str(b) for b in ch.app) if app and getattr(ch, "app", ()) else "")
        plain = lambda chs: ";".join("/".join(one(c, False) for c in fuse.branches(ch)) for ch in chs)
        full = lambda chs: ";".join("/".join(one(c, True) for c in fuse.branches(ch)) for ch in chs)
        for i, u in enumerate(a.units[kind]):
            sides = u.get("sides")
            if invented_one_sided(model, kind, u) or invented_tail(model, kind, u): continue
            pair_spec = plain(u["chains"])
            tc = next((c for c in tr["cands"] if c["spec"] == pair_spec), None)     # the trust data has pair specs only: a side has its pair's trust
            if sides is not None and len(sides) < 2 and not side: continue            # a one-sided unit is no pair
            if side and sides is not None and side not in sides: continue
            chains = [u["chains"][sides.index(side)]] if side else u["chains"]
            spec = full(chains)
            out.append({"index": i, "spec": spec, "pair_spec": pair_spec, "one_sided": bool(sides is not None and len(sides) < 2),
                        "text": fuse.describe(a, kind, dict(chains=chains)),
                        "height": round(-float(u["y"]) / a.H, 2), "limits": fuse.part_limits(a, kind, chains),
                        "by_hand": bool(u.get("hand")),
                        "trusted": bool(u.get("hand") or (tc and tc["trusted"])), "reasons": ([] if u.get("hand") else (tc["reasons"] if tc else tr["reasons"]))})
        return {"model": model, "kind": kind, "side": side, "candidates": out, "trusted": tr["trusted"], "reasons": tr["reasons"]}


def next_id():
    n = 800
    while True:
        i = "m%03dlab1" % n
        if not os.path.exists(FUS + "/" + i) and not os.path.exists(MODELS + "/" + i): return i
        n += 1


def plain_summary(text):
    """Check numbers in plain words, from the CHECK block of fuse.py."""
    out = []
    part = None
    for ln in text.splitlines():
        m = re.match(r"^added (\w+?)( left| right)? \(bones \[[^\]]*\] on bone (\d+)\): joint gap ([\d.]+) units = ([\d.]+) body heights \(rest [\d.]+\), size against the donor body x([\d.]+), "
                     r"worst follow error ([\d.]+) deg, inside the body (.*?) of its vertices, deepest (.*?) units, lowest point ([-\d.]+) units under the base floor: (True|False)", ln)
        if m:      # an added piece (Part 2): the numbers of fuse.add_report
            kind, side, att, gap, gaph, ratio, fol, share, deep, low, ok = m.groups()
            what = "Added %s%s" % ((side.strip() + " ") if side else "", "bone set" if kind == "piece" else "wing" if side else kind)
            cut = "how far it cuts into the torso could not be measured" if share == "None" else "%s of its vertices are inside the torso (deepest %s units)" % (share, deep)
            out.append("%s (on torso bone %s): joint gap %s units (%.1f%% of body height), size against the donor's own body x%s (1 = the same proportion), follows the donor's movement to within %s degrees, %s, %s." % (
                what, att, gap, float(gaph) * 100, ratio, fol, cut, "stays above the floor" if ok == "True" else "goes %s units below the floor" % low))
            continue
        m = re.match(r"^(arms|legs|head|tail|wings|piece) side (\d+) bones", ln)
        if m: part = "%s side %s" % (m.group(1), m.group(2)); continue
        m = re.match(r"^(\w+) bones \[", ln)
        m2 = re.search(r"joint gap .*max ([\d.]+) units = ([\d.]+) body heights", ln)
        if m2 and "the end of the swap it hangs on" in ln:       # a nested swap joins the end of the swap before it, not the base's joint
            moved = re.search(r"the joint sits ([\d.]+) units from the base's own joint", ln)
            out.append("%s: joint gap %s units (%.1f%% of body height) to the end of the part it hangs on; 0 means it is attached exactly there%s." % (
                part, m2.group(1), float(m2.group(2)) * 100, (" (that is %s units from where the original joint was)" % moved.group(1)) if moved else ""))
            continue
        if m2: out.append("%s: joint gap %s units (%.1f%% of body height); 0 means the new part is attached exactly where the old one was." % (part, m2.group(1), float(m2.group(2)) * 100)); continue
        m2 = re.search(r"part length \(.*\) new/base: ([\d.]+)", ln)
        if m2: out.append("%s: new part is %.0f%% as long as the original one." % (part, float(m2.group(1)) * 100)); continue
        m2 = re.search(r"direction error vs base, table frames, max/mean/p99 deg per segment: (.*)$", ln)
        if m2:
            mx = [float(x) for x in re.findall(r"\(([\d.]+),", m2.group(1))]
            if mx: out.append("%s: the part follows the original's movement to within %.2f degrees at worst (all animation keyframes)." % (part, max(mx)))
            continue
        m2 = re.search(r"^lowest vertex at idle frame \d+ .*diff ([-\d.]+) units \(([-\d.]+) H\)", ln)
        if m2: out.append("Standing: lowest point differs from the original by %s units (%.1f%% of body height); 0 means the feet stay on the ground." % (m2.group(1), float(m2.group(2)) * 100))
        m2 = re.search(r"^engine FK .*, (\d+) frames: direction error max deg per segment ([\d. ]+),", ln)
        if m2:
            mx = [float(x) for x in m2.group(2).split()]
            out.append("Game-engine check (%s frames): worst direction error %.2f degrees." % (m2.group(1), max(mx)))
        if "every bone has ch1 and ch2 keys" in ln:
            out.append("Every bone has animation keys: %s." % ("yes" if ln.strip().endswith("True") else "NO, a bone is missing keys"))
    return out


def add_op_args(o):
    """fuse.py arguments of one ADD op (a tail or wings the torso lacks, or any donor bone set on a torso bone: --part piece --add), plain-word errors"""
    kind = o.get("part"); donor = str(o.get("donor") or "")
    if kind not in ("tail", "wings", "piece"): raise ValueError("adding works for a tail, wings or a bone set, not %r" % (kind,))
    if not (is_model(donor) or is_fusion(donor)): raise ValueError("unknown donor model: %r" % donor)
    args = ["--part", kind, "--add", "--donor", donor]
    if kind == "piece":
        att = o.get("attach_bone"); db = o.get("donor_bones")
        if isinstance(att, bool) or not isinstance(att, int) or att < 0: raise ValueError("attach_bone must be the number of a torso bone")
        if not (isinstance(db, list) and db and all(isinstance(b, int) and not isinstance(b, bool) and b >= 0 for b in db)): raise ValueError("donor_bones must be a list of bone numbers")
        args += ["--attach-bone", str(att), "--donor-bones", ",".join(map(str, sorted(set(db))))]
    else:
        side = o.get("side") or None; dside = o.get("donor_side") or None
        for nm, v in (("side", side), ("donor_side", dside)):
            if v is not None and v not in SIDES: raise ValueError("bad %s %r" % (nm, v))
        if (side or dside) and kind != "wings": raise ValueError("%s has no left and right: no side for it" % kind)
        if dside and not side: raise ValueError("donor_side needs side")
        if side: args += ["--side", side]
        if dside: args += ["--donor-side", dside]
        v = o.get("donor_chain")
        if v:
            if not CHAIN_RE.match(str(v)): raise ValueError("bad chain spec %r" % v)
            args += ["--donor-chain", str(v)]
    size = o.get("size")
    if size is not None:
        if isinstance(size, bool) or not isinstance(size, (int, float)): raise ValueError("size must be a number (1 = automatic), got %r" % (size,))
        if not (0.05 <= size <= 4.0): raise ValueError("size must be between 0.05 and 4 (the page offers 5 to 200 percent), got %s" % size)
        if abs(size - 1.0) > 1e-9: args += ["--size", repr(float(size))]
    return args


def build_args(body):
    """fuse.py arguments (without --out/--install/--check) for a recipe; raises ValueError in plain words"""
    base = str(body.get("base", "")); ops = body.get("ops") or []
    if not (is_model(base) or is_fusion(base)): raise ValueError("unknown base model: %r" % base)
    if not ops: raise ValueError("add at least one part row")
    for who in [base] + [str(o["donor"]) for o in ops if o.get("donor")]:
        why = fb.folder_block(who) if (is_model(who) or is_fusion(who)) else None
        if why: raise ValueError("%s: %s" % (who, why))
    args = ["--base", base]; taken = {}
    for o in ops:
        kind = o.get("part"); donor = str(o.get("donor") or ""); own = not donor      # no donor = the torso's own piece: only its size changes
        if o.get("add"):      # Part 2: a piece the torso lacks is ADDED (new bones on the torso), not swapped
            args += add_op_args(o); continue
        if own:
            size = o.get("size")
            if isinstance(size, bool) or not isinstance(size, (int, float)) or abs(size - 1.0) < 1e-9: raise ValueError("a piece with no donor needs a size other than 1 (it keeps the torso's own piece and only changes its size)")
            if o.get("donor_bones") or o.get("mirror") or o.get("donor_side") or o.get("donor_chain"): raise ValueError("a piece with no donor takes no donor bones, side or chain")
        if kind == "piece":
            if not own and not (is_model(donor) or is_fusion(donor)): raise ValueError("unknown donor model: %r" % donor)
            lists = []
            for key in (("base_bones",) if own else ("base_bones", "donor_bones")):
                v = o.get(key)
                if not (isinstance(v, list) and v and all(isinstance(b, int) and not isinstance(b, bool) and b >= 0 for b in v)): raise ValueError("%s must be a list of bone numbers" % key)
                lists.append(sorted(set(v)))
            mirror = o.get("mirror") or "auto"
            if mirror not in ("auto", "yes", "no"): raise ValueError("mirror must be auto, yes or no, got %r" % mirror)
            size = o.get("size")
            if size is not None:
                if isinstance(size, bool) or not isinstance(size, (int, float)): raise ValueError("size must be a number (1 = automatic), got %r" % (size,))
                if not (0.05 <= size <= 4.0): raise ValueError("size must be between 0.05 and 4 (the page offers 5 to 200 percent), got %s" % size)
            # swaps that touch or overlap are fine: fuse.py builds the later one on the earlier one's grafted bones (nested swaps)
            if own:
                args += ["--part", "piece", "--base-bones", ",".join(map(str, lists[0])), "--size", repr(float(size))]
                continue
            args += ["--part", "piece", "--base-bones", ",".join(map(str, lists[0])), "--donor", donor, "--donor-bones", ",".join(map(str, lists[1]))]
            if mirror != "auto": args += ["--mirror", mirror]
            if size is not None and abs(size - 1.0) > 1e-9: args += ["--size", repr(float(size))]
            continue
        if kind not in KINDS: raise ValueError("bad part kind %r" % kind)
        if not own and not (is_model(donor) or is_fusion(donor)): raise ValueError("unknown donor model: %r" % donor)
        side = o.get("side") or None; dside = o.get("donor_side") or None
        for nm, v in (("side", side), ("donor_side", dside)):
            if v is not None and v not in SIDES: raise ValueError("bad %s %r" % (nm, v))
        size = o.get("size")
        if size is not None:
            if isinstance(size, bool) or not isinstance(size, (int, float)): raise ValueError("size must be a number (1 = automatic), got %r" % (size,))
            if not (0.05 <= size <= 4.0): raise ValueError("size must be between 0.05 and 4 (the page offers 5 to 200 percent), got %s" % size)
        if (side or dside) and kind not in PAIRED: raise ValueError("%s has no left and right: no side for it" % kind)
        if dside and not side: raise ValueError("donor_side needs side")
        got = taken.setdefault(kind, set()); mine = {side} if side else set(SIDES)
        if got & mine: raise ValueError("%s %s is given twice: one donor per side (a pair row already covers both sides)" % (side or "both sides of", kind))
        got |= mine
        args += ["--part", kind]
        if side: args += ["--side", side]
        if not own: args += ["--donor", donor]
        if size is not None and abs(size - 1.0) > 1e-9: args += ["--size", repr(float(size))]
        if dside: args += ["--donor-side", dside]
        for key, flag in (("donor_chain", "--donor-chain"), ("base_chain", "--base-chain")):
            v = o.get(key)
            if v:
                if not CHAIN_RE.match(str(v)): raise ValueError("bad chain spec %r" % v)
                if side and ";" in str(v): raise ValueError("a one-side row needs one bone list, got %r" % v)
                args += [flag, str(v)]
    return args


def api_build(body):
    args = build_args(body)
    out = body.get("out")
    if out:
        if not ID_RE.match(str(out)) or not (is_fusion(out) or not os.path.exists(MODELS + "/" + out)):
            raise ValueError("bad or taken output id %r" % out)
    else:
        out = next_id()
    args += ["--out", out, "--install"]
    t0 = time.time()
    with LOCK:
        r = subprocess.run([sys.executable, TOOLS + "/fuse.py"] + args, capture_output=True, text=True, timeout=900)
    text = (r.stdout or "") + (("\n" + r.stderr) if r.stderr.strip() else "")
    ok = r.returncode == 0 and os.path.exists(MODELS + "/%s/anim.json" % out)
    res = {"ok": ok, "rc": r.returncode, "model": out if ok else None, "output": text, "seconds": round(time.time() - t0, 1),
           "command": "python3 fuse.py " + " ".join(args)}
    if ok:
        with LOCK:
            try: res["variations"] = fcol.regenerate_all(out)      # a rebuilt model: its saved colour variations are made again from their saved changes
            except fuse.Stop as e: res["variations_error"] = str(e)
    else:
        m = re.search(r"^STOP: (.*)", text, re.M | re.S)
        res["error"] = m.group(1).strip() if m else (text.strip()[-800:] or "fuse.py failed")
    return res


def api_check(body):
    """the checks of a built fusion; fuse.py reuses the numbers of every piece that did not change since an earlier check"""
    model = str(body.get("model", ""))
    if not is_fusion(model): raise ValueError("%r is not a built fusion" % model)
    t0 = time.time()
    with LOCK:
        r = subprocess.run([sys.executable, TOOLS + "/fuse.py", "--out", model, "--check-only"], capture_output=True, text=True, timeout=900)
    text = (r.stdout or "") + (("\n" + r.stderr) if r.stderr.strip() else "")
    ok = r.returncode == 0
    res = {"ok": ok, "model": model, "output": text, "seconds": round(time.time() - t0, 1), "summary": plain_summary(text) if ok else []}
    if not ok: res["error"] = (text.strip()[-800:] or "check failed")
    return res


def api_pieceinfo(model):
    """what the page needs to show a piece size LIVE: per piece id the chains of bones that carry it and the size it was built with"""
    if not is_fusion(model):      # (a built fusion is a model folder too once it is installed, so the fusion test comes first)
        if is_model(model): return {"model": model, "pieces": {}}      # a plain Digimon: no piece was built with a size yet (every piece is at its own size, 1)
        raise ValueError("%r is not a built fusion" % model)
    with open(FUS + "/%s/build_info.json" % model) as fh: info = json.load(fh)
    out = {}
    for op in info["ops"]:
        ids = op.get("side_ids", list(range(len(op["base_bones"]))))
        for k, chain in enumerate(op["base_bones"]):
            pid = op.get("piece_id") or (op["kind"] if op["kind"] not in PAIRED else "%s-%s" % (op["kind"], "left" if ids[k] == 0 else "right"))
            out.setdefault(pid, {"chains": [], "size": op.get("size", 1.0)})["chains"].append([int(b) for b in chain])
    for a in info.get("adds", []):      # an added piece (Part 2): its new bones, parents first, built at the size the user gave it
        out.setdefault(fcol.add_piece_id(a), {"chains": [], "size": a.get("size", 1.0)})["chains"].append([int(b) for b in a["new_bones"]])
    return {"model": model, "pieces": out}


def api_colour(model):
    if not (is_model(model) or is_fusion(model)): raise ValueError("unknown model %r" % model)
    with LOCK:
        pm, mj, tex = fcol.piece_bone_map(model)
        rep = fcol.strip_groups(fcol.piece_report(mj, tex, pm))
        surface = piece_surface(model, pm)
        units = unit_rows(model, pm, mj, tex)
    arr_colours = len({tuple(c) for c in tex.convert("RGBA").getdata() if c[3] > 0})
    return {"model": model, "pieces": rep, "sheet": tex.size[0], "colours": arr_colours, "variations": fcol.list_variations(model), "surface": surface, "units": units}


UNIT_FALLBACK = {"torso": "Body", "head": "Head", "tail": "Tail", "arms": "Arm", "legs": "Leg", "wings": "Wing"}      # the word of a paint unit that has no part name: its piece's


def unit_rows(model, pm, mj, tex):
    """The paint units of the model (fuse_units.py: every bone that has mesh, and the horn / spike / claw islands of a bone's mesh), in order, each with its words, its
    texels and its colour families: [dict(id, piece, bone, island (0 = the bone's own mesh), label, texels, shared, groups, touch)]. Call with LOCK held."""
    import fuse_units
    order, units = fuse_units.unit_map(fuse.load_model(model), pm)
    rep = fcol.strip_groups(fcol.unit_report(mj, tex, units))
    files = []
    names = _part_names(model, files)
    words = {}
    for uid in order:
        u = units[uid]; w = names.get(u["bone"])
        words[uid] = fuse_units.island_word(w, u["up"], u["piece"]) if u["island"] else (w or UNIT_FALLBACK.get(u["piece"].split("-")[0], "Part"))      # a bone with no word of its own is called what its piece is
    seen = {}
    for uid in order: seen[(units[uid]["piece"], words[uid])] = seen.get((units[uid]["piece"], words[uid]), 0) + 1
    count = {}; out = []
    for uid in order:
        u = units[uid]; key = (u["piece"], words[uid]); count[key] = count.get(key, 0) + 1
        label = words[uid] + (" %d" % count[key] if seen[key] > 1 else "")
        r = rep.get(uid) or dict(texels=0, shared=0, groups=[], touch=[])
        row = dict(id=uid, piece=u["piece"], bone=u["bone"], island=u["island"], label=label, texels=r["texels"], shared=r["shared"], groups=r["groups"], touch=r["touch"])
        if u["island"]: row["faces"] = [fi for _, fi in u["faces"]]      # a click on the model finds the island by its faces
        out.append(row)
    return out


def piece_surface(model, pm):
    """{piece id: share of the model's surface}: the rest-pose triangle area of each colour piece's bones. The palettes weigh what the eye sees by it
    (Bug Emperor's wings are 55% of its surface but 12% of its texels). Call with LOCK held."""
    import numpy as np
    a = analysed_of(model); bones = fuse.load_model(model).m["bones"]
    def bone_area(b):
        V = np.asarray(a.V[b], dtype=float).reshape(-1, 3); s = 0.0
        for f in bones[b].get("faces", []):
            s += 0.5 * float(np.linalg.norm(np.cross(V[f[1]] - V[f[0]], V[f[2]] - V[f[0]])))
        return s
    ar = {pid: sum(bone_area(b) for b in bs) for pid, bs in pm.items()}
    tot = sum(ar.values())
    return {pid: round(v / tot, 4) for pid, v in ar.items()} if tot > 0 else {}


def api_colourlive(model):
    if not (is_model(model) or is_fusion(model)): raise ValueError("unknown model %r" % model)
    with LOCK:
        try: return fcol.live_sheet(model)
        except fuse.Stop as e: raise ValueError(str(e))


# ---- real part names of bones (colour names): a plain Digimon's from bodies.json (the role of each bone), hand-marked pieces from part_overrides.json;
# a built fusion's bones are mapped back to the bones they came from (build_info.json: swapped bones take their donor's bones, added bones are the
# donor's). A bone with no known name has none: nothing is made up (no eyes, claws or membrane words exist in this data).
PART_WORD = {"head": "Head", "jaw": "Jaw", "horn": "Horn", "mane": "Mane", "cape": "Cape", "shell": "Shell", "neck": "Neck", "shoulder": "Shoulder",
             "upper-arm": "Upper arm", "forearm": "Forearm", "hand": "Hand", "toe": "Toe", "weapon": "Weapon", "thigh": "Thigh", "shin": "Shin", "foot": "Foot",
             "wing-root": "Wing", "wing-seg": "Wing", "wing-tip": "Wing", "tail-base": "Tail", "tail-seg": "Tail", "tail-tip": "Tail", "tentacle": "Tentacle",
             "ornament": "Ornament"}        # roles with no entry (hips, torso, body, root, hub, fx, marker) name no part
KIND_WORD = {"head": "Head", "arms": "Arm", "legs": "Leg", "wings": "Wing", "tail": "Tail"}      # part_overrides.json kinds ("arms-left" = Arm)
_PARTS_DEPTH = 6


def bodies_record(model):
    return body_roles.record(model)      # B094: arms and legs the right way round


def _build_info_path(model):
    for d in (FUS, MODELS):
        pth = "%s/%s/build_info.json" % (d, model)
        if os.path.exists(pth): return pth
    return None


def _part_names(model, files, depth=0):
    """{bone: word} of one model; `files` collects every file read (the cache stamp)"""
    if depth > _PARTS_DEPTH: return {}
    bi = _build_info_path(model)
    if bi is None:
        rec = bodies_record(model); names = {}
        for b in (rec or {}).get("boneList", []):
            w = PART_WORD.get(b.get("r"))
            if w is not None: names[int(b["i"])] = w
        for kind, bones in (read_json(fuse.overrides_path(), {}).get(model) or {}).items():      # a piece marked by hand wins over the role
            w = KIND_WORD.get(kind.split("-")[0])
            if w:
                for b in bones: names[int(b)] = w
        return names
    files.append(bi)
    info = read_json(bi, {})
    names = dict(_part_names(info.get("base") or "", files, depth + 1)) if info.get("base") else {}
    for op in info.get("ops") or []:
        donor = op.get("donor")
        if not donor: continue
        dn = _part_names(donor, files, depth + 1)
        for k, bch in enumerate(op.get("base_bones") or []):
            dch = (op.get("donor_bones") or [])[k] if k < len(op.get("donor_bones") or []) else []
            slots = (op.get("slots") or [])[k] if k < len(op.get("slots") or []) else []
            for j, b in enumerate(bch):
                words = {dn.get(dch[q]) for q in (slots[j] if j < len(slots) else []) if q < len(dch)}
                if len(words) == 1 and None not in words: names[b] = next(iter(words))      # the bone is the donor's now
                else: names.pop(b, None)
    for a in info.get("adds") or []:
        dn = _part_names(a.get("donor") or "", files, depth + 1) if a.get("donor") else {}
        for nb, db in zip(a.get("new_bones") or [], a.get("donor_bones") or []):
            if db in dn: names[nb] = dn[db]
            else: names.pop(nb, None)
    return names


def api_partnames(model):
    """GET /api/partnames?model= : {model, bones, names {bone: word}}. A colour variation (<model>_<name>) has its model's bones."""
    if not ID_RE.match(model or ""): raise ValueError("unknown model")
    head = model.split("_")[0] if "_" in model else ""
    src = head if head and (is_model(head) or is_fusion(head)) else model        # a colour variation has its model's bones
    if not (is_model(src) or is_fusion(src)): raise ValueError("unknown model " + model)
    key = ("partnames", src)
    d = lasting()
    hit = d.get(key)
    if hit is not None and hit[0] == _stat_stamp(hit[2]): return hit[1]
    files = []
    names = _part_names(src, files)
    n = None
    for pth in (FUS + "/%s/anim.json" % src, MODELS + "/%s/anim.json" % src):
        if os.path.exists(pth): files.append(pth); n = len(read_json(pth, {}).get("bones") or []); break
    files += [fuse.overrides_path(), BODIES]
    out = {"model": model, "of": src, "bones": n, "names": {str(b): w for b, w in sorted(names.items())}}
    d[key] = (_stat_stamp(files), out, [pth for pth in files])
    return out


def api_variations(model):
    if not ID_RE.match(model or ""): raise ValueError("unknown model")
    return {"variations": fcol.list_variations(model)}


def api_variation_save(body):
    model = str(body.get("model", "")); name = str(body.get("name", "")).strip()
    if not (is_model(model) or is_fusion(model)): raise ValueError("unknown model %r" % model)
    changes = body.get("changes")
    if not isinstance(changes, list) or not changes: raise ValueError("pick a new colour for at least one colour group")
    try:
        with LOCK: r = fcol.generate(model, name, changes)
    except fuse.Stop as e: raise ValueError(str(e))
    return {"ok": True, "id": r["id"], "slug": r["slug"], "report": r["report"], "variations": fcol.list_variations(model)}


def used_by_boss_or_favourite(vid):
    """the plain reason a model id may not be deleted (a Lab boss fights in it, or it is a saved favourite), or None"""
    for b in fb.read_bosses().values():
        if isinstance(b, dict) and b.get("modelFolder") == vid:
            return "the boss %r fights in this variation (model %s). Delete or re-make the boss first." % (b.get("displayName") or b.get("id"), vid)
    for f in read_json(FAV, []):
        if f.get("model") == vid:
            return "the favourite %r uses this model (%s). Remove the favourite first." % (f.get("name"), vid)
    return None


def variation_leftovers(vid):
    """every place a variation's model id lives; the ones that still exist (the folder in the game's models, its sheet, the HD sheet, the HD manifest line)"""
    rel = "battle/textures/%s.png" % vid
    found = [pth for pth in (MODELS + "/" + vid, fuse.TEXDIR + "/%s.png" % vid, fuse.HDDIR + "/" + rel) if os.path.exists(pth)]
    try:
        if any(r.get("path") == rel for r in read_json(fuse.HDDIR + "/manifest.json", {}).get("assets", [])): found.append(fuse.HDDIR + "/manifest.json (line " + rel + ")")
    except (AttributeError, TypeError): pass
    return found


def api_variation_delete(body):
    """Delete one colour variation: its saved change list, its working folder in ~/dw3-fusion/variations, the model folder installed in the game's
    battle/models, its sheet in battle/textures, its HD sheet and the HD manifest line. A variation a Lab boss fights in (or a favourite) is refused."""
    model = str(body.get("model", ""))
    if not (is_model(model) or is_fusion(model)): raise ValueError("unknown model %r" % model)
    try: vid = fcol.variation_id(model, fcol.slug_of(str(body.get("slug", ""))))
    except fuse.Stop as e: raise ValueError(str(e))
    why = used_by_boss_or_favourite(vid)
    if why: raise ValueError("This colour variation cannot be deleted: " + why)
    try: gone = fcol.delete_variation(model, str(body.get("slug", "")))
    except fuse.Stop as e: raise ValueError(str(e))
    left = variation_leftovers(vid)
    if left:      # delete_variation ignores a folder it could not remove: say so instead of reporting a clean delete
        raise ValueError("The colour variation was deleted but these are still there and could not be removed: " + ", ".join(left))
    mdir = os.path.join(fcol.VARDIR, model)      # B093: the model folder is left empty once its last variation is gone
    try:
        if os.path.isdir(mdir) and not os.listdir(mdir): os.rmdir(mdir)
    except OSError: pass
    return {"ok": True, "removed": gone, "variations": fcol.list_variations(model)}


def api_fav_save(body):
    name = str(body.get("name", "")).strip(); model = str(body.get("model", ""))
    if not name: raise ValueError("give the fusion a name")
    if not is_fusion(model): raise ValueError("model %r is not a built fusion" % model)
    rec = body.get("recipe") or {}
    with FAVLOCK:
        favs = read_json(FAV, [])
        favs = [f for f in favs if f.get("model") != model]
        favs.append({"name": name[:80], "recipe": rec, "model": model, "saved": time.strftime("%Y-%m-%d %H:%M")})
        tmp = FAV + ".tmp"
        with open(tmp, "w") as f: json.dump(favs, f, indent=1)
        os.replace(tmp, FAV)
    return {"ok": True, "favorites": favs}


def api_fav_delete(body):
    model = str(body.get("model", ""))
    with FAVLOCK:
        favs = [f for f in read_json(FAV, []) if f.get("model") != model]
        with open(FAV + ".tmp", "w") as f: json.dump(favs, f, indent=1)
        os.replace(FAV + ".tmp", FAV)
    return {"ok": True, "favorites": favs}


ANATOMY = os.path.expanduser("~/scratch-research/anatomy/anatomy.json")      # research data, read at run time only, never copied into a repo
PART_WORDS = {
    "arms": ("arm", "hand", "fist", "claw", "pincer", "blade", "sword", "tentacle", "punch", "sickle", "cannon", "gun", "shield", "finger", "palm"),
    "legs": ("leg", "foot", "feet", "kick", "hoof", "paw", "stomp"),
    "head": ("head", "mouth", "horn", "eye", "face", "jaw", "beak", "tooth", "teeth", "fang", "antenna", "hair", "mask", "helmet", "crest"),
    "tail": ("tail", "stinger"),
    "wings": ("wing", "feather", "pinion"),
}


def anatomy_by_folder():
    out = {}
    for r in read_json(ANATOMY, []):
        if r.get("folder"): out.setdefault(r["folder"], r)
    return out


def anat_has(rec, kind, side=None):
    """Does anatomy.json say this Digimon has the part? (side is accepted and ignored: the anatomy.json sides come from art and can
    be mirrored, see the K12 side audit; the answer is the same for both sides)"""
    if kind == "arms": return bool(rec.get("arms"))
    if kind == "legs": return (rec.get("legs") or 0) > 0
    if kind == "wings": return (rec.get("wings") or 0) > 0
    if kind == "tail": return bool(rec.get("tail"))
    return True        # every Digimon has a head


def api_has():
    """Which pieces each Digimon has by anatomy.json ({folder: {arms, legs, wings, tail}}); a model not in the file is left out (unknown)."""
    has = {mid: {k: anat_has(rec, k) for k in ("arms", "legs", "wings", "tail")} for mid, rec in anatomy_by_folder().items()}
    for mid, pieces in fuse.read_overrides().items():     # a piece marked by hand is there, whatever anatomy.json says (a model not in anatomy.json stays unknown)
        if mid in has:
            for pid in pieces:
                kind = fuse.piece_kind_side(pid)[0]
                if kind in has[mid]: has[mid][kind] = True
    return {"has": has}


def api_skeleton(model):
    """The rest pose of a model for the Lab's 3D view: bone parents, joint positions, the vertices and triangles of each bone's mesh
    (fuse coordinates: y down, left = x < 0, the front is +z), and the pieces marked by hand."""
    if not (is_model(model) or is_fusion(model)): raise ValueError("unknown model " + model)
    with LOCK:
        src = fuse.load_model(model); a = analysed_of(model)
        bones = src.m["bones"]
        r1 = lambda arr: [round(float(x), 1) for x in arr]
        return {"model": model, "n": a.n, "par": [int(p) for p in a.par], "height": round(float(a.H), 1),
                "origin": [r1(t) for t in a.T],
                "verts": [r1(v.reshape(-1)) for v in a.V],
                "faces": [[int(i) for f in b.get("faces", []) for i in f[:3]] for b in bones],
                "by_hand": a.by_hand, "bad": a.override_bad}


def api_subtree(model, bone):
    """a bone and everything below it (what a click on a bone selects), whether that set can be swapped and why not, and its side of the body"""
    if not (is_model(model) or is_fusion(model)): raise ValueError("unknown model " + model)
    try: b = int(bone)
    except (TypeError, ValueError): raise ValueError("bone must be a number")
    with LOCK:
        a = analysed_of(model, False)
        if not 0 <= b < a.n: raise ValueError("bone %d is not in %s (it has %d bones)" % (b, model, a.n))
        bones = fuse.expand_subtree(a.par, b); res = {"model": model, "bone": b, "bones": bones, "ok": True, "why": None, "side": fuse.side_of_bones(a, bones)}
        try: fuse.bone_set_chain(a, bones, model)
        except fuse.Stop as e: res["ok"] = False; res["why"] = str(e)
        return res


def api_suggest(base, bones, donor):
    """the donor bone sets that best take the place of the base set (see fuse.suggest_bones); a set that cannot be swapped answers ok false with the reason"""
    for who in (base, donor):
        if not (is_model(who) or is_fusion(who)): raise ValueError("unknown model " + who)
    try: bl = [int(x) for x in str(bones).split(",") if x.strip() != ""]
    except ValueError: raise ValueError("bones must be numbers like 1,2,3")
    with LOCK:
        ba = analysed_of(base, False); da = analysed_of(donor, False)
        try: got = fuse.suggest_bones(ba, bl, da)
        except fuse.Stop as e: return {"ok": False, "why": str(e), "suggestions": []}
        return {"ok": True, "why": None, "base": base, "donor": donor, "bones": sorted(set(bl)), "base_side": fuse.side_of_bones(ba, bl),
                "suggestions": [{"bones": g["bones"], "score": round(g["score"], 3), "mirror": g["mirror"], "reason": g["reason"]} for g in got]}


def api_overrides(model):
    if not ID_RE.match(model or ""): raise ValueError("unknown model")
    return {"model": model, "pieces": fuse.read_overrides().get(model, {})}


def api_override_save(body):
    """POST {model, piece, bones}: mark a piece by hand (bones = list) or remove the mark (bones null or empty). Checked with fuse.check_override_piece."""
    model, piece, bones = str(body.get("model", "")), str(body.get("piece", "")), body.get("bones")
    if not (is_model(model) or is_fusion(model)): raise ValueError("unknown model " + model)
    if piece not in fuse.PIECE_IDS: raise ValueError("unknown piece " + piece)
    if bones is not None and not (isinstance(bones, list) and all(isinstance(b, int) and not isinstance(b, bool) for b in bones)):
        raise ValueError("bones must be a list of bone numbers")
    with OVLOCK:
        ov = fuse.read_overrides()
        if bones:
            with LOCK: par = fuse.load_model(model).fk.par
            why = fuse.check_override_piece(par, piece, bones)
            if why: raise ValueError("Cannot set this piece: " + why + ".")
            for pid, other in ov.get(model, {}).items():
                clash = sorted(set(other) & set(bones)) if pid != piece else []
                if clash: raise ValueError("Cannot set this piece: bone %d is already in the %s you marked." % (clash[0], fuse.PIECE_WORDS[pid]))
        ov = fuse.merge_override(ov, model, piece, bones)
        fuse.write_overrides(ov)
        return {"ok": True, "model": model, "pieces": ov.get(model, {})}


def api_attacks(model, kind):
    if kind not in KINDS: raise ValueError("unknown part kind")
    rec = anatomy_by_folder().get(model)
    if not rec: return {"model": model, "kind": kind, "known": False, "mine": [], "others": []}
    mine, others = [], []
    for s in rec.get("attackSources") or []:
        bp = (s.get("bodyPart") or "").lower()
        item = {"technique": s.get("technique"), "bodyPart": s.get("bodyPart"), "style": s.get("style")}
        (mine if any(w in bp for w in PART_WORDS[kind]) else others).append(item)
    return {"model": model, "kind": kind, "known": True, "mine": mine, "others": others}


def lore_set(r):
    out = set()
    for v in [r.get("speciesType"), r.get("speciesSecondary")] + list(r.get("speciesTags") or []):
        if isinstance(v, list): out |= {x for x in v if isinstance(x, str)}
        elif isinstance(v, str): out.add(v)
    return {x for x in out if x and x != "other"}


def shared_lore(a, b):
    return sorted(lore_set(a) & lore_set(b))


def pick_cand(kind, cands):
    """Several measured candidates: legs use the lowest pair, everything else the highest."""
    if not cands: return None, ""
    c = cands[-1] if kind == "legs" else cands[0]
    note = "" if len(cands) == 1 else " (%d %s pairs found, used the %s one)" % (len(cands), kind, "lowest" if kind == "legs" else "highest")
    return c["spec"], note


def api_random(rng=None, analysed=None):
    if analysed is None:
        with _RANDOM_LOCK: return _api_random(rng, lasting())      # one at a time on the lasting cache: a click during the warm-up waits for it instead of repeating it
    return _api_random(rng, analysed)


def _api_random(rng, analysed):
    import random
    rng = rng or random.Random()
    rk = rookies()
    anat = anatomy_by_folder()
    pool = analysed.get(None)       # the usable models, worked out once for a shared dict
    if pool is None:
        pool = []
        for mid, rec in anat.items():
            if not is_model(mid): continue
            if rec.get("name") in rk or rec.get("canonicalName") in rk: continue
            if not fb.boss_ready_folder(mid): continue     # blocked, or no stats source (own row, variant of a species, or stage-scaled form), or no level
            pool.append(mid)
        analysed[None] = pool
    if not trust_models(): raise ValueError("no part trust file: run python3 ~/dw2003-play-integration/tools/fusion_part_trust.py first")
    if len(pool) < 3: raise ValueError("anatomy.json gives too few usable Digimon")
    cache = analysed.setdefault("cands", {})      # {(model, kind, side): trusted candidates}, shared like the rest

    def cands(mid, kind, side=None):
        """only parts that fuse.py, bodies.json and anatomy.json all agree on (part_trust.json)"""
        if (mid, kind, side) not in cache:
            try:
                d = api_candidates(mid, kind, side, analysed)
                cache[(mid, kind, side)] = [c for c in d["candidates"] if c["trusted"]] if d["trusted"] else []
            except Exception: cache[(mid, kind, side)] = []
        return cache[(mid, kind, side)]

    for _ in range(60):
        base = rng.choice(pool); brec = anat[base]
        kinds = [k for k in KINDS if anat_has(brec, k) and cands(base, k)]
        if not kinds: continue
        n = rng.randint(1, min(3, len(kinds)))
        chosen = rng.sample(kinds, n)
        max_donors = rng.randint(1, n)
        donors, ops, reasons = [], [], []

        def add(kind, side, flip):
            """one op (a pair op when side is None); False when no donor fits"""
            dside = (SIDES[1 - fuse.SIDE_INDEX[side]] if flip else side) if side else None
            opts = [d for d in pool if d != base and anat_has(anat[d], kind, dside) and cands(d, kind, dside)]
            if len(donors) >= max_donors: opts = [d for d in opts if d in donors] or opts
            lore = [d for d in opts if shared_lore(brec, anat[d])]
            use = lore or opts
            if not use or not cands(base, kind, side): return False
            d = rng.choice(use); drec = anat[d]
            if d not in donors: donors.append(d)
            bs, bnote = pick_cand(kind, cands(base, kind, side)); ds, dnote = pick_cand(kind, cands(d, kind, dside))
            sh = shared_lore(brec, drec)
            why = ("both %s" % " / ".join(sh)) if sh else ("no shared type or tag with %s (%s vs %s): no lore match was available for this part" % (brec["name"], brec.get("speciesType"), drec.get("speciesType")))
            what = ("%s %s" % (side, kind)) if side else kind
            mirror = (" (mirrored from its %s side)" % dside) if flip else ""
            reasons.append("%s from %s%s: %s. Anatomy: base has %s, donor has %s.%s%s" % (what, drec["name"], mirror, why, kind, kind, bnote and " Base" + bnote, dnote and " Donor" + dnote))
            op = {"part": kind, "donor": d}
            if side: op["side"] = side
            if flip: op["donor_side"] = dside
            if bs and len(cands(base, kind, side)) > 1: op["base_chain"] = bs
            if ds and len(cands(d, kind, dside)) > 1: op["donor_chain"] = ds
            ops.append(op)
            return True

        ok = True
        for kind in chosen:
            if kind in PAIRED and rng.random() < 0.3:
                mirror_side = rng.choice(SIDES) if rng.random() < 0.25 else None       # this side takes the donor's OTHER side (a mirror)
                for side in SIDES:
                    if not add(kind, side, side == mirror_side): ok = False; break
            elif not add(kind, None, False): ok = False
            if not ok: break
        if ok and ops:
            if not fb.battle_data(base, ops)["boss_ready"]: continue      # every Random result can become a boss
            return {"base": base, "base_name": brec["name"], "ops": ops, "reasons": reasons}
    raise ValueError("could not find a fitting random fusion; try again")


def api_battle(body):
    base = str(body.get("base", "")); ops = body.get("ops") or []
    for who in [base] + [str(o["donor"]) for o in ops if o.get("donor")]:
        if not (is_model(who) or is_fusion(who)): raise ValueError("unknown model %r" % who)
    return fb.battle_data(base, ops)


def api_boss(body):
    model = str(body.get("model", ""))
    fav = next((f for f in read_json(FAV, []) if f.get("model") == model), None)
    if not fav: raise ValueError("make the boss from a saved favourite: save this fusion first")
    shown = body.get("shown")       # the model on show in the Lab: a colour variation of this fusion makes the boss fight in it (B060)
    installed = [v["id"] for v in fcol.list_variations(model)
                 if os.path.exists("%s/%s/anim.json" % (fuse.MODELS, v["id"])) and os.path.exists("%s/%s.png" % (fuse.TEXDIR, v["id"]))]
    stage = body.get("stage")       # the stage the boss belongs to: its level, scale s and HP come from it (tools/balance_band.py)
    authored = {k: body[k] for k in ("strength", "hpPct") if isinstance(body.get(k), (int, float))}
    old_theme = ((fb.read_bosses().get("lab_" + model) or {}).get("theme") or {}).get("id")      # Update boss keeps the theme the boss has
    theme = body["theme"] if "theme" in body else old_theme
    theme = theme if isinstance(theme, str) and theme in ft.THEME_IDS else None
    rec = fb.make_boss(model, fav["name"], fav["recipe"], shown if isinstance(shown, str) else None, installed, stage if isinstance(stage, str) else None, authored)
    if theme:
        rec = ft.set_theme(rec["id"], theme)
    return {"ok": True, "boss": rec, "file": fb.BOSS_FILE}


def api_boss_tune(body):
    num = lambda k: body[k] if isinstance(body.get(k), (int, float)) and not isinstance(body.get(k), bool) else None
    stage = body.get("stage")
    got = fb.retune_boss("lab_" + str(body.get("model", "")), stage if isinstance(stage, str) else None, num("strength"), num("hpPct"),
                         body["label"] if isinstance(body.get("label"), str) else None)
    return {"ok": True, "balance": got["new"], "old": got["old"]}


def api_boss_theme(body):
    """Set (or take off: theme "" / null) the theme of a saved boss; returns the boss's new numbers and what the theme says."""
    theme = body.get("theme")
    rec = ft.set_theme("lab_" + str(body.get("model", "")), theme if isinstance(theme, str) and theme else None)
    return {"ok": True, "balance": rec.get("balance"), "theme": ft.describe(rec), "stage": rec.get("stage")}


def api_boss_delete(body):
    return {"ok": True, "removed": fb.delete_boss(str(body.get("model", "")))}


# ---- the parts gallery: every matching part of every usable Digimon, as a card with a picture of just that part
THUMBS = FUS + "/part_thumbs"            # private, disc-derived pictures; ~/dw3-fusion is not a repo and the folder is never inside the game's repo
THUMB_RE = re.compile(r"^[0-9a-f]{20}$")
GALLERY_KINDS = ("head", "arms", "legs", "wings", "tail")
# the parts that are no limb: kind id -> the part words (PART_WORD) it collects. "weapon" also takes the props the hand-mesh measurement found (ARM_EQUIP, K17).
ROLE_KINDS = {"horn": ("Horn",), "mane": ("Mane",), "cape": ("Cape",), "shell": ("Shell",), "hand": ("Hand",), "foot": ("Foot", "Toe"), "shoulder": ("Shoulder",),
              "neck": ("Neck",), "jaw": ("Jaw",), "tentacle": ("Tentacle",), "ornament": ("Ornament",), "weapon": ("Weapon",)}
NOT_A_WEAPON_WORD = ("Thigh", "Shin", "Foot", "Toe", "Wing", "Tail", "Head", "Jaw", "Neck")      # part words (PART_WORD) a measured prop may not sit on
ARM_DATA = GAME_ROOT + "/web/fight/digimon-anatomy/arm-data.ts"
_ARM_ROW = re.compile(r'^\s*"(m[0-9]{3}[a-z0-9_]+)":(\{.*\}),?\s*$')
SIDE_BAND = 0.03          # a part whose middle is nearer the body's middle than this share of the body height has no side


def arm_props():
    """{model: [(bone, sure)]}: the arm ends whose own mesh was measured as a long thin prop (staff, sword, lance, cannon) in web/fight/digimon-anatomy/arm-data.ts (K17);
    sure = the numbers are not near the limit"""
    d = lasting(); hit = d.get("arm-props")
    if hit is not None: return hit
    out = {}
    try:
        with open(ARM_DATA, encoding="utf-8") as f:
            for line in f:
                m = _ARM_ROW.match(line)
                if not m: continue
                try: rows = json.loads(m.group(2))
                except ValueError: continue
                got = []
                for row in rows.values():
                    if row[0] == "elongated" and isinstance(row[3], int) and (row[3], bool(row[1])) not in got: got.append((row[3], bool(row[1])))
                if got: out[m.group(1)] = got
    except OSError: pass
    d["arm-props"] = out
    return out


def role_parts(model, a=None):
    """{kind: [{bones, tree, side, size, sure}]} (tree = the top bone and everything hanging from it: what a click on it lights in the swap window): the connected sets of bones of every ROLE_KINDS kind of one model. A bone marked by hand in part_overrides.json
    (head, arms, legs, wings, tail) is never in one; an arm end that is a measured prop is a Weapon, not a Hand. Call with LOCK held."""
    np = fuse.np
    word_kind = {w: k for k, ws in ROLE_KINDS.items() for w in ws}
    names = _part_names(model, [])
    marked = {int(b) for bs in (read_json(fuse.overrides_path(), {}).get(model) or {}).values() for b in bs}
    props = {b: s for b, s in arm_props().get(model, []) if names.get(b) not in NOT_A_WEAPON_WORD}      # B098: a leg, wing, tail, head or neck bone is never a Weapon, however thin its mesh
    a = a or analysed_of(model, False)
    kind_of = {}
    for b, w in names.items():
        if b not in marked and w in word_kind and 0 <= b < a.n: kind_of[b] = word_kind[w]
    for b in props:
        if b not in marked and 0 <= b < a.n: kind_of[b] = "weapon"
    out = {}
    for k in ROLE_KINDS:
        have = [b for b, kk in kind_of.items() if kk == k]
        for b in sorted(have):
            if kind_of.get(int(a.par[b])) == k: continue                                  # not the top bone of its set
            comp, todo = [], [b]
            while todo:
                x = todo.pop(0)
                if x not in comp: comp.append(x); todo += [y for y in have if int(a.par[y]) == x]
            size = part_size(a, comp)
            if size <= 0: continue                                                         # no mesh on any of its bones
            pts = np.concatenate([np.asarray(a.V[c], float).reshape(-1, 3) for c in comp if len(a.V[c])])
            mid = float((pts.max(0)[0] + pts.min(0)[0]) / 2 / a.H)
            side = None if abs(mid) < SIDE_BAND else ("left" if mid < 0 else "right")
            sure = all(props.get(c, True) for c in comp) if k == "weapon" else True
            out.setdefault(k, []).append({"bones": sorted(comp), "tree": sorted(fuse.expand_subtree(a.par, comp[0])), "side": side, "size": size, "sure": sure})
    return out


def spec_bones(spec):
    """every bone number of a chain spec ("4,5,6;7,8,9", "2,3/5+7"), each once"""
    out = []
    for x in re.findall(r"[0-9]+", spec or ""):
        if int(x) not in out: out.append(int(x))
    return out


def thumb_key(model, bones):
    """names the picture of these bones of this model; changes when the model's files change"""
    raw = "v1|%s|%s|%r" % (model, ",".join(str(b) for b in sorted(bones)), model_stamp(model))
    return hashlib.sha1(raw.encode()).hexdigest()[:20]


def part_size(a, bones):
    """the size of a part in body heights (the diagonal of its box)"""
    np = fuse.np
    pts = [np.asarray(a.V[b], float).reshape(-1, 3) for b in bones if 0 <= b < a.n and len(a.V[b])]
    if not pts: return 0.0
    allp = np.concatenate(pts)
    return round(float(np.linalg.norm(allp.max(0) - allp.min(0)) / a.H), 3)


def gallery_models():
    """the Digimon a part may be taken from: every game model that is not blocked from fusing"""
    mm = read_json(GAME + "/battle/model_map.json", {})          # the same Digimon the picker lists (not the costume and variation folders)
    return [n for n in sorted(set(mm.values())) if is_model(n) and not fb.species_block(n)]


def fit_words(size, base_size):
    """0..1 and plain words: how near this part is to the size of the base's own"""
    if not base_size or not size: return None, "nothing of yours to compare with"
    r = size / base_size
    fit = max(0.0, 1.0 - abs(float(fuse.np.log(r))) / 1.6)
    if 0.8 <= r <= 1.25: return fit, "about the size of yours"
    return fit, ("%.1f times bigger than yours" % r) if r > 1 else ("%.1f times smaller than yours" % (1 / r))


def _cached_flags(cards):
    for c in cards: c["cached"] = os.path.exists(THUMBS + "/" + c["key"] + ".png")


def piece_cards_raw(kind, side):
    """every part of one kind on every usable Digimon, with nothing about the torso it is compared with (that is added per request); measured once per set of model files.
    side = the side tried first for arms, legs, wings (the other side when a Digimon has only that one)."""
    memo = lasting(); mk = ("gallery-raw", kind, side)
    with _LASTING_LOCK: hit = memo.get(mk)
    if hit is not None: return hit
    has = api_has()["has"]
    out = []
    with LOCK:
        for mid in gallery_models():
            if kind != "head" and has.get(mid, {}).get(kind) is False: continue
            got, used = [], None
            for sd in ((side, "right" if side == "left" else "left") if kind in PAIRED and side else ("left", "right") if kind in PAIRED else (None,)):
                try: got = api_candidates(mid, kind, sd)["candidates"]
                except Exception: got = []
                if got: used = sd; break
            if not got: continue
            a = analysed_of(mid, False)
            for c in got:
                bl = spec_bones(c["spec"])
                out.append({"model": mid, "kind": kind, "side": used, "spec": c["spec"], "pair_spec": c["pair_spec"], "index": c["index"], "bones": bl,
                            "trusted": c["trusted"], "limits": c["limits"], "size": part_size(a, bl), "key": thumb_key(mid, bl)})
    with _LASTING_LOCK: memo[mk] = out
    return out


def role_cards_raw():
    """{kind: [card]} for every ROLE_KINDS kind on every usable Digimon, measured once per set of model files (cards without fit and hint, like piece_cards_raw)"""
    memo = lasting(); mk = ("gallery-roles",)
    with _LASTING_LOCK: hit = memo.get(mk)
    if hit is not None: return hit
    out = {k: [] for k in ROLE_KINDS}
    with LOCK:
        for mid in gallery_models():
            try: parts = role_parts(mid)
            except Exception: continue
            for k, lst in parts.items():
                for p in lst:
                    out[k].append({"model": mid, "kind": k, "side": p["side"], "spec": ",".join(str(b) for b in p["bones"]), "bones": p["bones"], "trusted": True,
                                   "limits": [] if p["sure"] else ["its shape is near the limit of a weapon"], "size": p["size"], "key": thumb_key(mid, p["bones"])})
    with _LASTING_LOCK: memo[mk] = out
    return out


def api_gallery(kind, base="", bones="", side=None):
    """Cards for the gallery. kind head/arms/legs/wings/tail: one card per part of that kind on every usable Digimon, best fit first against the base's own
    part (base = the torso model, side = the side being filled). kind "bones" (base + bones): the best set of bones of every other Digimon to take the
    place of those base bones (fuse.suggest_bones). Each card has `key`: the name of its picture in the private picture folder."""
    memo = lasting(); mk = ("gallery", kind, base, side, str(bones))          # the lasting cache is emptied when any model file changes
    with _LASTING_LOCK: hit = memo.get(mk)
    if hit is not None:
        cards = [dict(c) for c in hit]; _cached_flags(cards)
        return {"ok": True, "why": None, "kind": kind, "cards": cards, "seconds": 0.0}
    t0 = time.time(); cards = []
    if kind == "bones":
        if not (is_model(base) or is_fusion(base)): raise ValueError("unknown model " + base)
        try: bl = sorted(set(int(x) for x in str(bones).split(",") if x.strip() != ""))
        except ValueError: raise ValueError("bones must be numbers like 1,2,3")
        if not bl: raise ValueError("no bones given")
        with LOCK:
            ba = analysed_of(base, False)
            try: fuse.suggest_bones(ba, bl, ba)
            except fuse.Stop as e: return {"ok": False, "why": str(e), "kind": kind, "cards": []}
            for mid in gallery_models():
                if mid == base: continue
                try:
                    da = analysed_of(mid, False)
                    got = fuse.suggest_bones(ba, bl, da)
                except Exception: continue
                if not got: continue
                g = got[0]
                cards.append({"model": mid, "kind": "bones", "side": None, "spec": ",".join(str(b) for b in g["bones"]), "bones": [int(b) for b in g["bones"]],
                              "trusted": True, "limits": [], "fit": round(1.0 / (1.0 + max(0.0, float(g["score"]))), 3), "hint": g["reason"][:1].upper() + g["reason"][1:],
                              "mirror": bool(g["mirror"]), "size": part_size(da, g["bones"]), "key": thumb_key(mid, g["bones"])})
    elif kind in ROLE_KINDS:
        bparts = []
        if base and (is_model(base) or is_fusion(base)):
            try:
                with LOCK: bparts = role_parts(base).get(kind, [])
            except Exception: bparts = []
        for r in role_cards_raw()[kind]:
            if r["model"] == base: continue
            near = [p for p in bparts if p["side"] == r["side"]] or bparts          # the base's part on the same side first
            fit, hint = fit_words(r["size"], near[0]["size"] if near else 0.0)
            if not bparts: hint = "your torso has no " + kind + " of its own: light the bones where it goes"
            f = 0.5 if fit is None else fit
            if r["limits"]: f *= 0.5; hint = hint + "; " + r["limits"][0]
            cards.append(dict(r, fit=round(f, 3), hint=hint))
        cards.sort(key=lambda c: -c["fit"])
        _cached_flags(cards)      # not kept in the lasting cache: the cards depend on the base's own parts (the raw cards are kept)
        return {"ok": True, "why": None, "kind": kind, "cards": cards, "base_parts": [{"bones": p["tree"], "side": p["side"]} for p in bparts], "seconds": round(time.time() - t0, 2)}
    else:
        if kind not in GALLERY_KINDS: raise ValueError("unknown part kind")
        if side is not None and side not in SIDES: raise ValueError("bad side %r" % side)
        raw = piece_cards_raw(kind, side if kind in PAIRED else None)
        bsize = 0.0
        if base and (is_model(base) or is_fusion(base)):
            try:
                bc = api_candidates(base, kind, (side or "left") if kind in PAIRED else None)["candidates"]
                if bc:
                    with LOCK: bsize = part_size(analysed_of(base, False), spec_bones(bc[0]["spec"]))
            except Exception: bsize = 0.0
        for r in raw:
            if r["model"] == base: continue
            fit, hint = fit_words(r["size"], bsize)
            f = 0.5 if fit is None else fit
            if r["limits"]: f *= 0.5; hint = hint + "; " + r["limits"][0]
            if not r["trusted"]: f *= 0.7; hint = hint + "; not checked yet"
            cards.append(dict(r, fit=round(f, 3), hint=hint))
    cards.sort(key=lambda c: -c["fit"])
    with _LASTING_LOCK: memo[mk] = [dict(c) for c in cards]
    _cached_flags(cards)
    return {"ok": True, "why": None, "kind": kind, "cards": cards, "seconds": round(time.time() - t0, 2)}


def api_partgeom(model, bones):
    """the corners of the chosen bones in the rest pose (fuse coordinates: y down, left x < 0, front +z) with their sheet positions as fractions, for one picture"""
    if not (is_model(model) or is_fusion(model)): raise ValueError("unknown model " + model)
    try: bl = [int(x) for x in str(bones).split(",") if x.strip() != ""]
    except ValueError: raise ValueError("bones must be numbers like 1,2,3")
    with LOCK:
        src = fuse.load_model(model); a = analysed_of(model, False)
        w, h = src.tex.size
        pos, uv = [], []
        for b in bl:
            if not 0 <= b < a.n: raise ValueError("bone %d is not in %s" % (b, model))
            v = a.V[b]
            for f in src.m["bones"][b].get("faces", []):
                for c in range(3):
                    p = v[f[c]]
                    pos += [round(float(p[0]), 1), round(float(p[1]), 1), round(float(p[2]), 1)]
                    uv += [round(f[3 + 2 * c] / w, 4), round(f[4 + 2 * c] / h, 4)]
        return {"model": model, "bones": bl, "height": round(float(a.H), 1), "pos": pos, "uv": uv, "key": thumb_key(model, bl)}


def png_of_sheet(model):
    """the model's sheet as PNG bytes"""
    import io
    if not (is_model(model) or is_fusion(model)): raise ValueError("unknown model " + model)
    with LOCK: img = fuse.load_model(model).tex
    b = io.BytesIO(); img.save(b, "PNG"); return b.getvalue()


def thumb_read(key):
    if not THUMB_RE.match(key or ""): raise ValueError("bad picture key")
    pth = THUMBS + "/" + key + ".png"
    if not os.path.exists(pth): return None
    with open(pth, "rb") as f: return f.read()


def thumb_save(body):
    """POST {key, png: data URL}: keep the picture the page drew, so the next open is instant"""
    import base64
    key = str(body.get("key", ""))
    if not THUMB_RE.match(key): raise ValueError("bad picture key")
    m = re.match(r"^data:image/png;base64,(.+)$", str(body.get("png", "")))
    if not m: raise ValueError("the picture must be a PNG data URL")
    raw = base64.b64decode(m.group(1))
    if raw[:8] != b"\x89PNG\r\n\x1a\n" or len(raw) > 400000: raise ValueError("not a usable PNG")
    os.makedirs(THUMBS, exist_ok=True)
    tmp = THUMBS + "/" + key + ".tmp"
    with open(tmp, "wb") as f: f.write(raw)
    os.replace(tmp, THUMBS + "/" + key + ".png")
    return {"ok": True, "key": key}


class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass

    def _cors(self):
        o = self.headers.get("Origin", "")
        if re.match(r"^http://(localhost|127\.0\.0\.1)(:\d+)?$", o):
            self.send_header("Access-Control-Allow-Origin", o)
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")

    def _send(self, code, obj):
        b = json.dumps(obj).encode()
        self.send_response(code); self._cors()
        self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(b)))
        self.send_header("Cache-Control", "no-store"); self.end_headers(); self.wfile.write(b)

    def _png(self, data):
        if data is None: return self._send(404, {"ok": False, "error": "no picture yet"})
        self.send_response(200); self._cors()
        self.send_header("Content-Type", "image/png"); self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store"); self.end_headers(); self.wfile.write(data)

    def _run_png(self, fn):
        try: self._png(fn())
        except ValueError as e: self._send(400, {"ok": False, "error": str(e)})
        except Exception as e: self._send(500, {"ok": False, "error": "%s: %s" % (type(e).__name__, e)})

    def do_OPTIONS(self):
        self.send_response(204); self._cors(); self.end_headers()

    def _run(self, fn):
        try: self._send(200, fn())
        except ValueError as e: self._send(400, {"ok": False, "error": str(e)})
        except Exception as e: self._send(500, {"ok": False, "error": "%s: %s" % (type(e).__name__, e)})

    def do_GET(self):
        u = urlparse(self.path); q = {k: v[0] for k, v in parse_qs(u.query).items()}
        if u.path == "/api/models": self._run(api_models)
        elif u.path == "/api/bodyfacts": self._run(api_bodyfacts)
        elif u.path == "/api/candidates": self._run(lambda: api_candidates(q.get("model", ""), q.get("kind", ""), q.get("side") or None))
        elif u.path == "/api/has": self._run(api_has)
        elif u.path == "/api/skeleton": self._run(lambda: api_skeleton(q.get("model", "")))
        elif u.path == "/api/overrides": self._run(lambda: api_overrides(q.get("model", "")))
        elif u.path == "/api/subtree": self._run(lambda: api_subtree(q.get("model", ""), q.get("bone", "")))
        elif u.path == "/api/suggest": self._run(lambda: api_suggest(q.get("base", ""), q.get("bones", ""), q.get("donor", "")))
        elif u.path == "/api/attacks": self._run(lambda: api_attacks(q.get("model", ""), q.get("kind", "")))
        elif u.path == "/api/random": self._run(api_random)
        elif u.path == "/api/pieceinfo": self._run(lambda: api_pieceinfo(q.get("model", "")))
        elif u.path == "/api/colour": self._run(lambda: api_colour(q.get("model", "")))
        elif u.path == "/api/colourlive": self._run(lambda: api_colourlive(q.get("model", "")))
        elif u.path == "/api/partnames": self._run(lambda: api_partnames(q.get("model", "")))
        elif u.path == "/api/variations": self._run(lambda: api_variations(q.get("model", "")))
        elif u.path == "/api/favorites": self._run(lambda: {"favorites": read_json(FAV, [])})
        elif u.path == "/api/bosses": self._run(lambda: {"bosses": sorted(fb.read_bosses()),
                                                           "info": {k: {"stage": v.get("stage"), "balance": v.get("balance"), "authored": v.get("authored"), "modelFolder": v.get("modelFolder"), "theme": ft.describe(v)} for k, v in fb.read_bosses().items()}})
        elif u.path == "/api/themes": self._run(lambda: {"themes": ft.catalog()})
        elif u.path == "/api/stages": self._run(lambda: {"stages": fb.bb.stage_list()})
        elif u.path == "/api/gallery": self._run(lambda: api_gallery(q.get("kind", ""), q.get("base", ""), q.get("bones", ""), q.get("side") or None))
        elif u.path == "/api/partgeom": self._run(lambda: api_partgeom(q.get("model", ""), q.get("bones", "")))
        elif u.path == "/api/sheet": self._run_png(lambda: png_of_sheet(q.get("model", "")))
        elif u.path == "/api/partthumb": self._run_png(lambda: thumb_read(q.get("key", "")))
        elif u.path == "/api/ping": self._send(200, {"ok": True})
        else: self._send(404, {"error": "not found"})

    def do_POST(self):
        u = urlparse(self.path)
        try: body = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"{}")
        except ValueError: return self._send(400, {"ok": False, "error": "bad JSON"})
        if u.path == "/api/build": self._run(lambda: api_build(body))
        elif u.path == "/api/check": self._run(lambda: api_check(body))
        elif u.path == "/api/overrides": self._run(lambda: api_override_save(body))
        elif u.path == "/api/variations": self._run(lambda: api_variation_save(body))
        elif u.path == "/api/variations/delete": self._run(lambda: api_variation_delete(body))
        elif u.path == "/api/favorites": self._run(lambda: api_fav_save(body))
        elif u.path == "/api/favorites/delete": self._run(lambda: api_fav_delete(body))
        elif u.path == "/api/battle": self._run(lambda: api_battle(body))
        elif u.path == "/api/boss": self._run(lambda: api_boss(body))
        elif u.path == "/api/boss/tune": self._run(lambda: api_boss_tune(body))
        elif u.path == "/api/boss/theme": self._run(lambda: api_boss_theme(body))
        elif u.path == "/api/boss/delete": self._run(lambda: api_boss_delete(body))
        elif u.path == "/api/partthumb": self._run(lambda: thumb_save(body))
        else: self._send(404, {"error": "not found"})


def warm():
    """Fill the lasting cache in the background so the first Random click is fast."""
    try:
        import random
        t0 = time.time()
        api_random(random.Random(0))
        for k in GALLERY_KINDS:
            for sd in (SIDES if k in PAIRED else (None,)): piece_cards_raw(k, sd)
        role_cards_raw()
        print("warm-up done in %.1f s" % (time.time() - t0), file=sys.stderr, flush=True)
    except Exception:
        pass


if __name__ == "__main__":
    threading.Thread(target=warm, daemon=True).start()
    ThreadingHTTPServer(("127.0.0.1", PORT), H).serve_forever()
