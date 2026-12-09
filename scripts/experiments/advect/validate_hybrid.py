from common import *
import _advect_interp as ai
from concurrent.futures import ThreadPoolExecutor
W=np.load("winds_icon_d2.npz"); TIMES=list(W["times"])
BBOX={"min_lat":46.6,"max_lat":48.6,"min_lon":7.4,"max_lon":11.6}
def disp(ts, shape):
    """Verlagerung px/h, Wind zeitlich zwischen den Stunden gemittelt."""
    out=[]
    for t in (ts.replace(minute=0), ts.replace(minute=0)+timedelta(hours=1)):
        i=TIMES.index(t.strftime("%Y-%m-%dT%H:00"))
        u8,v8=ai.wind_uv(W["wind_speed_850hPa"][i],W["wind_direction_850hPa"][i]); u7,v7=ai.wind_uv(W["wind_speed_700hPa"][i],W["wind_direction_700hPa"][i])
        out.append(ai.layer_mean(u8,v8,u7,v7))
    f=ts.minute/60
    u=(1-f)*out[0][0]+f*out[1][0]; v=(1-f)*out[0][1]+f*out[1][1]
    return ai.displacement_px(u,v,shape,BBOX)
def smooth(g): return ai._box(g.astype(np.float64),2)
def csi(p,t,th):
    a=p>=th; b=t>=th; h=(a&b).sum(); return h/max(1,(a|b).sum())
def far(p,t,th):
    a=p>=th; return (a&~(t>=th)).sum()/max(1,a.sum())
def cen(f):
    y,x=np.mgrid[0:f.shape[0],0:f.shape[1]]; s=f.sum()
    return np.array([(f*y).sum()/s,(f*x).sum()/s]) if s>0 else np.array([np.nan,np.nan])
CASES={
 "25.11. schwacher Südwind, Schauer":("2026-11-25T04:00","2026-11-25T08:00"),
 "26.11. Nordostlage (Bise), Flächenniederschlag":("2026-11-26T04:00","2026-11-26T13:00"),
 "29./30.11. Westlage mit Frontdurchgang":("2026-11-29T20:00","2026-11-30T03:00"),
 "9.12. kräftige West-Nordwestlage, Stau am Alpennordhang":("2026-12-09T07:00","2026-12-09T15:00"),
}
def run():
    res={}
    need=set()
    global safe
    for name,(a,b) in CASES.items():
        t=datetime.fromisoformat(a).replace(tzinfo=timezone.utc); e=datetime.fromisoformat(b).replace(tzinfo=timezone.utc)
        while t<=e:
            for m in (0,15,30,45,60): need.add(t+timedelta(minutes=m))
            t+=timedelta(minutes=30)
    for d in sorted({t.strftime("%Y%m%d") for t in need}): day_assets(d)
    def safe(t):
        try: return radar(t)
        except Exception as e: print("radar fehlt",t,repr(e)[:80]); return None
    with ThreadPoolExecutor(6) as ex: list(ex.map(safe,sorted(need)))
    for name,(a,b) in CASES.items():
        rows={"cross":[], "hold":[], "adv":[], "hyb":[]}; fb=0; n=0; alphas=[]; skills=[]; wmean=[]
        t=datetime.fromisoformat(a).replace(tzinfo=timezone.utc); e=datetime.fromisoformat(b).replace(tzinfo=timezone.utc)
        while t<=e:
            fr=[safe(t+timedelta(minutes=m)) for m in (0,15,30,45,60)]
            t0=t; t+=timedelta(minutes=30)
            if any(f is None for f in fr): continue
            p0,q1,q2,q3,p1=[smooth(f) for f in fr]
            d=disp(t0,p0.shape); n+=1
            got=ai.quarter_frames(p0,p1,d[0],d[1]) if d else None
            if got is None: fb+=1
            else:
                alphas.append(got["motion"]["alpha"]); skills.append(got["motion"]["skill"])
                wet=(p0>0.1)|(p1>0.1); wmean.append(float(got["motion"]["weight"][wet].mean()))
            for k,(tau,truth) in enumerate(((.25,q1),(.5,q2),(.75,q3))):
                preds={"cross":(1-tau)*p0+tau*p1,"hold":p0,"adv":got["frames"][k] if got else p0,"hyb":got["frames"][k] if got else (1-tau)*p0+tau*p1}
                c0=cen(p0); dt=(cen(truth)-c0)*np.array([1.105,0.75]); moved=np.hypot(*dt)
                for m,p in preds.items():
                    tp=np.percentile(truth,99.5)
                    rows[m].append([np.abs(p-truth).mean(), csi(p,truth,.3), csi(p,truth,2.0), far(p,truth,.3),
                        np.percentile(p,99.5)/max(tp,1e-6), np.hypot(*((cen(p)-cen(truth))*np.array([1.105,0.75]))),
                        (p>=.3).sum()/max(1,(truth>=.3).sum()), float(got is not None),
                        (lambda dp: (np.degrees(np.arccos(np.clip(np.dot(dp,dt)/(np.hypot(*dp)*moved+1e-9),-1,1))) if moved>=3 and np.hypot(*dp)>=0.5 else (180.0 if moved>=3 else np.nan)))((cen(p)-c0)*np.array([1.105,0.75])),
                        np.hypot(*((cen(p)-c0)*np.array([1.105,0.75])))/moved if moved>=3 else np.nan,
                        np.abs(np.sqrt(p)-np.sqrt(truth))[truth>=2.0].mean() if (truth>=2.0).sum()>20 else np.nan])
        res[name]={"pairs":n,"fallback":fb,"alpha":alphas,"skill":skills,"moving":wmean,**{m:np.array(v) for m,v in rows.items()}}
    return res
if __name__=="__main__":
    res=run(); import pickle; pickle.dump(res,open("validation2.pkl","wb"))
    L={"cross":"Überblendung (bisher)","hold":"Bildsequenz","adv":"Advektion + Stillstand","hyb":"Hybrid"}
    for name,r in res.items():
        print("\n##",name,"| Paare",r["pairs"],"| Rückfall",r["fallback"],"| Tempofaktor Ø %.2f"%(np.mean(r["alpha"]) if r["alpha"] else float("nan")),"| Gewinn Ø %.2f"%(np.mean(r["skill"]) if r["skill"] else float("nan")),"| bewegter Anteil Ø %.2f"%(np.mean(r["moving"]) if r["moving"] else float("nan")))
        print("%-24s MAE   CSI0.3 CSI2.0 FAR0.3 Kern  Schwerp.km Fläche"%"")
        for m in L:
            v=np.nanmean(r[m],axis=0); print("%-24s %.3f %.3f  %.3f  %.3f  %.2f  %5.1f      %.2f"%(L[m],*v[:7]))
