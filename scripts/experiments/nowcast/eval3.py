import sys, json, numpy as np
from datetime import timedelta, datetime
import eval2
from evalnc import *
def run(a,b,tag):
    sy,sx=ir._win_slice(); regs={"karte":(slice(None),slice(None)),"ost":(sy,sx)}; rows=[]; t=a
    while t<=b:
        r=eval2.variants2(t,"none")
        if r:
            cur=rad(t); wide=rad(t,True); p15=rad(t-timedelta(minutes=15)); m=r["motion"]
            dx,dy=shift_px(m,1.0); u=np.full((H,W),dx,np.float32); v=np.full((H,W),dy,np.float32)
            rate=None
            if m.get("quality",0)>0:
                sx15,sy15=shift_px(m,15); rate=observed_tendency(p15,cur,15,sx15,sy15,m["quality"])
            for l,d in r["leads"].items():
                d["pers"]=cur; d["adv"]=advect_with_inflow(cur,wide,u,v,l,PAD); d["cur"]=advect_with_inflow(evolve_intensity(cur,rate,l),wide,u,v,l,PAD)
                for k,p in d.items():
                    if k=="obs": continue
                    for rn,sl in regs.items():
                        s=scores(p,d["obs"],sl); s.update(t=t.isoformat(),lead=l,var=k,reg=rn,kmh=m["kmh"],q=m.get("quality",0),rate=False,s=r["s"]); rows.append(s)
        t+=timedelta(minutes=30)
    json.dump(rows,open(f"rows3_{tag}.json","w")); print(tag,len(rows))
run(datetime(2026,11,26,3,tzinfo=UTC),datetime(2026,11,26,15,30,tzinfo=UTC),"bise")
run(datetime(2026,11,29,18,tzinfo=UTC),datetime(2026,11,30,6,30,tzinfo=UTC),"west")
