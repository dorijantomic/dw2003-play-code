# Build m990fus1: Greymon body, arms (bones 4-9) replaced by Kabuterimon top pair (bones 13-18).
import json, math, copy, sys, os
import numpy as np
from PIL import Image
sys.path.insert(0, os.path.dirname(__file__))
from fk import *

OUT = (os.environ.get("DW3_FUSION_DIR") or os.path.expanduser("~/dw3-fusion")) + "/m990fus1"
G = load("m005grey"); K = load("m019kabu")
GE = [(4,5,6),(7,8,9)]            # Greymon arm chains (L, R)
KE = [(13,14,15),(16,17,18)]      # Kabuterimon top arm chains (L, R)
REST = 10
TEX = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "web", "assets", "battle", "textures", "%s.png"))
V_OFF = 128                       # Kabuterimon UV v offset in the shared 256x256 sheet

def cdv(b): return np.array(b["anim"]["ch1"][0][:3], float)
def mean_v(b): return np.array(b["verts"], float).mean(0)
def unit(v): return v / np.linalg.norm(v)
def arc(a, b):
    a, b = unit(a), unit(b); c = float(a @ b)
    if c > 1 - 1e-12: return np.eye(3)
    if c < -1 + 1e-9:
        ax = unit(np.cross(a, [1,0,0]) if abs(a[0]) < .9 else np.cross(a, [0,1,0]))
        return rot_axis(ax, math.pi)
    ax = np.cross(a, b); s = np.linalg.norm(ax); ax /= s
    return rot_axis(ax, math.atan2(s, c))
def rot_axis(ax, ang):
    x,y,z = ax; c,s = math.cos(ang), math.sin(ang); C = 1-c
    return np.array([[c+x*x*C, x*y*C-z*s, x*z*C+y*s],[y*x*C+z*s, c+y*y*C, y*z*C-x*s],[z*x*C-y*s, z*y*C+x*s, c+z*z*C]])
def euler(M):
    y = math.asin(max(-1,min(1,-M[2,0])))
    return np.array([math.atan2(M[2,1],M[2,2]), y, math.atan2(M[1,0],M[0,0])]), abs(math.cos(y))
def twist_angle(S, d):
    # S is a rotation about axis d; return signed angle
    ang = math.acos(max(-1,min(1,(np.trace(S)-1)/2)))
    v = np.array([S[2,1]-S[1,2], S[0,2]-S[2,0], S[1,0]-S[0,1]])
    return ang if float(v @ d) >= 0 else -ang

Rk, Tk = pose(K, REST)
FR = list(range(0, G["total_frames"]))   # every integer frame 0..1389
Rg_all = {}
for f in FR + [REST]:
    Rg_all[f] = pose(G, f)[0]

# arm length ratio: shoulder -> elbow -> wrist -> hand centre, path length along bone offsets
def reach(M, ch):
    a,b,c = ch
    return np.linalg.norm(cdv(M["bones"][b])) + np.linalg.norm(cdv(M["bones"][c])) + np.linalg.norm(mean_v(M["bones"][c]))
LG = reach(G, GE[0]); LK = reach(K, KE[0]); LG2 = reach(G, GE[1]); LK2 = reach(K, KE[1])
S = LG / LK
print("reach Greymon L/R", LG, LG2, "Kabu L/R", LK, LK2, "scale", S)

new = copy.deepcopy(G)
new["folder"] = "m990fus1"
stats = {"min_cosy": 9, "maxdirerr": 0}
for side in (0,1):
    ge, ke = GE[side], KE[side]
    # world rotations per frame for the graft, matrix frame
    Rn = {k: {} for k in ke}
    d_rest_k = [Rk[ke[0]] @ cdv(K["bones"][ke[1]]), Rk[ke[1]] @ cdv(K["bones"][ke[2]]), Rk[ke[2]] @ mean_v(K["bones"][ke[2]])]
    locals_ = [[], [], []]
    prev = [None]*3
    for f in FR:
        Rg = Rg_all[f]; Rg10 = Rg_all[REST]
        gd = [Rg[ge[0]] @ cdv(G["bones"][ge[1]]), Rg[ge[1]] @ cdv(G["bones"][ge[2]]), Rg[ge[2]] @ mean_v(G["bones"][ge[2]])]
        gd10 = [Rg10[ge[0]] @ cdv(G["bones"][ge[1]]), Rg10[ge[1]] @ cdv(G["bones"][ge[2]]), Rg10[ge[2]] @ mean_v(G["bones"][ge[2]])]
        Rw = []
        for j in range(3):
            Qg = arc(gd10[j], gd[j]); Sg = Rg[ge[j]] @ (Qg @ Rg10[ge[j]]).T
            th = twist_angle(Sg, unit(gd[j]))
            Q = arc(d_rest_k[j], gd[j])
            Rw.append(rot_axis(unit(gd[j]), th) @ Q @ Rk[ke[j]])
        parents = [Rg[0], Rw[0], Rw[1]]
        for j in range(3):
            L = parents[j].T @ Rw[j]
            e, cy = euler(L); stats["min_cosy"] = min(stats["min_cosy"], cy)
            e = e * 4096 / (2*math.pi)
            if prev[j] is not None:
                e = e + np.round((prev[j] - e) / 4096) * 4096
            prev[j] = e
            locals_[j].append([int(round(x)) for x in e] + [f])
    for j in range(3):
        gb = G["bones"][ge[j]]; kb = K["bones"][ke[j]]
        b = {"parent_slot": gb["parent_slot"], "verts": [[int(round(c*S)) for c in v] for v in kb["verts"]],
             "faces": [fc[:3] + [x + (V_OFF if (i % 2 == 1) else 0) for i, x in enumerate(fc[3:])] for fc in kb["faces"]],
             "normals": copy.deepcopy(kb["normals"]), "anim_bin": gb["anim_bin"], "mesh_bin": gb["mesh_bin"]}
        c1 = cdv(G["bones"][ge[0]]) if j == 0 else cdv(kb) * S
        c1 = [int(round(x)) for x in c1]
        b["anim"] = {"ch1": [c1 + [0], c1 + [30000]],
                     "ch2": locals_[j] + [locals_[j][-1][:3] + [30000]],
                     "ch3": [[4096,4096,4096,0],[4096,4096,4096,30000]]}
        new["bones"][ge[j]] = b
# UV check
us = [x for b in new["bones"] for fc in b["faces"] for x in fc[3::2]]; vs = [x for b in new["bones"] for fc in b["faces"] for x in fc[4::2]]
print("UV range", min(us), max(us), min(vs), max(vs), stats)
os.makedirs(OUT, exist_ok=True)
json.dump(new, open(OUT + "/anim.json", "w"), separators=(",", ":"))
# texture: top 128 rows of each (all faces use v<=86), Greymon on top, Kabuterimon below
gi = Image.open(TEX % "m005grey").convert("RGBA"); ki = Image.open(TEX % "m019kabu").convert("RGBA")
sheet = Image.new("RGBA", (256, 256), (0,0,0,0))
sheet.paste(gi.crop((0,0,256,128)), (0,0)); sheet.paste(ki.crop((0,0,256,128)), (0,128))
sheet.save(OUT + "/texture.png")
json.dump({"scale": S, "reach": [LG, LK, LG2, LK2]}, open(OUT + "/build_info.json", "w"))
