import os, json, math, numpy as np
_GAME = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
_M = os.path.join(_GAME, "web", "assets", "battle", "models", "%s", "anim.json")
def load(f): return json.load(open(_M % f))
def ps1(ax,ay,az):
    s=2*math.pi/4096
    cx,sx=math.cos(ax*s),math.sin(ax*s);cy,sy=math.cos(ay*s),math.sin(ay*s);cz,sz=math.cos(az*s),math.sin(az*s)
    # rows as in column-major arrays: Rz=[cx,sx,0,-sx,cx,0,0,0,1] column-major => matrix rows
    Rz=np.array([[cx,-sx,0],[sx,cx,0],[0,0,1]])
    Ry=np.array([[cy,0,sy],[0,1,0],[-sy,0,cy]])
    Rx=np.array([[1,0,0],[0,cz,-sz],[0,sz,cz]])
    return Rz@Ry@Rx
def interp(ch,fr):
    lo=hi=ch[0]
    for k in ch:
        if k[3]==30000: break
        if k[3]<=fr: lo=k
        else: hi=k;break
    if lo is hi or hi[3]==30000 or hi[3]<=lo[3]: return np.array(lo[:3],float)
    t=(fr-lo[3])/(hi[3]-lo[3]); return np.array(lo[:3],float)+t*(np.array(hi[:3],float)-np.array(lo[:3],float))
def pose(m,fr):
    # returns per-bone (R,T) in matrix frame; mesh vertex visual = F*(R v)+... see posed
    n=len(m["bones"]);R=[None]*n;T=[None]*n
    for i,b in enumerate(m["bones"]):
        p=b["parent_slot"]-1
        c2=interp(b["anim"]["ch2"],fr);lr=ps1(c2[2],c2[1],c2[0]) # args (ax,ay,az)=(c2[2],c2[1],c2[0])
        c1=interp(b["anim"]["ch1"],fr)
        if p<0: R[i]=lr;T[i]=np.array([-c1[0],c1[1],-c1[2]])
        else:
            R[i]=R[p]@lr; r=R[p]@c1
            T[i]=np.array([T[p][0]-r[0],T[p][1]+r[1],T[p][2]-r[2]])
    return R,T
def vis(R,T,v):
    w=R@np.array(v,float)
    return np.array([-w[0]+T[0],w[1]+T[1],-w[2]+T[2]])
def rest_frame(m):
    t=m["timeline"][0]["table"][0]; return t["value"],t
