import sys,os,glob,pickle; sys.path.insert(0,'/dev-server/scripts'); sys.path.insert(0,'/tmp/adv/val')
import numpy as np
from datetime import datetime,timedelta,timezone
from scipy.spatial import cKDTree
import _advect_interp as ai
BBOX={"min_lat":46.6,"max_lat":48.6,"min_lon":7.4,"max_lon":11.6}
UTC=timezone.utc
# ---------- Winde: Stunde -> (u,v) 5x8
D=np.load("winds_d2.npz"); DT=list(D["times"])
def d2(t):
    k=t.strftime("%Y-%m-%dT%H:00")
    if k not in DT: return None
    i=DT.index(k)
    u8,v8=ai.wind_uv(D["wind_speed_850hPa"][i],D["wind_direction_850hPa"][i]); u7,v7=ai.wind_uv(D["wind_speed_700hPa"][i],D["wind_direction_700hPa"][i])
    return ai.layer_mean(u8,v8,u7,v7)
def native(model, analysis):
    """analysis=True: kürzeste Vorlaufzeit je Stunde; False: nur Lauf 18 UTC."""
    out={}
    for f in sorted(glob.glob(f"w/{model}_*.npy")):
        _,run,lead=os.path.basename(f)[:-4].split("_"); lead=int(lead)
        if not analysis and run!="2026-12-09T18": continue
        t=datetime.fromisoformat(run+":00").replace(tzinfo=UTC)+timedelta(hours=lead)
        if t not in out or lead<out[t][0]: out[t]=(lead,np.load(f).reshape(2,5,8))
    return lambda t: tuple(out[t][1]) if t in out else None
def disp(src,t0,shape,hours=1.0,span=1):
    ws=[src(t0.replace(minute=0)+timedelta(hours=h)) for h in range(span+1)]
    if any(w is None for w in ws): return None
    if span==1:
        f=t0.minute/60; u=(1-f)*ws[0][0]+f*ws[1][0]; v=(1-f)*ws[0][1]+f*ws[1][1]
    else:
        u=np.mean([w[0] for w in ws],axis=0); v=np.mean([w[1] for w in ws],axis=0)
    return ai.displacement_px(u,v,shape,BBOX,hours)
def csi(p,t,th):
    a=p>=th; b=t>=th; return (a&b).sum()/max(1,(a|b).sum())
def far(p,t,th):
    a=p>=th; return (a&~(t>=th)).sum()/max(1,a.sum())
def cen(f):
    y,x=np.mgrid[0:f.shape[0],0:f.shape[1]]; s=f.sum()
    return np.array([(f*y).sum()/s,(f*x).sum()/s]) if s>0 else np.array([np.nan,np.nan])
def hybrid(p0,p1,d,tau):
    m=ai.fit_motion(p0,p1,d[0],d[1]) if d else None
    if m is None: return (1-tau)*p0+tau*p1, None
    return ai.interpolate(p0,p1,d[0],d[1],m,tau), m
def score(p,truth,km):
    tp=np.percentile(truth,99.5)
    return [np.abs(p-truth).mean(), csi(p,truth,.3), csi(p,truth,2.0), far(p,truth,.3), np.percentile(p,99.5)/max(tp,1e-6),
            np.hypot(*((cen(p)-cen(truth))*km)),
            np.abs(np.sqrt(p)-np.sqrt(truth))[truth>=2.0].mean() if (truth>=2.0).sum()>20 else np.nan]
res={}
# ================= A: Radar 9.12., echte Viertelstunden als Wahrheit
from common import radar
SRC={"ICON-D2 850/700 hPa":d2,"ICON-CH1 Originalwind":native("icon-ch1",True),"ICON-CH2 Originalwind":native("icon-ch2",True)}
rows={k:[] for k in SRC}; rows["Überblendung (bisher)"]=[]; acc={k:[0,0,[],[]] for k in SRC}; dirs={k:[] for k in SRC}
t=datetime(2026,12,9,0,0,tzinfo=UTC); n=0
while t<=datetime(2026,12,9,20,0,tzinfo=UTC):
    fr=[radar(t+timedelta(minutes=m)) for m in (0,15,30,45,60)]; t0=t; t+=timedelta(minutes=30)
    if any(f is None for f in fr): continue
    p0,q1,q2,q3,p1=[ai._box(f.astype(np.float64),2) for f in fr]
    if ((p0>=.1)|(p1>=.1)).mean()<0.005: continue
    n+=1; km=np.array([1.105,0.75])
    ds={k:disp(s,t0,p0.shape) for k,s in SRC.items()}
    for k,d in ds.items():
        m=ai.fit_motion(p0,p1,d[0],d[1]) if d else None
        acc[k][0]+=1; acc[k][1]+= m is not None
        if m: acc[k][2].append(m["skill"]); acc[k][3].append(m["alpha"])
    c0=cen(p0)
    for tau,truth in ((.25,q1),(.5,q2),(.75,q3)):
        rows["Überblendung (bisher)"].append(score((1-tau)*p0+tau*p1,truth,km))
        dt=(cen(truth)-c0)*km; moved=np.hypot(*dt)
        for k,d in ds.items():
            p,m=hybrid(p0,p1,d,tau); rows[k].append(score(p,truth,km))
            if d is not None and moved>=3:
                w=np.array([d[1].mean(),d[0].mean()])*km
                dirs[k].append(np.degrees(np.arccos(np.clip(np.dot(w,dt)/(np.hypot(*w)*moved+1e-9),-1,1))))
res["radar"]={"pairs":n,"rows":{k:np.array(v) for k,v in rows.items()},"acc":acc,"dirs":dirs}
print(f"\n## A Radar 9.12. 00–21 UTC: {n} Stundenpaare, {3*n} echte Viertelstundenbilder")
print("%-26s MAE   CSI0.3 CSI2.0 FAR0.3 Kern  Lage km Kernfehler | verlagert  Gewinn  Tempofaktor  Windrichtung vs. echte Zugrichtung"%"")
for k,v in rows.items():
    m=np.nanmean(np.array(v),axis=0); a=acc.get(k)
    extra="" if a is None else " | %2d/%2d     %.2f    %.2f         Ø %.0f° (Median %.0f°)"%(a[1],a[0],np.mean(a[2]) if a[2] else np.nan,np.mean(a[3]) if a[3] else np.nan,np.mean(dirs[k]),np.median(dirs[k]))
    print("%-26s %.3f %.3f  %.3f  %.3f  %.2f  %5.1f   %.2f%s"%(k,*m,extra))
# ================= B: Modellintern, Lauf 18 UTC – Stunde h+1 aus h und h+2 vorhersagen
def model_fields(model,nlat,nlon):
    g=np.load(f"grid_{model}.npz"); c=np.cos(np.radians(47.6))
    tree=cKDTree(np.c_[g["lat"],g["lon"]*c])
    lats=np.linspace(BBOX["max_lat"],BBOX["min_lat"],nlat); lons=np.linspace(BBOX["min_lon"],BBOX["max_lon"],nlon)
    LA,LO=np.meshgrid(lats,lons,indexing="ij"); _,idx=tree.query(np.c_[LA.ravel(),LO.ravel()*c])
    fs=sorted(glob.glob(f"p/{model}_2026-12-09T18_*.npy")); tot=[np.load(f)[idx].reshape(nlat,nlon) for f in fs]
    return [np.clip(tot[i]-tot[i-1],0,None).astype(np.float64) for i in range(1,len(tot))]  # Stunde endet bei Lead i
RUN=datetime(2026,12,9,18,tzinfo=UTC)
for model,shape,label in (("icon-ch1",(140,180),"ICON-CH1"),("icon-ch2",(107,152),"ICON-CH2")):
    P=model_fields(model,*shape); km=np.array([222/shape[0],318/shape[1]])
    SRC={"ICON-D2 850/700 hPa":d2,f"{label} Originalwind (gleicher Lauf)":native(model,False)}
    rows={k:[] for k in SRC}; rows["nur Menge am Ort"]=[]; acc={k:[0,0,[],[]] for k in SRC}; one={k:[0,0,[]] for k in SRC}; wet=0
    for i in range(len(P)-2):
        p0,truth,p1=P[i],P[i+1],P[i+2]; t0=RUN+timedelta(hours=i+1)
        if ((p0>=.1)|(p1>=.1)).mean()<0.005: continue
        wet+=1
        rows["nur Menge am Ort"].append(score(.5*p0+.5*p1,truth,km))
        for k,s in SRC.items():
            d=disp(s,t0,p0.shape,2.0,2); p,m=hybrid(p0,p1,d,.5); rows[k].append(score(p,truth,km))
            acc[k][0]+=1; acc[k][1]+= m is not None
            if m: acc[k][2].append(m["skill"]); acc[k][3].append(m["alpha"])
            d1=disp(s,t0,p0.shape,1.0,1); m1=ai.fit_motion(p0,truth,d1[0],d1[1]) if d1 else None
            one[k][0]+=1; one[k][1]+= m1 is not None
            if m1: one[k][2].append(m1["skill"])
    res[model]={"rows":{k:np.array(v) for k,v in rows.items()},"acc":acc,"one":one,"n":wet}
    print(f"\n## B {label} Lauf 9.12. 18 UTC, native Modellwerte: {wet} Stunden mit Niederschlag; mittlere Stunde aus den beiden Nachbarstunden (2 h Abstand)")
    print("%-40s MAE   CSI0.3 CSI2.0 FAR0.3 Kern  Lage km Kernfehler | verlagert (2 h)  Gewinn | produktiv (1 h): verlagert  Gewinn"%"")
    for k,v in rows.items():
        m=np.nanmean(np.array(v),axis=0); a=acc.get(k); o=one.get(k)
        extra="" if a is None else " | %2d/%2d           %.2f   | %2d/%2d   %.2f"%(a[1],a[0],np.mean(a[2]) if a[2] else np.nan,o[1],o[0],np.mean(o[2]) if o[2] else np.nan)
        print("%-40s %.3f %.3f  %.3f  %.3f  %.2f  %5.1f   %.2f%s"%(k,*m,extra))
pickle.dump(res,open("validation_native.pkl","wb"))
