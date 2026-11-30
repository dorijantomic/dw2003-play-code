"""body_roles.py - ONE corrected view of ~/dw3-knowledge/bodies.json for the fusion code (B094).

bodies.json is measured in k12_lib.rest_pose(frame=0), not in the game rest pose (first entry of timeline[0]); on 18 models that swaps the
arm chains with the leg chains (Agumon: "legs" = bones 3-8, which are the arms in the game; "arms" = bones 10-17, the legs). This module
decides, per model, by the GAME rest pose which limb chains stand on the floor, and returns the bodies.json records with the arm and leg chain
names (armL <-> legL, armR2 <-> legR2 ...), their role words and the limbs counts swapped when the data is swapped. Everything else in a record is
left alone. bodies.json itself is never changed (animation work reads it as it is).

The rule (measured in body heights, y from the top of the model at the game rest pose, mesh of each limb chain plus what hangs on its last bone):
  swap when every arm chain reaches lower than every leg chain by more than 2 percent of the body height AND the lowest arm chain tip is within
  3 percent of the model floor (the arms are what stands on the ground). Models with only arm or only leg chains, quadrupeds whose four limbs
  all reach the floor, and mixed or unclear ones (no chain reaches the floor, or the groups overlap) are left as bodies.json has them.
Hand-marked pieces (part_overrides.json) are not touched here: the readers apply them over these roles.

  models()          {model id: record} the corrected records of all models
  record(id)        the corrected record of one model (None when bodies.json does not know it)
  decisions()       {model id: {swap, arm:[min,max], leg:[min,max], why}} for every model that has both arm and leg chains
  is_swapped(id)
Cached in memory and in $DW3_FUSION_DIR/body_roles.json (renewed when bodies.json or RULE_VERSION changes).

B098 - wrong role WORDS (a second layer, after the arm/leg swap): bodies.json gives some bones a word that the tree and the game rest pose contradict, and the
gallery chips, the colour names and suggest_bones all read that word. Four rules, each measured, applied to the swapped record:
  arm    a chain of 1-4 horn/mane/cape/shell/ornament/tentacle/weapon bones that starts on a body bone and ends in a hand bone (one hand, or a pincer of hands all
         on one side) lying at least ARM_SIDE of the body height off the middle IS an arm. Its bones become shoulder/upper-arm/forearm and join the chain
         armL/armR (by the side of the hand). A chain with an arm word already in it (a shell above a real arm) is left alone.
  neck   a neck bone with the hips, a thigh, a shoulder or an upper arm below it is the top of the spine: hub.
  claw   a foot/toe bone whose nearest limb bone above is an arm bone is a claw or finger of that arm: ornament (bodies.json's word for claws).
  drop   a horn set whose tip hangs lower than its root by more than HORN_DROP of the body height is no horn (a flipper): ornament.
  head    (B099) bodies.json's own head site (eyes, mouth) lies on a bone it calls body, the model has no head or jaw word, only small parts (horn, mane, cape,
          shell, ornament, tentacle, weapon) hang on that bone, its mesh top is within HEAD_TOP of the model top, its centre within HEAD_MID of the middle and it holds
          at most HEAD_SHARE of the mesh: that bone is the head. The gallery's head/arms/legs cards come from the unit finder (fuse.py): where such a card still looks
          wrong, the finder took another bone set and the words of the real chains are right; they are not changed here.
  corrections()   {model: [{bone, old, new, rule, why}]} what these rules changed (the same log as decisions() is for the swap).
Hand-marked pieces (part_overrides.json) still win in the readers.
"""
import os, sys, json, copy, importlib

BODIES = os.path.expanduser("~/dw3-knowledge/bodies.json")      # knowledge repo, not copied here
CACHE = (os.environ.get("DW3_FUSION_DIR") or os.path.expanduser("~/dw3-fusion")) + "/body_roles.json"
RULE_VERSION = 5
ARM_SIDE = 0.1         # the hand that ends a hidden arm chain lies at least this share of the body height off the middle
HEAD_TOP = 0.3         # B099: the head the model measured sits with its mesh top this close to the top of the model (body heights)
HEAD_MID = 0.08        # and its mesh centre this close to the middle
HEAD_SHARE = 0.5       # and it is not more than this share of all the mesh (then it is the whole body)
HORN_DROP = 0.15       # a horn set whose tip is lower than its root by more than this share of the body height is no horn
HIDDEN_ARM_WORDS = {"horn", "mane", "cape", "shell", "ornament", "tentacle", "weapon"}      # the words a hidden arm chain carries
ARM_WORDS = {"shoulder", "upper-arm", "forearm", "hand"}
LEG_WORDS = {"thigh", "shin", "foot", "toe"}
ARM_NAMES = {1: ["upper-arm"], 2: ["upper-arm", "forearm"], 3: ["shoulder", "upper-arm", "forearm"], 4: ["shoulder", "upper-arm", "forearm", "forearm"]}
NOT_BELOW_ARM = LEG_WORDS | ARM_WORDS | {"wing-root", "wing-seg", "wing-tip", "tail-base", "tail-seg", "tail-tip"}      # a hidden arm chain does not start on these
STRUCTURE_WORDS = ARM_WORDS | LEG_WORDS | {"head", "jaw", "neck", "torso", "hips", "body", "hub", "root", "wing-root", "wing-seg", "wing-tip", "tail-base", "tail-seg", "tail-tip"}
MARGIN = 0.02          # arm chains must reach lower than leg chains by more than this share of the body height
FLOOR_BAND = 0.03      # and the lowest arm chain tip is this close to the model floor

LEG_FOR_ARM = {"shoulder": "thigh", "upper-arm": "thigh", "forearm": "shin", "hand": "foot"}      # role word of the other limb
ARM_FOR_LEG = {"thigh": "upper-arm", "shin": "forearm", "foot": "hand", "toe": "hand"}

_MEM = {"stamp": None, "raw": {}, "models": {}, "dec": {}, "fix": {}}


def _stamp():
    try: st = os.stat(BODIES)
    except OSError: return None
    return [st.st_mtime_ns, st.st_size, RULE_VERSION]


def _fuse():
    """the fuse module (already imported by the caller, also when fuse.py runs as a script), else imported here"""
    m = sys.modules.get("fuse")
    if m is not None and hasattr(m, "analyse"): return m
    main = sys.modules.get("__main__")
    if main is not None and hasattr(main, "analyse") and hasattr(main, "load_model"): return main
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    return importlib.import_module("fuse")


def _limb_chains(rec, prefix):
    return {k: [int(b) for b in (v if isinstance(v, list) else [v])] for k, v in (rec.get("chains") or {}).items() if k.startswith(prefix)}


def measure(model_id, rec):
    """the decision of one model from the game rest pose: {swap, arm, leg, why}; arm / leg = [lowest, highest] reach of the chains in body heights from the top"""
    arms, legs = _limb_chains(rec, "arm"), _limb_chains(rec, "leg")
    if not arms or not legs: return dict(swap=False, why="no arm chains or no leg chains in bodies.json")
    fz = _fuse()
    try: a = fz.analyse(fz.load_model(model_id), units=False)
    except Exception as e: return dict(swap=False, why="model not measurable (%s): left as bodies.json has it" % type(e).__name__)

    def reach(c):
        c = [b for b in c if 0 <= b < a.n]
        if not c: return None
        bs = set(c) | set(fz.expand_subtree(a.par, c[-1]))      # the chain and what hangs on its last bone (fingers, toes, a held weapon)
        vs = [a.V[b] for b in bs if len(a.V[b])]
        if not vs: return None
        return (float(max(v[:, 1].max() for v in vs)) - a.top) / a.H
    ar = [x for x in map(reach, arms.values()) if x is not None]
    lg = [x for x in map(reach, legs.values()) if x is not None]
    if not ar or not lg: return dict(swap=False, why="a limb group has no mesh: left as bodies.json has it")
    floor = (a.floor - a.top) / a.H
    d = dict(arm=[round(min(ar), 4), round(max(ar), 4)], leg=[round(min(lg), 4), round(max(lg), 4)])
    if min(ar) - max(lg) > MARGIN and floor - max(ar) < FLOOR_BAND:
        return dict(d, swap=True, why="in the game rest pose the arm chains stand on the floor (reach %.2f-%.2f of %.2f) and the leg chains hang higher (%.2f-%.2f)" % (min(ar), max(ar), floor, min(lg), max(lg)))
    return dict(d, swap=False, why="the arm and leg chains are not clearly the other way round (arm reach %.2f-%.2f, leg %.2f-%.2f, floor %.2f): left as bodies.json has it" % (min(ar), max(ar), min(lg), max(lg), floor))


def _swap_name(name):
    return "leg" + name[3:] if name.startswith("arm") else "arm" + name[3:] if name.startswith("leg") else name


def swap_record(rec):
    """a copy of a bodies.json record with the arm and leg chains exchanged: chain names, the chain name and the role word of their bones, joints, limbs counts"""
    r = copy.deepcopy(rec)
    r["chains"] = {_swap_name(k): v for k, v in (rec.get("chains") or {}).items()}
    for b in r.get("boneList", []):
        c = b.get("c") or ""
        if c.startswith("arm"): b["r"] = LEG_FOR_ARM.get(b.get("r"), b.get("r"))
        elif c.startswith("leg"): b["r"] = ARM_FOR_LEG.get(b.get("r"), b.get("r"))
        else: continue
        b["c"] = _swap_name(c)
    if rec.get("joints"): r["joints"] = {_swap_name(k): v for k, v in rec["joints"].items()}
    lm = r.get("limbs")
    if isinstance(lm, dict) and "arms" in lm and "legs" in lm: lm["arms"], lm["legs"] = lm["legs"], lm["arms"]
    r["rolesFixed"] = "arms and legs exchanged (body_roles.py, game rest pose)"
    return r


def find_fixes(model_id, rec):
    """B098: the word corrections of one (already swapped) record: [{bone, old, new, rule, why, chain?, chain_bones?}], in the order they were decided (a later rule sees the words the earlier ones gave)"""
    bl = {int(b["i"]): b for b in rec.get("boneList", [])}
    par = {i: int(b["p"]) for i, b in bl.items()}
    kids = {i: [j for j, p in par.items() if p == i] for i in bl}
    role = {i: b["r"] for i, b in bl.items()}
    out = []

    def below(i):
        todo, got = list(kids[i]), []
        while todo:
            x = todo.pop(); got.append(x); todo += kids[x]
        return got

    def put(i, new, rule, why, **kw):
        out.append(dict(bone=i, old=role[i], new=new, rule=rule, why=why, **kw)); role[i] = new

    fz = _fuse()
    try: a = fz.analyse(fz.load_model(model_id), units=False)
    except Exception: a = None
    # arm: a hidden chain that ends in a hand
    if a is not None:
        taken = set()
        for h in sorted(i for i in bl if role[i] == "hand"):
            up = par[h]
            if up in taken or up < 0 or role.get(up) not in HIDDEN_ARM_WORDS: continue
            path = []
            while up >= 0 and role[up] in HIDDEN_ARM_WORDS and len(path) <= 4: path.insert(0, up); up = par[up]
            if not 1 <= len(path) <= 4 or role.get(up, "root") in NOT_BELOW_ARM: continue
            hands = [x for x in below(path[0]) if role[x] == "hand"]
            if any(role[x] not in HIDDEN_ARM_WORDS and role[x] not in ("foot", "toe") for x in below(path[0]) if x not in hands): continue      # something else hangs from it: not a lone arm
            if any(par[x] != path[-1] for x in hands): continue                                  # the hands are the pincer of the chain's last bone
            xs = [float(a.T[x][0]) / a.H for x in hands if x < a.n]
            if len(xs) != len(hands) or not (all(x <= -ARM_SIDE for x in xs) or all(x >= ARM_SIDE for x in xs)): continue
            left = xs[0] < 0
            want = "armL" if left else "armR"
            have = next((k for k, v in (rec.get("chains") or {}).items() if any(x in v for x in hands)), None)
            name = have if have and have.startswith("arm") else want
            if name in (rec.get("chains") or {}) and name != have:
                n = 2
                while name + str(n) in rec["chains"]: n += 1
                name = name + str(n)
            cb = path + hands if have is None or not have.startswith("arm") else path + [x for x in rec["chains"][have] if x not in path]
            words = ARM_NAMES[len(path)]
            for p, w in zip(path, words):
                put(p, w, "arm", "bones %s lead to the hand %s, %.2f of the body height off the middle" % (path, hands, abs(xs[0])), chain=name, chain_bones=cb)
            taken |= set(path)
    # neck: the top of the spine
    for i in sorted(bl):
        if role[i] == "neck" and any(role[x] in ("hips", "thigh", "shoulder", "upper-arm") for x in below(i)):
            put(i, "hub", "neck", "the hips, a leg or an arm hangs below this neck bone: it is the top of the spine")
    # claw: a leg word on an arm
    for i in sorted(bl):
        if role[i] not in ("foot", "toe"): continue
        up = par[i]
        while up >= 0 and role[up] not in STRUCTURE_WORDS: up = par[up]
        if up >= 0 and role[up] in ARM_WORDS: put(i, "ornament", "claw", "its nearest limb bone above is the arm bone %d (%s)" % (up, role[up]))
    # drop: a horn set that hangs far below its root
    if a is not None:
        for i in sorted(bl):
            if role[i] != "horn" or role.get(par[i]) == "horn" or i >= a.n: continue
            comp, todo = [], [i]
            while todo:
                x = todo.pop(0); comp.append(x); todo += [y for y in kids[x] if role[y] == "horn"]
            vs = [a.V[c] for c in comp if c < a.n and len(a.V[c])]
            if not vs: continue
            P = np_concat(vs); o = a.T[i]
            far = P[int(((P - o) ** 2).sum(1).argmax())]
            dy = float(far[1] - o[1]) / a.H
            if dy > HORN_DROP:
                for c in comp: put(c, "ornament", "drop", "the tip of this horn hangs %.2f of the body height below its root" % dy)
    # head: bodies.json measured a head site (eyes and mouth) on a bone it calls "body"
    site = ((rec.get("sites") or {}).get("head") or {}).get("bone")
    if a is not None and isinstance(site, int) and site in bl and role[site] == "body" and site < a.n and not any(r in ("head", "jaw") for r in role.values()):
        sub = below(site)
        if all(role[x] in HIDDEN_ARM_WORDS for x in sub):
            vs = [a.V[x] for x in [site] + sub if x < a.n and len(a.V[x])]
            tot = sum(len(v) for v in a.V)
            if vs and tot:
                P = np_concat(vs); share = len(P) / tot
                top = float(P[:, 1].min() - a.top) / a.H; mid = float(P[:, 0].mean()) / a.H
                if share <= HEAD_SHARE and top <= HEAD_TOP and abs(mid) <= HEAD_MID:
                    put(site, "head", "head", "bodies.json measured the head (eyes, mouth) on this bone; only small parts hang on it, its mesh top is %.2f of the body height from the top of the model, %.2f off the middle, %.0f percent of all the mesh" % (top, mid, 100 * share))
    return out


def np_concat(vs):
    return _fuse().np.concatenate([_fuse().np.asarray(v, float).reshape(-1, 3) for v in vs])


def apply_fixes(rec, fixes):
    """a copy of the record with the corrections applied (words, chain names, chain lists)"""
    if not fixes: return rec
    r = copy.deepcopy(rec)
    bl = {int(b["i"]): b for b in r.get("boneList", [])}
    for f in fixes:
        b = bl[f["bone"]]; b["r"] = f["new"]
        if f.get("chain"):
            b["c"] = f["chain"]
            ch = r.setdefault("chains", {})
            for k in list(ch):
                if k != f["chain"]: ch[k] = [x for x in ch[k] if x not in f["chain_bones"]]
            ch[f["chain"]] = list(f["chain_bones"])
            for k, x in enumerate(f["chain_bones"]):
                if int(x) in bl and bl[int(x)]["r"] in ARM_WORDS: bl[int(x)]["c"] = f["chain"]; bl[int(x)]["k"] = k
    r["rolesCorrected"] = "%d role words corrected (body_roles.py B098)" % len(fixes)
    return r


def _load():
    st = _stamp()
    if st == _MEM["stamp"] and st is not None: return
    try:
        with open(BODIES) as fh: raw = json.load(fh).get("models", {})
    except (OSError, ValueError): raw = {}
    both = {m: r for m, r in raw.items() if _limb_chains(r, "arm") and _limb_chains(r, "leg")}
    dec = fix = None
    try:
        with open(CACHE) as fh: c = json.load(fh)
        if c.get("stamp") == st and isinstance(c.get("decisions"), dict) and all(m in c["decisions"] for m in both): dec = c["decisions"]
        if dec is not None and isinstance(c.get("corrections"), dict) and all(m in c["corrections"] for m in raw): fix = c["corrections"]
    except (OSError, ValueError): dec = fix = None
    if dec is None: dec = {m: measure(m, r) for m, r in both.items()}
    swapped = {m: (swap_record(r) if (dec.get(m) or {}).get("swap") else r) for m, r in raw.items()}
    if fix is None: fix = {m: find_fixes(m, r) for m, r in swapped.items()}      # B098: the word corrections, decided on the swapped record
    if _cache_differs(st, dec, fix):
        try:
            tmp = CACHE + ".tmp%d" % os.getpid()
            with open(tmp, "w") as fh: json.dump(dict(stamp=st, decisions=dec, corrections=fix), fh, indent=1)
            os.replace(tmp, CACHE)
        except OSError: pass
    _MEM.update(stamp=st, raw=raw, dec=dec, fix=fix, models={m: apply_fixes(r, fix.get(m)) for m, r in swapped.items()})


def _cache_differs(st, dec, fix):
    """True when the cache file does not hold exactly these decisions and corrections"""
    try:
        with open(CACHE) as fh: c = json.load(fh)
        return not (c.get("stamp") == st and c.get("decisions") == dec and c.get("corrections") == fix)
    except (OSError, ValueError): return True


def models(): _load(); return _MEM["models"]
def record(model_id): _load(); return _MEM["models"].get(model_id)
def decisions(): _load(); return _MEM["dec"]
def corrections(): _load(); return {m: f for m, f in _MEM["fix"].items() if f}
def is_swapped(model_id): _load(); return bool((_MEM["dec"].get(model_id) or {}).get("swap"))
