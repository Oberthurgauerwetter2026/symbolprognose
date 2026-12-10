"""Nowcast-Vergleich gegen Radar: bisher (Verlagerung + gemessene Tendenz) gegen modellgestützte Varianten."""
import os, sys, io, json, math, contextlib
sys.path.insert(0,'/dev-server/scripts')
import numpy as np
from datetime import datetime, timedelta, timezone
with contextlib.redirect_stdout(io.StringIO()):
    import ingest_radar as ir
from _nowcast import observed_tendency, evolve_intensity, _box_sum
from _flow import advect, advect_with_inflow
UTC=timezone.utc; PAD=220; H,W=200,420
LEADS=[15,30,45,60,75,90,105,120]
def rad(t, wide=False):
    p=f"r/{t:%d%H%M}.npy"
    if not os.path.exists(p): return None
    g=np.load(p).astype(np.float32)
    return g if wide else g[PAD:PAD+H,PAD:PAD+W]
def run_for(t0, lag=2):
    r=(t0-timedelta(hours=lag)); return r.replace(hour=r.hour//3*3,minute=0)
_mc={}
def mfile(model,run,valid):
    k=(model,run,valid)
    if k not in _mc:
        p=f"m/{model}_{run:%d%H}_{valid:%d%H%M}.npy"; _mc[k]=np.load(p) if os.path.exists(p) else None
    return _mc[k]
def model_at(model,run,tau):
    """Rate zum Zeitpunkt tau: lineare Zeitinterpolation zwischen den Intervallmitten der Modellsummen."""
    step=15 if model=="d2" else 60; half=timedelta(minutes=step/2)
    base=datetime(2026,12,1,tzinfo=UTC); x=(tau+half-base).total_seconds()/60/step
    k0=math.floor(x); f=x-k0
    a=mfile(model,run,base+timedelta(minutes=step*k0)); b=mfile(model,run,base+timedelta(minutes=step*(k0+1)))
    if a is None and b is None: return None
    if a is None: return b
    if b is None: return a
    return a*(1-f)+b*f
def shift_px(motion, minutes):
    b=math.radians(motion["dirFromDeg"]); d=motion["kmh"]*minutes/60
    ml=(ir.MOTION_WINDOW["minLat"]+ir.MOTION_WINDOW["maxLat"])/2
    dx=-math.sin(b)*d/(111.32*math.cos(math.radians(ml))); dy=math.cos(b)*d/111.32
    return dx*(W-1)/4.2, dy*(H-1)/2.0   # wie publish_tendency_frames
def smooth(a, r): return _box_sum(a.astype(float), r)/((2*r+1)**2)
def adv(f,u,v,l): return advect(f,u,v,l,substep_min=max(l,1))
def scores(pred, obs, sl):
    p=pred[sl]; o=obs[sl]; out={}
    for th in (0.1,1.0):
        a=p>=th; b=o>=th; hit=(a&b).sum(); out[f"h{th}"]=int(hit); out[f"m{th}"]=int((~a&b).sum()); out[f"f{th}"]=int((a&~b).sum())
    out["ae"]=float(np.abs(p-o).sum()); out["n"]=int(p.size); out["ps"]=float(p.sum()); out["os"]=float(o.sum())
    return out
def variants(t0, model, lag=2, R=16, eps=0.1):
    cur=rad(t0); wide=rad(t0,True)
    if cur is None: return None
    loaded=[(rad(t0-timedelta(minutes=m)),m) for m in (15,20)]
    prev=next(((f,m) for f,m in loaded if f is not None),None)
    motion=None
    if prev is not None:
        motion=ir.estimate_motion(prev[0],cur,prev[1])
    if motion is None:
        p5=rad(t0-timedelta(minutes=5))
        if p5 is not None: motion=ir.estimate_motion(p5,cur,5)
    rate=None
    if motion is None: motion={"dirFromDeg":270.0,"kmh":0.0,"quality":0.0}
    elif prev is not None:
        dx,dy=shift_px(motion,prev[1]); rate=observed_tendency(prev[0],cur,prev[1],dx,dy,motion.get("quality",0))
        if rate is not None and not np.any(rate): rate=None
    dx,dy=shift_px(motion,1.0)
    u=np.full((H,W),dx,np.float32); v=np.full((H,W),dy,np.float32)
    run=run_for(t0,lag); m0=model_at(model,run,t0)
    out={}
    for l in LEADS:
        obs=rad(t0+timedelta(minutes=l))
        if obs is None: continue
        a=advect_with_inflow(cur,wide,u,v,l,PAD)
        c=advect_with_inflow(evolve_intensity(cur,rate,l),wide,u,v,l,PAD)
        d={"obs":obs,"pers":cur,"adv":a,"cur":c}
        ml=model_at(model,run,t0+timedelta(minutes=l)) if m0 is not None else None
        if ml is not None:
            d["model"]=ml
            # Lagrangesche Modelltendenz: Modell zum Ziel gegen das mit der Radarverlagerung mitgeführte Modell zum Start
            s0=smooth(adv(m0,u,v,l),R); s1=smooth(ml,R)
            g=np.clip((s1+eps)/(s0+eps),1/3,3)
            d["ten"]=a*g; d["ten_half"]=a*np.sqrt(g)
            # ortsfeste Modelltendenz (ohne Mitführen)
            g2=np.clip((s1+eps)/(smooth(m0,R)+eps),1/3,3); d["ten_fix"]=a*g2
            w=min(1.0,max(0.0,(l-30)/90)); d["blend"]=(1-w)*d["ten"]+w*ml
            w2=min(0.5,max(0.0,(l-45)/150)); d["blend_soft"]=(1-w2)*d["ten"]+w2*ml
            d["g"]=g
        out[l]=d
    return {"motion":motion,"rate":rate is not None,"run":run,"leads":out}
if __name__=="__main__":
    model=sys.argv[1]; lag=float(sys.argv[2]) if len(sys.argv)>2 else 2
    sy,sx=ir._win_slice(); regs={"karte":(slice(None),slice(None)),"ost":(sy,sx)}
    t=datetime(2026,12,8,14,tzinfo=UTC); end=datetime(2026,12,10,14,30,tzinfo=UTC); rows=[]
    while t<=end:
        r=variants(t,model,lag)
        if r:
            for l,d in r["leads"].items():
                for k,p in d.items():
                    if k in("obs","g"): continue
                    for rn,sl in regs.items():
                        s=scores(p,d["obs"],sl); s.update(t=t.isoformat(),lead=l,var=k,reg=rn,kmh=r["motion"]["kmh"],q=r["motion"].get("quality",0),rate=r["rate"]); rows.append(s)
        t+=timedelta(minutes=30)
    json.dump(rows,open(f"rows_{model}_{lag:g}.json","w")); print(model,len(rows))
