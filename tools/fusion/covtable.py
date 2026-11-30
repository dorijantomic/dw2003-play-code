import json, sys
def tab(path):
    d = json.load(open(path)); real = {f: r for f, r in d.items() if int(f[1:4]) < 800 and "error" not in r}
    out = {}
    for kind in ("arms", "legs", "wings", "tail", "head"):
        both = one = torso_both = torso_one = 0
        for f, r in real.items():
            ss = r[kind]; fo = [v for v in ss.values() if v["found"]]; gr = [v for v in fo if not v["limits"]]
            n = len(ss)
            if len(fo) == n: both += 1
            if fo: one += 1
            if len(gr) == n: torso_both += 1
            if gr: torso_one += 1
        out[kind] = (both, one, torso_both, torso_one)
    return len(real), out
nb, b = tab(sys.argv[1]); na, a = tab(sys.argv[2])
print("models", nb, na)
print("%-6s %s" % ("kind", "donor(both sides/any side)  torso(both sides/any side)   before -> after"))
for k in b: print("%-6s donor %3d/%3d -> %3d/%3d   torso %3d/%3d -> %3d/%3d" % (k, b[k][0], b[k][1], a[k][0], a[k][1], b[k][2], b[k][3], a[k][2], a[k][3]))
