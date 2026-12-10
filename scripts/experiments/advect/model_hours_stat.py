import sys,json; sys.path.insert(0,'/dev-server/scripts')
import numpy as np, _advect_interp as ai, _advect_local as al, _advect_variant as av, _ch_winds as cw
from datetime import datetime,timezone
BBOX={"min_lat":46.6,"max_lat":48.6,"min_lon":7.4,"max_lon":11.6}
d=np.load(sys.argv[1]); T=list(d["times"]); P=np.nan_to_num(d["p"])
wj=json.load(open(sys.argv[2])); W=cw.as_winds(wj,5,8) if "hours" in wj else wj
days={}
for i in range(len(T)-1):
    t=datetime.fromisoformat(T[i]+":00").replace(tzinfo=timezone.utc)
    p0,p1=np.flipud(P[i]).astype(float),np.flipud(P[i+1]).astype(float)
    if ((p0>=.1)|(p1>=.1)).mean()<0.02: continue
    disp=av.displacement(W,t,p0.shape,BBOX)
    if disp is None: continue
    g=ai.fit_motion(p0,p1,*disp); l=al.fit_motion_local(p0,p1,*disp)
    r=days.setdefault(T[i][:10],[0,0,0,[],[]]); r[0]+=1; r[1]+=g is not None; r[2]+=l is not None
    if l: r[3].append(l["moving"]); r[4].append(l["speed"])
    if "-v" in sys.argv: print(T[i],"global",("a=%.2f s=%.2f"%(g["alpha"],g["skill"])) if g else "-","| adaptiv",("Anteil %.0f%% Tempo %.2f Gewinn %.2f"%(100*l["moving"],l["speed"],l["skill"])) if l else "-")
for k,r in days.items(): print(k,"nasse Stunden %2d | global verlagert %2d | adaptiv %2d (Anteil Ø %.0f%%, Tempo Ø %.2f)"%(r[0],r[1],r[2],100*np.mean(r[3]) if r[3] else 0,np.mean(r[4]) if r[4] else 0))
