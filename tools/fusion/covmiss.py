import sys, json
res = json.load(open(sys.argv[1])); kinds = sys.argv[2:] or ["arms","legs","wings","tail"]
real = {f: r for f, r in res.items() if int(f[1:4]) < 800 and "error" not in r}
for kind in kinds:
    print("==", kind)
    for f, rec in real.items():
        ss = rec[kind]
        nf = [s for s, v in ss.items() if not v["found"]]
        if kind in ("arms", "legs", "wings"):
            if nf and any(v["oracle"] for v in ss.values()):
                print(f, "NOTFOUND", nf, "orc", {s: v["oracle"] for s, v in ss.items()}, "fnd", {s: v["found"] for s, v in ss.items()})
        elif nf and any(v["oracle"] for v in ss.values()): print(f, "NOTFOUND orc", {s: v["oracle"] for s, v in ss.items()})
