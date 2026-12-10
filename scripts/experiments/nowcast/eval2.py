"""Zusatzvarianten: gemessene Standfestigkeit (Rückblick 30 min) + halbe ICON-D2-Tendenz."""
import sys, json, numpy as np
from datetime import timedelta, datetime
import evalnc as e
from evalnc import *
def variants2(t0, model="d2"):
    cur=rad(t0); wide=rad(t0,True)
    if cur is None: return None
    p15=rad(t0-timedelta(minutes=15)); p30=rad(t0-timedelta(minutes=30)); w30=rad(t0-timedelta(minutes=30),True)
    if p15 is None or p30 is None: return None
    motion=ir.estimate_motion(p15,cur,15) or {"dirFromDeg":270.0,"kmh":0.0,"quality":0.0}
    dx,dy=shift_px(motion,1.0); u=np.full((H,W),dx,np.float32); v=np.full((H,W),dy,np.float32)
    # Rückblick: welcher Anteil des Vektors hätte die letzten 30 min am besten erklärt?
    errs={}
    for s in (0,0.25,0.5,0.75,1.0):
        h=advect_with_inflow(p30,w30,u*s,v*s,30,PAD); errs[s]=float(np.abs(h-cur).mean())
    sbest=min(errs,key=errs.get)
    # Ortsfester Anteil: was an Ort und Stelle über 30 min mindestens blieb
    stat=np.minimum(np.minimum(cur,p15),p30)
    statw=np.minimum(np.minimum(wide,rad(t0-timedelta(minutes=15),True)),w30)
    mov=cur-stat; movw=wide-statw
    run=run_for(t0,2); m0=model_at(model,run,t0); out={}
    for l in LEADS:
        obs=rad(t0+timedelta(minutes=l))
        if obs is None: continue
        d={"obs":obs}
        d["auto"]=advect_with_inflow(cur,wide,u*sbest,v*sbest,l,PAD)
        d["split"]=stat+advect_with_inflow(mov,movw,u,v,l,PAD)
        ml=model_at(model,run,t0+timedelta(minutes=l)) if m0 is not None else None
        if ml is not None:
            for nm,sc in (("auto",sbest),("split",1.0)):
                s0=smooth(adv(m0,u*sc,v*sc,l),16); s1=smooth(ml,16); g=np.sqrt(np.clip((s1+0.1)/(s0+0.1),1/3,3))
                d[nm+"_ten"]=d[nm]*g
            g0=np.sqrt(np.clip((smooth(ml,16)+0.1)/(smooth(m0,16)+0.1),1/3,3))
            d["split_ten2"]=stat*g0+advect_with_inflow(mov,movw,u,v,l,PAD)*np.sqrt(np.clip((smooth(ml,16)+0.1)/(smooth(adv(m0,u,v,l),16)+0.1),1/3,3))
        out[l]=d
    return {"motion":motion,"s":sbest,"leads":out}
if __name__=="__main__":
    sy,sx=ir._win_slice(); regs={"karte":(slice(None),slice(None)),"ost":(sy,sx)}
    t=datetime(2026,12,8,14,tzinfo=UTC); end=datetime(2026,12,10,14,30,tzinfo=UTC); rows=[]; ss=[]
    while t<=end:
        r=variants2(t)
        if r:
            ss.append((t.isoformat(),r["s"],r["motion"]["kmh"]))
            for l,d in r["leads"].items():
                for k,p in d.items():
                    if k=="obs": continue
                    for rn,sl in regs.items():
                        s=scores(p,d["obs"],sl); s.update(t=t.isoformat(),lead=l,var=k,reg=rn,kmh=r["motion"]["kmh"],q=r["motion"].get("quality",0),rate=False); rows.append(s)
        t+=timedelta(minutes=30)
    json.dump(rows,open("rows2.json","w")); json.dump(ss,open("sbest.json","w")); print(len(rows))
