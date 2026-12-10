import os, sys, io, contextlib
os.environ["GRID"]="200x420"
import numpy as np
from datetime import datetime, timedelta, timezone
from concurrent.futures import ThreadPoolExecutor
import src
UTC=timezone.utc
T0=datetime(2026,12,8,14,tzinfo=UTC); T1=datetime(2026,12,10,14,30,tzinfo=UTC)
def runs():
    r=datetime(2026,12,8,9,tzinfo=UTC)
    while r<=datetime(2026,12,10,12,tzinfo=UTC): yield r; r+=timedelta(hours=3)
def model_job(a):
    model,run,valid=a; p=f"m/{model}_{run:%d%H}_{valid:%d%H%M}.npy"
    if os.path.exists(p): return 1
    try:
        v=src.om("dwd_icon_d2_native_15min" if model=="d2" else "meteoswiss_icon_ch1",run,valid,"precipitation")
        idx=src.d2_cells() if model=="d2" else src.ch1_cells()
        g=v.ravel()[idx].reshape(200,420)[::-1].astype(np.float32)   # Zeile 0 = Norden
        if model=="d2": g=g*4
        np.save(p,g); return 1
    except Exception as e:
        print("ERR",model,run,valid,str(e)[:80],flush=True); return 0
def radar_job(t):
    p=f"r/{t:%d%H%M}.npy"
    if os.path.exists(p): return 1
    try:
        import common, requests
        href=common.day_assets(t.strftime("%Y%m%d")).get(t)
        if not href: return 0
        buf=requests.get(href,timeout=40).content
        with contextlib.redirect_stdout(io.StringIO()):
            vals,meta=common.ir.read_h5_grid(buf); mm,_=common.ir._to_mmh(vals,meta,"precip")
            g=common.ir.sample_to_bbox(mm,meta,pad=220).astype(np.float32)
        g=np.nan_to_num(g,nan=0.0); g[g<0]=0; np.save(p,g.astype(np.float16)); return 1
    except Exception as e:
        print("RERR",t,str(e)[:80],flush=True); return 0
if __name__=="__main__":
    os.makedirs("m",exist_ok=True); os.makedirs("r",exist_ok=True)
    src.d2_cells(); src.ch1_cells()
    jobs=[]
    for r in runs():
        for k in range(8,29): jobs.append(("d2",r,r+timedelta(minutes=15*k)))
        for k in range(2,8): jobs.append(("ch1",r,r+timedelta(hours=k)))
    with ThreadPoolExecutor(6) as ex: ok=list(ex.map(model_job,jobs))
    print("model",len(jobs),sum(ok),flush=True)
    import common
    ts=[]; t=T0-timedelta(minutes=30)
    while t<=T1+timedelta(minutes=120): ts.append(t); t+=timedelta(minutes=5)
    for d in sorted({t.strftime("%Y%m%d") for t in ts}): common.day_assets(d)
    with ThreadPoolExecutor(8) as ex: ok=list(ex.map(radar_job,ts))
    print("radar",len(ts),sum(ok),flush=True)
    for f in os.listdir("dl/om"):
        pass
