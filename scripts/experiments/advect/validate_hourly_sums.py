"""Validierung mit echten Stundensummen: P0/P1 = Radar-Stundenmittel (wie eine Modellstunde),
Wahrheit = Stundenmittel 15/30/45 min später. Raster ~3.3 km wie ICON-CH1 im Import."""
import sys,json,pickle; sys.path.insert(0,'/dev-server/scripts')
from rad_dl import *
import _advect_interp as ai, _advect_local as al, _advect_variant as av
BBOX={"min_lat":46.6,"max_lat":48.6,"min_lon":7.4,"max_lon":11.6}
W=json.load(open("winds_d2.json"))
KM=np.array([110.54*2.0/66, 111.32*np.cos(np.radians(47.6))*4.2/140])  # km je px (y,x)
def coarse(g): return g[:198].reshape(66,3,140,3).mean(axis=(1,3)).astype(np.float64)
_acc={}
def hourly(t):
    if t not in _acc:
        fr=[radar(t-timedelta(minutes=5*k)) for k in range(12)]
        _acc[t]=None if any(f is None for f in fr) else coarse(np.mean(fr,axis=0))
    return _acc[t]
def csi(p,t,th):
    a=p>=th; b=t>=th; u=(a|b).sum(); return (a&b).sum()/u if u else np.nan
def shift(a,b,R=10):
    """Beste starre Verschiebung a→b in px (dy,dx) und ihr Fehlergewinn (nur Messgrösse)."""
    sa,sb=np.sqrt(a),np.sqrt(b); h,w=a.shape; best=(1e9,0,0)
    for dy in range(-R,R+1):
        for dx in range(-R,R+1):
            e=np.abs(sa[max(0,-dy):h-max(0,dy),max(0,-dx):w-max(0,dx)]-sb[max(0,dy):h+min(0,dy),max(0,dx):w+min(0,dx)]).mean()
            if e<best[0]: best=(e,dy,dx)
    e0=np.abs(sa-sb).mean()
    return np.array(best[1:],float), (1-best[0]/e0 if e0>0 else 0)
def metrics(p,truth,p0,tv,tgain):
    out=[np.abs(p-truth).mean(), csi(p,truth,.3), csi(p,truth,2.0),
         np.percentile(p,99.5)/max(np.percentile(truth,99.5),1e-6),
         np.abs(np.sqrt(p)-np.sqrt(truth))[truth>=2.0].mean() if (truth>=2.0).sum()>10 else np.nan]
    # Zugrichtung/-tempo nur, wenn die Wahrheit klar zieht
    if np.hypot(*(tv*KM))>=4 and tgain>=0.1:
        pv,_=shift(p0,p); a,b=pv*KM,tv*KM
        out+= [np.degrees(np.arccos(np.clip(a@b/(np.hypot(*a)*np.hypot(*b)+1e-9),-1,1))) if np.hypot(*a)>0 else 180.0, (a@b)/(b@b)]
    else: out+=[np.nan,np.nan]
    return out
METH=["Stehende Stunde (bisher live)","Menge am Ort","Hybrid (global)","Adaptiv (Versuch)"]
def run():
    res={}
    for name,(a,b) in CASES.items():
        t=datetime.fromisoformat(a).replace(tzinfo=UTC)+timedelta(hours=1); e=datetime.fromisoformat(b).replace(tzinfo=UTC)-timedelta(hours=1)
        rows={m:[] for m in METH}; n=0; gl=0; lo=0; share=[]; moves=0
        while t<=e:
            fr=[hourly(t+timedelta(minutes=15*k)) for k in range(5)]; t0=t; t+=timedelta(minutes=30)
            if any(f is None for f in fr): continue
            p0,q1,q2,q3,p1=fr
            if ((p0>=.1)|(p1>=.1)).mean()<0.01: continue
            d=av.displacement(W,t0.replace(minute=0),p0.shape,BBOX)
            if d is None: continue
            n+=1
            mg=ai.fit_motion(p0,p1,d[0],d[1]); ml=al.fit_motion_local(p0,p1,d[0],d[1])
            gl+=mg is not None; lo+=ml is not None
            if ml: share.append(ml["moving"])
            tv,tg=shift(p0,q2); moves+= (np.hypot(*(tv*KM))>=4 and tg>=0.1)
            for tau,truth in ((.25,q1),(.5,q2),(.75,q3)):
                sc=(1-tau)*p0+tau*p1
                preds={METH[0]:p0, METH[1]:sc, METH[2]:ai.interpolate(p0,p1,d[0],d[1],mg,tau) if mg else sc, METH[3]:ai.interpolate(p0,p1,d[0],d[1],ml,tau) if ml else sc}
                tv_,tg_=(tv,tg) if tau==.5 else (np.zeros(2),0)
                for m,p in preds.items(): rows[m].append(metrics(p,truth,p0,tv_,tg_))
        res[name]={"n":n,"global":gl,"local":lo,"share":share,"moves":moves,**{m:np.array(v) for m,v in rows.items()}}
    return res
if __name__=="__main__":
    res=run(); pickle.dump(res,open("val.pkl","wb"))
    for name,r in res.items():
        print("\n##",name,"| Stundenpaare",r["n"],"| davon klar ziehend",r["moves"],"| Hybrid verlagert",r["global"],"| Adaptiv verlagert",r["local"],"(bewegter Anteil Ø %.0f %%)"%(100*np.mean(r["share"]) if r["share"] else 0))
        print("%-30s MAE    CSI0.3 CSI2.0 Kern99.5 Kernfehler Richtung° Tempo"%"")
        for m in METH:
            v=np.nanmean(r[m],axis=0); print("%-30s %.4f %.3f  %.3f  %.2f     %.3f      %5.0f    %.2f"%(m,*v))
