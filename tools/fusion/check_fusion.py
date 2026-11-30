import json, os, math, sys, numpy as np
from fk import *
# One-off analysis of a built fusion against Greymon (arms 4-9): python3 check_fusion.py <fusion id or folder>
if len(sys.argv) < 2: raise SystemExit("usage: python3 check_fusion.py <fusion id or path to its folder>")
_spec = sys.argv[1]
_p = _spec if os.path.isdir(_spec) else (os.environ.get("DW3_FUSION_DIR") or os.path.expanduser("~/dw3-fusion")) + "/" + _spec
N = json.load(open(_p + "/anim.json"))
G = load("m005grey")
def pm(m): return m
GE=[(4,5,6),(7,8,9)]
def dirs(m, f, ch):
    R,T = pose(m,f)
    a,b,c = ch
    return [unit(R[a]@np.array(m["bones"][b]["anim"]["ch1"][0][:3],float)), unit(R[b]@np.array(m["bones"][c]["anim"]["ch1"][0][:3],float)), unit(R[c]@np.array(m["bones"][c]["verts"],float).mean(0))], R, T
def unit(v): return v/np.linalg.norm(v)
def ang(a,b): return math.degrees(math.acos(max(-1,min(1,float(a@b)))))
tab_frames=set()
for t in G["timeline"]:
    for e in t["table"]:
        v=e["value"]
        if v<0x8000: tab_frames.add(v)
        elif v not in (0x8000,0xffff):
            if e["loop_target"]!=0xffff: tab_frames.add(e["loop_target"])
            if e["aux"] not in (None,65535): tab_frames.add(e["aux"])
print("table frames", len(tab_frames))
for name, frames in (("table frames", sorted(tab_frames)), ("half frames", [x+0.5 for x in range(0,1389)])):
  for side in (0,1):
    errs=[[],[],[]]
    for f in frames:
        dn,_,_ = dirs(N,f,GE[side]); dg,_,_ = dirs(G,f,GE[side])
        for j in range(3): errs[j].append(ang(dn[j],dg[j]))
    print(name,"side",side,"max/mean/p99 deg per segment (upper,fore,hand):",[(round(max(e),2),round(float(np.mean(e)),3),round(float(np.percentile(e,99)),2)) for e in errs])
# shoulder gap, body heights (Greymon height 2683)
mx=0
for f in sorted(tab_frames):
    Rn,Tn=pose(N,f); Rg,Tg=pose(G,f)
    for a in (4,7): mx=max(mx,np.linalg.norm(Tn[a]-Tg[a]))
print("max shoulder gap units",mx,"body heights",mx/2683)
# floor
def lowest(m,frame,bones=None):
    R,T=pose(m,frame); y=-1e9
    for i,b in enumerate(m["bones"]):
        if bones is not None and i not in bones: continue
        for v in b["verts"]: y=max(y,vis(R[i],T[i],v)[1])
    return y
print("idle frame10 lowest vertex y (down+): new foot bones",lowest(N,10,{13,14,20,21}),"Greymon foot bones",lowest(G,10,{13,14,20,21}),"new all",lowest(N,10),"Greymon all",lowest(G,10))
mxn=max(lowest(N,f) for f in sorted(tab_frames)); mxg=max(lowest(G,f) for f in sorted(tab_frames))
print("lowest vertex over all table frames: new",mxn,"Greymon",mxg)
arm=set(range(4,10)); print("arms only lowest over table frames: new", max(lowest(N,f,arm) for f in sorted(tab_frames)), "Greymon", max(lowest(G,f,arm) for f in sorted(tab_frames)))
# keying: every bone, ch1 and ch2, in every table
for bi in range(22):
    b=N["bones"][bi]["anim"]
    k1={k[3] for k in b["ch1"]};k2={k[3] for k in b["ch2"]}
    miss=0
    for ti,t in enumerate(N["timeline"]):
        fr=[e["value"] for e in t["table"] if e["value"]<0x8000]
        if fr and not any(min(fr)<=k<=max(fr) for k in k2): miss+=1
    ex=sum(1 for f in tab_frames if f not in k2)
    print(bi,"ch1 keys",len(k1),"ch2 keys",len(k2),"tables with no ch2 key inside their frame span",miss,"table frames lacking exact ch2 key",ex)
