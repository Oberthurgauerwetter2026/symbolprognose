"""«Rückblick wählt»: Vollvektor, Teilvektor, Stillstand oder ortsfester Anteil – je nachdem, was die letzten 30 min am besten erklärt hätte."""
import sys, json, numpy as np
from datetime import timedelta, datetime
from evalnc import *
sys.path.insert(0,'/dev-server/scripts')
from _nowcast_guided import stationary_part, model_factor, guided
L4=(15,30,60,90,120)
def W_(t): return rad(t,True)
def cands(cur_w, olds_w, u, v, lead):
    """Alle Kandidaten auf dem weiten Feld, zugeschnitten."""
    cur=cur_w[PAD:PAD+H,PAD:PAD+W]; out={}
    for s in (1.0,0.75,0.5,0.25,0.0):
        out[f"s{s}"]=advect_with_inflow(cur,cur_w,u*s,v*s,lead,PAD)
    st_w=stationary_part(cur_w,olds_w); st=st_w[PAD:PAD+H,PAD:PAD+W]
    out["split"]=st+advect_with_inflow(cur-st,cur_w-st_w,u,v,lead,PAD)
    return out, st, st_w
def case(t0, model):
    ws=[W_(t0-timedelta(minutes=m)) for m in (0,15,30,45,60)]
    if any(w is None for w in ws): return None
    cur=ws[0][PAD:PAD+H,PAD:PAD+W]; p15=ws[1][PAD:PAD+H,PAD:PAD+W]
    motion=ir.estimate_motion(p15,cur,15) or {"dirFromDeg":270.0,"kmh":0.0,"quality":0.0}
    dx,dy=shift_px(motion,1.0); u=np.full((H,W),dx,np.float32); v=np.full((H,W),dy,np.float32)
    hind,_,_=cands(ws[2],[ws[3],ws[4]],u,v,30)
    err={k:float(np.abs(p-cur).mean()) for k,p in hind.items()}
    pick=min(err,key=err.get)
    # Vorsicht: nur abweichen, wenn der Rückblick klar besser ist als der volle Vektor (5 %)
    if err[pick] > 0.95*err["s1.0"]: pick="s1.0"
    run=run_for(t0,2); m0=model_at(model,run,t0) if model!="none" else None
    out={}
    for l in L4:
        obs=rad(t0+timedelta(minutes=l))
        if obs is None: continue
        c,st,st_w=cands(ws[0],[ws[1],ws[2]],u,v,l)
        d={"obs":obs,"best":c[pick]}
        ml=model_at(model,run,t0+timedelta(minutes=l)) if m0 is not None else None
        if ml is not None:
            if pick=="split":
                d["best_ten"]=guided(st,c["split"]-st,model_factor(m0,ml),model_factor(adv(m0,u,v,l),ml))
            else:
                s=float(pick[1:]); d["best_ten"]=c[pick]*model_factor(adv(m0,u*s,v*s,l),ml)
        out[l]=d
    return {"motion":motion,"pick":pick,"leads":out}
if __name__=="__main__":
    tag=sys.argv[1]
    a,b,model={"dez":(datetime(2026,12,8,14,30,tzinfo=UTC),datetime(2026,12,10,14,30,tzinfo=UTC),"d2"),
       "bise":(datetime(2026,11,26,3,tzinfo=UTC),datetime(2026,11,26,15,30,tzinfo=UTC),"none"),
       "west":(datetime(2026,11,29,18,tzinfo=UTC),datetime(2026,11,30,6,30,tzinfo=UTC),"none")}[tag]
    sy,sx=ir._win_slice(); regs={"karte":(slice(None),slice(None)),"ost":(sy,sx)}; rows=[]; t=a
    while t<=b:
        r=case(t,model)
        if r:
            for l,d in r["leads"].items():
                for k,p in d.items():
                    if k=="obs": continue
                    for rn,sl in regs.items():
                        s=scores(p,d["obs"],sl); s.update(t=t.isoformat(),lead=l,var=k,reg=rn,kmh=r["motion"]["kmh"],q=0,rate=False,pick=r["pick"]); rows.append(s)
        t+=timedelta(minutes=30)
    json.dump(rows,open(f"rows4_{tag}.json","w")); print(tag,len(rows))
