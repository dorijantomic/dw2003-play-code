import sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fuse, numpy as np
for f in sys.argv[1:]:
    a = fuse.analyse(fuse.load_model(f))
    print("==", f, "n", a.n, "H %.0f" % a.H, "head", a.head, "par", a.par)
    for k in fuse.KINDS:
        for u in a.units[k]: print(" ", k, u["chains"], "y %.2f" % (-u["y"]/a.H))
    for i in range(a.n):
        c = a.cen[i]
        print("   b%-2d par %-3d kids %-14s nv %-4d cen(H) %s  org(H) y %.2f" % (i, a.par[i], a.kids[i], len(a.V[i]), "None" if c is None else "x%.2f y%.2f z%.2f" % (c[0]/a.H, -c[1]/a.H, c[2]/a.H), -a.T[i][1]/a.H))
